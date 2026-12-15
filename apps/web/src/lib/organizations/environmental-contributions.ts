import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { fetchActionRows } from "@/lib/actions/persistence/queries";
import { toActionContract } from "@/lib/actions/unified-source/contracts";
import { toReportsExportRow } from "@/lib/reports/page-data-export";
import { summarizeOrganizationReport } from "./report-summary";
import { resolveAiCollectionProjection } from "@/lib/environmental-impact-estimator/ai-collection-projection";

const idsSchema = z.array(z.object({
  report_id: z.string().uuid(), action_id: z.string().uuid(),
  phase: z.enum(["pre_action", "post_action_complete"]),
}));
const MAX_ACTIONS = 500;

export async function projectEnvironmentalContributions<T extends { id: string }>(
  reports: T[], isPublic: boolean,
) {
  if (!reports.length) return reports;
  const client = getSupabaseServerClient(true);
  const reportIds = [...new Set(reports.map(r => r.id))];
  async function scope() {
    const { data, error } = await client.rpc("environmental_report_contribution_ids", {
      p_reports: reportIds, p_public: isPublic,
    });
    if (error) throw Error("Contribution scope unavailable");
    const ids = idsSchema.parse(data);
    if (ids.length > MAX_ACTIONS || new Set(ids.map(x => x.action_id)).size !== ids.length)
      throw Error("Contribution scope exceeds its bound");
    return ids;
  }
  const initial = await scope();
  const rows: Awaited<ReturnType<typeof fetchActionRows>> = [];
  // Keep PostgREST URLs bounded when resolving a large report.
  for (let offset = 0; offset < initial.length; offset += 50) {
    const ids = initial.slice(offset, offset + 50).map(x => x.action_id);
    rows.push(...await fetchActionRows(client, {
      actionIds: ids, limit: ids.length, status: null,
      includePrivateActions: true, includeFuturePublicActions: true,
    }));
  }
  const contracts = new Map(rows.map(row => [row.id, toActionContract(row)]));
  if (contracts.size !== initial.length) throw Error("Contribution actions changed");
  const final = await scope();
  if (JSON.stringify(initial) !== JSON.stringify(final)) throw Error("Contribution scope changed");
  const scenarios = new Map<number, ReturnType<typeof resolveAiCollectionProjection>>();
  return reports.map(report => {
    if ("aggregate" in report && z.object({ source: z.literal("organization_impact") }).safeParse(report.aggregate).success) return report;
    const scoped = final.filter(x => x.report_id === report.id).flatMap(x => {
      const contract = contracts.get(x.action_id);
      return contract?.type === "action" && contract.status === "approved" &&
        contract.metadata.actionPhase === x.phase
        ? [{ contract, phase: x.phase }] : [];
    });
    const complete = scoped.filter(x => x.phase === "post_action_complete").map(({ contract }) => {
      const row = toReportsExportRow(contract);
      const confirmed = contract.metadata.collectorsCountProvenance === "user_confirmed"
        ? contract.metadata.collectorsCount ?? null : null;
      return {
        date: row.Date, massKg: row.Masse_Kg_Declaree, impactMassKg: row.Masse_Kg_Impact,
        massSource: row.Origine_Masse, butts: row.Megots, participations: row.Bénévoles,
        durationMinutes: row.Durée_Min, collectorsCount: confirmed,
        collectorsCountProvenance: confirmed === null ? "historical_unknown" : "user_confirmed",
        // A shared action duration does not establish each person's attendance duration.
        individualHours: null,
      };
    });
    const summary = summarizeOrganizationReport(complete);
    const scenarioInput = z.object({ source: z.literal("cleanmymap_2027"), carbonKg: z.number().nonnegative() })
      .safeParse("aggregate" in report ? report.aggregate : null);
    let scenario = null;
    if (scenarioInput.success) {
      const target = scenarioInput.data.carbonKg;
      if (!scenarios.has(target)) scenarios.set(target, resolveAiCollectionProjection(target));
      const result = scenarios.get(target);
      if (result) scenario = { status: result.status, wasteKg: result.wasteKg,
        buttsCount: result.buttsCount, personHours: result.requiredPersonHours };
    }
    return { ...report, progress: {
      planned: scoped.filter(x => x.phase === "pre_action").length,
      completed: complete.length, wasteKg: summary.massDeclaredKg,
      butts: summary.butts, personHours: summary.individualHoursDemonstrated,
      environmentalBenefits: null, confirmedPaymentsEur: null, scenario,
    } };
  });
}
