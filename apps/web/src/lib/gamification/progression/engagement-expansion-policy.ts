import { economyTiers, economyTierXp, ECONOMY_MILESTONE_XP } from "./economy-calibration";

/** CURRENT policy for the existing gamification registry and ledger. No I/O. */
export const ENGAGEMENT_POLICY_VERSION = "engagement-expansion-v2";
export const PROOF_KINDS = [
  "mobilized", "measured", "sorted", "formalities", "documented_route",
  "referral", "feedback_bug", "feedback_idea", "feedback_improvement",
  "participation", "organization", "cartography", "clean_zone", "learning_balance",
] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];
export type QualifiedProof = {
  ownerId: string;
  kind: ProofKind;
  sourceId: string;
  occurredOn: string;
  actionId?: string;
  /** Exact canonical organizer cardinality for organization evidence. */
  organizerCount?: number;
};
export type CompleteProofSnapshot = {
  ownerId: string;
  completeKinds: readonly ProofKind[];
  proofs: readonly QualifiedProof[];
};
const ACTION_KINDS = new Set<ProofKind>([
  "mobilized", "measured", "sorted", "formalities", "documented_route",
  "participation", "organization", "cartography",
]);
const SOURCE_TABLES: Record<ProofKind, string> = {
  mobilized: "action_milestones", measured: "action_milestones", sorted: "action_milestones",
  formalities: "action_milestones", documented_route: "action_milestones",
  referral: "referral_contributions", feedback_bug: "community_bug_reports",
  feedback_idea: "community_bug_reports", feedback_improvement: "community_bug_reports",
  participation: "action_participants", organization: "actions", cartography: "action_geometry_contributions",
  clean_zone: "clean_zones", learning_balance: "quiz_type_balance_progress",
};
type Collection = { id: string; label: string; proof: ProofKind; parent: "organisation" | "product_feedback" | "cartography" | null; xp: number };
export const ENGAGEMENT_COLLECTIONS = [
  { id: "mobilisation", label: "Mobilisation", proof: "mobilized", parent: "organisation", xp: 0.25 },
  { id: "mesures", label: "Mesures traçables", proof: "measured", parent: "organisation", xp: 0.25 },
  { id: "tri", label: "Tri documenté", proof: "sorted", parent: "organisation", xp: 0.25 },
  { id: "formalites", label: "Formalités abouties", proof: "formalities", parent: "organisation", xp: 0.25 },
  { id: "parcours", label: "Parcours documentés", proof: "documented_route", parent: "organisation", xp: 0.25 },
  { id: "parrainage", label: "Parrainages utiles", proof: "referral", parent: null, xp: 0.25 },
  { id: "bugs", label: "Chasseur de bugs", proof: "feedback_bug", parent: "product_feedback", xp: 0.25 },
  { id: "idees", label: "Force de proposition", proof: "feedback_idea", parent: "product_feedback", xp: 0.25 },
  { id: "ameliorations", label: "Amélioration continue", proof: "feedback_improvement", parent: "product_feedback", xp: 0.25 },
] as const satisfies readonly Collection[];
const FEEDBACK_KINDS = ["feedback_bug", "feedback_idea", "feedback_improvement"] as const;
type Milestone = { id: string; label: string; xp: number; requirements: readonly (readonly ProofKind[])[]; sameAction?: boolean };
export const ENGAGEMENT_MILESTONES = [
  { id: "terrain_cartographie", label: "Du terrain à la carte", xp: ECONOMY_MILESTONE_XP["engagement_milestone:terrain_cartographie"], requirements: [["participation"], ["cartography"]], sameAction: true },
  { id: "terrain_apprentissage", label: "Savoir et agir", xp: ECONOMY_MILESTONE_XP["engagement_milestone:terrain_apprentissage"], requirements: [["participation"], ["learning_balance"]] },
  { id: "bilan_complet", label: "Bilan documenté", xp: ECONOMY_MILESTONE_XP["engagement_milestone:bilan_complet"], requirements: [["measured"], ["sorted"], ["documented_route"]], sameAction: true },
  { id: "mobilisation_responsable", label: "Mobiliser et documenter", xp: ECONOMY_MILESTONE_XP["engagement_milestone:mobilisation_responsable"], requirements: [["mobilized"], ["measured"], ["sorted"]], sameAction: true },
  { id: "terrain_produit", label: "Du terrain au produit", xp: ECONOMY_MILESTONE_XP["engagement_milestone:terrain_produit"], requirements: [["participation"], FEEDBACK_KINDS] },
  { id: "feedback_polyvalent", label: "Améliorateur polyvalent", xp: ECONOMY_MILESTONE_XP["engagement_milestone:feedback_polyvalent"], requirements: FEEDBACK_KINDS.map((kind) => [kind]) },
  { id: "parrain_actif", label: "Engagement partagé", xp: ECONOMY_MILESTONE_XP["engagement_milestone:parrain_actif"], requirements: [["participation"], ["referral"]] },
  { id: "terrain_zones_propres", label: "Agir et préserver", xp: ECONOMY_MILESTONE_XP["engagement_milestone:terrain_zones_propres"], requirements: [["participation"], ["clean_zone"]] },
  { id: "contributeur_complet", label: "Contributeur complet", xp: ECONOMY_MILESTONE_XP["engagement_milestone:contributeur_complet"], requirements: [["participation"], ["organization"], ["cartography"], ["clean_zone"], ["learning_balance"], FEEDBACK_KINDS] },
] as const satisfies readonly Milestone[];

