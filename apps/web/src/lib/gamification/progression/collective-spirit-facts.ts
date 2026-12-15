import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseCollectionDistribution } from "@/lib/actions/participation/collection-distribution-snapshot";
import { sourceFact } from "./gamification-fact-builders";
import { occurredOnFrom } from "./gamification-fact-timestamps";
import type { GamificationSourceFact } from "./gamification-reconstruction";

type View = ReturnType<typeof parseCollectionDistribution>;

/** Only an explicit current decision backed by a positive canonical share qualifies. */
export function qualifiesCollectiveSpirit(view: Pick<View, "source" | "projection">, actor: string): boolean {
  const people = view.source.participants.filter(p => p.user_id === actor && p.participation_status === "confirmed" && p.collection_status !== "not_collected");
  if (people.length !== 1) return false;
  const person = people[0]!;
  if (person.revision <= 0 || person.decisionActor !== actor) return false;
  if (person.decision !== "collective" && !(person.decision === "organization" && person.organizationId)) return false;
  return (["wasteKg", "butts"] as const).some(metric =>
    view.projection[metric].unassigned !== null && (view.projection[metric].historical.get(person.id) ?? 0) > 0);
}

const evidenceRows = z.array(z.object({ action_id: z.string().uuid(), decided_at: z.string() })).max(500);

export async function loadCollectiveSpiritFacts(client: SupabaseClient, actor: string): Promise<GamificationSourceFact[]> {
  const result = await client.rpc("list_collective_spirit_evidence", { p_actor: actor });
  if (result.error) throw new Error("Collective contribution evidence unavailable");
  const rows = evidenceRows.parse(result.data);
  // Read only a bounded number of snapshots at a time. Any unavailable read
  // preserves the existing recognition during reconciliation.
  for (let index = 0; index < rows.length; index += 4) {
    const batch = await Promise.all(rows.slice(index, index + 4).map(async row => {
      const response = await client.rpc("read_collection_distribution", {
        p_action: row.action_id, p_actor: actor, p_org: null, p_summary: true,
      });
      if (response.error) throw new Error("Collective contribution snapshot unavailable");
      const view = parseCollectionDistribution(response.data, row.action_id);
      const person = view.source.participants.find(p => p.user_id === actor);
      if (person?.revision && (!person.decisionActor || !person.decisionAt)) {
        throw new Error("Collective contribution snapshot unavailable");
      }
      return { row, decidedAt: person?.decisionAt, qualified: qualifiesCollectiveSpirit(view, actor) };
    }));
    const first = batch.find(item => item.qualified);
    if (first) return [sourceFact({
      mechanicId: "esprit_collectif", eventType: "collective_contribution_confirmed",
      sourceTable: "action_collection_part_decisions", sourceId: `collective-spirit:${actor}`,
      occurredOn: occurredOnFrom(first.decidedAt), xpAwarded: 0, metadata: { actionId: first.row.action_id },
    })];
  }
  return [];
}
