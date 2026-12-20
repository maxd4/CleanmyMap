import { z } from "zod";
import type { PdfReportChapter } from "@/lib/pdf-export/simple-pdf";
import { AI_GOAL_CONTRACT_VERSION } from "@/lib/environmental-impact-estimator/ai-environmental-goal-contract";
import { projectGoalMetricBalance, reconciledGoalPhysicalBalanceSchema, toDisplayGoalMetricBalance } from "@/lib/environmental-impact-estimator/goal-balance-projection";

// Only the organization-wide projection is eligible for this chapter. No
// declaration IDs, individual evidence, reasons or beneficiary identities leave it.
const finite = z.number().finite().nonnegative();
const progress = z.object({
  carbon: z.object({ target: finite, collection: finite, funding: finite, remaining: finite, surplus: finite }),
  water: z.object({ target: finite, admissible: finite.optional(), remaining: finite, surplus: finite }).nullable(),
  budgets: z.array(z.object({ id: z.string().max(100), currency: z.string().regex(/^[A-Z]{3}$/), amount: finite.nullable() })).max(100),
  conditional: z.object({ carbonKg: finite, waterLiters: finite }).optional(),
});
const goal = z.object({
  title: z.string().max(120), version: z.number().int().positive(), effective: z.boolean().optional(),
  targets: z.object({ contract: z.literal(AI_GOAL_CONTRACT_VERSION), scope: z.enum(["operational", "partial_lca"]) }),
  footprintProjectionStatus: z.enum(["available", "unavailable"]).optional(),
  footprintProgress: progress.optional(),
  methodology: z.object({ periodStart: z.string().nullable().optional(), periodEnd: z.string().nullable().optional() }),
});
const balance = z.object({ goals: z.array(z.unknown()) });

export function unavailableEngagementChapter(): PdfReportChapter {
  return { id: "organization-engagements", title: "Engagements environnementaux",
    lines: ["Projection des engagements indisponible. Aucune équivalence n’est déduite."] };
}

/** Snapshot at generation time, independently of the event period in the report. */
export function buildOrganizationEngagementChapter(input: unknown): PdfReportChapter {
  const parsed = balance.safeParse(input);
  if (!parsed.success) return unavailableEngagementChapter();
  const rows: Record<string, unknown>[] = [];
  const quantities = reconciledGoalPhysicalBalanceSchema.safeParse(input);
  for (const metric of ["wasteKg", "butts"] as const) {
    const unit = metric === "wasteKg" ? "kg" : "mégots";
    if (quantities.success) {
      const b = toDisplayGoalMetricBalance(projectGoalMetricBalance(quantities.data.sources, quantities.data.goals, metric), metric);
      for (const [label, value] of [["Attribué", b.assigned], ["Mobilisé", b.mobilized], ["Mobilisable", b.available]] as const) {
        rows.push({ plan: "Bilan organisationnel", period: "Cumul à la génération", scope: "Quantités physiques",
          metric: label, value, unit,
          qualification: `Couverture : ${b.known} connue(s), ${b.unknown} inconnue(s)` });
      }
    } else {
      for (const label of ["Attribué", "Mobilisé", "Mobilisable"]) {
        rows.push({ plan: "Bilan organisationnel", period: "Cumul à la génération", scope: "Quantités physiques",
          metric: label, value: null, unit, qualification: "Projection physique indisponible" });
      }
    }
  }
  for (const raw of parsed.data.goals) {
    const header = z.object({ effective: z.boolean().optional(), targets: z.object({ contract: z.string().optional() }) }).safeParse(raw);
    if (!header.success) return unavailableEngagementChapter();
    if (header.data.effective === false || header.data.targets.contract !== AI_GOAL_CONTRACT_VERSION) continue;
    const checked = goal.safeParse(raw);
    if (!checked.success) return unavailableEngagementChapter();
    const item = checked.data;
    const plan = `${item.title} · v${item.version}`;
    const period = [item.methodology.periodStart ?? "NA", item.methodology.periodEnd ?? "NA"].join(" / ");
    const add = (metric: string, value: number | null, unit: string, qualification: string) =>
      rows.push({ plan, period, scope: item.targets.scope, metric, value, unit, qualification });
    const p = item.footprintProjectionStatus === "available" ? item.footprintProgress : undefined;
    if (!p) { add("Progression", null, "", "Indisponible"); continue; }
    add("Cible CO₂e", p.carbon.target, "kg CO₂e", "Empreinte historique");
    add("Collectes", p.carbon.collection, "kg CO₂e", "Équivalence documentée");
    add("Financements", p.carbon.funding, "kg CO₂e", "Équivalence conventionnelle");
    add("Reste", p.carbon.remaining, "kg CO₂e", "Objectif volontaire");
    add("Surplus", p.carbon.surplus, "kg CO₂e", "Objectif volontaire");
    add("Cible hydrique", p.water?.target ?? null, "L", "Équivalence");
    add("Équivalence hydrique admissible", p.water?.admissible ?? null, "L", "Équivalence documentée");
    add("Reste hydrique", p.water?.remaining ?? null, "L", "Équivalence");
    if (p.conditional) add("Scénario de collecte", p.conditional.carbonKg, "kg CO₂e", "Conditionnel, hors progression");
    for (const budget of p.budgets) add("Budget indicatif · " + budget.id, budget.amount, budget.currency, "Alternative non cumulable");
  }
  return { id: "organization-engagements", title: "Engagements environnementaux",
    lines: ["État des objectifs à la génération, toutes périodes de plans confondues. Les collectes événementielles restent dans le périmètre du rapport.",
      "Les équivalences ne constituent ni compensation certifiée ni neutralité climatique. L’empreinte historique reste inchangée."],
    rows, columns: [
      { key: "plan", label: "Plan" }, { key: "period", label: "Période de consommation" },
      { key: "scope", label: "Périmètre scientifique" }, { key: "metric", label: "Indicateur" },
      { key: "value", label: "Valeur" }, { key: "unit", label: "Unité" }, { key: "qualification", label: "Qualification" },
    ] };
}