const MAX_SOURCE_ROWS = 100_000;
export function engagementThresholds(count: number): { reached: number[]; next: number } {
  const { reached, next } = economyTiers("collection", count);
  return { reached, next };
}
function compareProof(a: QualifiedProof, b: QualifiedProof): number {
  return a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 :
    a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0;
}
function isCivilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function indexProofs(userId: string, snapshot: CompleteProofSnapshot): Map<ProofKind, QualifiedProof[]> {
  const complete = assertCompleteSnapshot(userId, snapshot);
  const byKind = new Map<ProofKind, Map<string, QualifiedProof>>();
  for (const proof of snapshot.proofs) {
    if (!isValidProof(userId, complete, proof)) throw new Error("Invalid or foreign engagement proof");
    indexProofByKind(byKind, proof);
  }
  return new Map([...byKind].map(([kind, rows]) => [kind, [...rows.values()].sort(compareProof)]));
}
function earliest(proofs: readonly QualifiedProof[]): QualifiedProof | undefined {
  return proofs.reduce<QualifiedProof | undefined>((best, row) => !best || compareProof(row, best) < 0 ? row : best, undefined);
}
function latestDate(proofs: readonly QualifiedProof[]): string {
  return proofs.reduce((latest, proof) => proof.occurredOn > latest ? proof.occurredOn : latest, "");
}
function refs(proofs: readonly QualifiedProof[]) {
  return proofs.map((proof) => ({ kind: proof.kind, sourceTable: SOURCE_TABLES[proof.kind], sourceId: proof.sourceId, occurredOn: proof.occurredOn }));
}
function assertCompleteSnapshot(userId: string, snapshot: CompleteProofSnapshot): Set<ProofKind> {
  if (!userId || snapshot.ownerId !== userId) throw new Error("Foreign engagement snapshot");
  const complete = new Set(snapshot.completeKinds);
  if (PROOF_KINDS.some((kind) => !complete.has(kind))) throw new Error("Incomplete engagement snapshot");
  if (snapshot.proofs.length > PROOF_KINDS.length * MAX_SOURCE_ROWS) throw new Error("Engagement proof budget exceeded");
  return complete;
}
function isValidProof(userId: string, complete: Set<ProofKind>, proof: QualifiedProof): boolean {
  return proof.ownerId === userId && complete.has(proof.kind) && PROOF_KINDS.includes(proof.kind) &&
    Boolean(proof.sourceId) && isCivilDate(proof.occurredOn) && (!ACTION_KINDS.has(proof.kind) || Boolean(proof.actionId));
}
function indexProofByKind(byKind: Map<ProofKind, Map<string, QualifiedProof>>, proof: QualifiedProof): void {
  const rows = byKind.get(proof.kind) ?? new Map<string, QualifiedProof>();
  const key = ACTION_KINDS.has(proof.kind) ? proof.actionId! : proof.sourceId;
  const existing = rows.get(key);
  if (!existing || compareProof(proof, existing) < 0) rows.set(key, proof);
  if (rows.size > MAX_SOURCE_ROWS) throw new Error("Engagement proof budget exceeded");
  byKind.set(proof.kind, rows);
}
function milestoneProofs(definition: Milestone, byKind: Map<ProofKind, QualifiedProof[]>): QualifiedProof[] | null {
  const requirements = definition.requirements.map((kinds) => kinds.flatMap((kind) => byKind.get(kind) ?? []));
  if (requirements.some((rows) => rows.length === 0)) return null;
  if (!definition.sameAction) return requirements.map((rows) => earliest(rows)!);
  const indexed = requirements.map((rows) => {
    const byAction = new Map<string, QualifiedProof>();
    for (const proof of rows) {
      if (!proof.actionId) continue;
      const current = byAction.get(proof.actionId);
      if (!current || compareProof(proof, current) < 0) byAction.set(proof.actionId, proof);
    }
    return byAction;
  });
  let best: { key: string; proofs: QualifiedProof[] } | null = null;
  for (const actionId of indexed[0]!.keys()) {
    const matches = indexed.map((rows) => rows.get(actionId));
    if (matches.some((proof) => !proof)) continue;
    const proofs = matches as QualifiedProof[];
    const key = `${latestDate(proofs)}:${actionId}`;
    if (!best || key < best.key) best = { key, proofs };
  }
  return best?.proofs ?? null;
}
export type EngagementFact = {
  mechanicId: string; eventType: "engagement_collection_tier" | "engagement_milestone_unlock";
  sourceTable: string; sourceId: string; occurredOn: string; statusPhase: "validated";
  threshold?: number; xpAwarded: number; badgeId: string; metadata: Record<string, unknown>;
};
function makeFact(id: string, eventType: EngagementFact["eventType"], table: string, proofs: QualifiedProof[], xpAwarded: number, threshold?: number): EngagementFact {
  return {
    mechanicId: id, eventType, sourceTable: table, sourceId: `${id}:${threshold ?? "once"}`,
    occurredOn: latestDate(proofs), statusPhase: "validated", threshold, xpAwarded, badgeId: id,
    metadata: { policyVersion: ENGAGEMENT_POLICY_VERSION, proofs: refs(proofs) },
  };
}
/** Pure expected awards; persistence and actual XP are owned by the existing reconciler. */
function buildCollectionAwards(byKind: Map<ProofKind, QualifiedProof[]>, facts: EngagementFact[]) {
  const collections = ENGAGEMENT_COLLECTIONS.map((definition) => {
    const rows = byKind.get(definition.proof) ?? [];
    const { reached, next } = engagementThresholds(rows.length);
    const mechanicId = `engagement_collection:${definition.id}`;
    for (const threshold of reached) {
      const proof = rows[threshold - 1]!;
      const family = definition.id === "parrainage" ? "referral" : "collection";
      facts.push(makeFact(mechanicId, "engagement_collection_tier", SOURCE_TABLES[definition.proof], [proof], economyTierXp(family, threshold), threshold));
    }
    const visual = economyTiers("collection", rows.length);
    return { id: mechanicId, label: definition.label, count: rows.length, currentTier: reached.at(-1) ?? 0, nextTier: next, currentGrade: visual.grade, nextGrade: visual.nextGrade };
  });
  return collections;
}

function buildMilestoneAwards(byKind: Map<ProofKind, QualifiedProof[]>, facts: EngagementFact[]) {
  return ENGAGEMENT_MILESTONES.map((definition) => {
    const proofs = milestoneProofs(definition, byKind);
    const mechanicId = `engagement_milestone:${definition.id}`;
    if (proofs) facts.push(makeFact(mechanicId, "engagement_milestone_unlock", "engagement_composite", proofs, definition.xp));
    return { id: mechanicId, label: definition.label, achieved: proofs !== null, achievedAt: proofs ? latestDate(proofs) : null };
  });
}

export function buildEngagementExpansion(userId: string, snapshot: CompleteProofSnapshot) {
  const byKind = indexProofs(userId, snapshot);
  const facts: EngagementFact[] = [];
  const collections = buildCollectionAwards(byKind, facts);
  const milestones = buildMilestoneAwards(byKind, facts);
  return { facts, collections, milestones };
}
