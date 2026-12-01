/**
 * Candidate v3 economic policy. No I/O, authorization, ledger or second engine.
 * Consume in the existing fact owners and catalog only after transition validation.
 */
export const ECONOMY_POLICY_VERSION = "engagement-economy-v3" as const;
export const ECONOMY_MAX_LEVEL = 500;
const MAX_COUNT = 100_000;

type Schedule = Readonly<{ first: readonly number[]; step: number; gradeFirst: readonly number[]; gradeStep: number }>;
const MONTHLY: Schedule = { first: [1,2,3,4,6,9,12,15,18,21,24], step: 4, gradeFirst: [1,3,6,12,18,24], gradeStep: 12 };
const SPECIALIZED: Schedule = { first: [1,2,3,5,8,12,16,20,24], step: 4, gradeFirst: [1,3,8,12,24], gradeStep: 12 };
const LEARNING: Schedule = { first: [10,25,50,100,150,200], step: 50, gradeFirst: [10,50,100,200], gradeStep: 100 };
const MODERATION: Schedule = { first: [1,5,10,20,40], step: 20, gradeFirst: [1,10,40], gradeStep: 100 };
export const ECONOMY_FAMILIES = {
  participation: { schedule: MONTHLY, xpPerTier: 0.5, xpPerProof: 0.75 },
  organisation: { schedule: MONTHLY, xpPerTier: 0.5, xpPerProof: 1 },
  exploration: { schedule: MONTHLY, xpPerTier: 0.25, xpPerProof: 0.25 },
  clean_zones: { schedule: MONTHLY, xpPerTier: 0.25, xpPerProof: 0.25 },
  cartography: { schedule: MONTHLY, xpPerTier: 0.25, xpPerProof: 0.25 },
  regularity: { schedule: MONTHLY, xpPerTier: 0.25, xpPerProof: 0 },
  versatility: { schedule: SPECIALIZED, xpPerTier: 0.25, xpPerProof: 0 },
  learning: { schedule: LEARNING, xpPerTier: 0.5, xpPerProof: 0 },
  moderation: { schedule: MODERATION, xpPerTier: 0.25, xpPerProof: 0 },
  product_feedback: { schedule: SPECIALIZED, xpPerTier: 0.25, xpPerProof: 0 },
  specialization: { schedule: SPECIALIZED, xpPerTier: 0.25, xpPerProof: 0 },
  collection: { schedule: SPECIALIZED, xpPerTier: 0.25, xpPerProof: 0 },
  referral: { schedule: SPECIALIZED, xpPerTier: 0.25, xpPerProof: 0 },
} as const;
export type EconomyFamily = keyof typeof ECONOMY_FAMILIES;

function assertCount(count: number): void {
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_COUNT) throw new RangeError("Incomplete or invalid economy count");
}
function thresholds(count: number, first: readonly number[], step: number) {
  const reached = first.filter(t => t <= count);
  const last = first.at(-1)!;
  for (let t = last + step; t <= count; t += step) reached.push(t);
  return { reached, next: first.find(t => t > count) ?? last + (Math.floor((count - last) / step) + 1) * step };
}
export function economyTiers(family: EconomyFamily, count: number) {
  assertCount(count);
  const s = ECONOMY_FAMILIES[family].schedule;
  const p = thresholds(count, s.first, s.step);
  const grades = thresholds(count, s.gradeFirst, s.gradeStep);
  return { ...p, current: p.reached.at(-1) ?? 0, grade: grades.reached.at(-1) ?? 0, gradeRank: grades.reached.length, gradesReached: grades.reached, nextGrade: grades.next };
}
export function economyTierXp(family: EconomyFamily, threshold: number): number {
  assertCount(threshold);
  const { first, step } = ECONOMY_FAMILIES[family].schedule;
  const last = first.at(-1)!;
  if (!first.includes(threshold) && !(threshold > last && (threshold - last) % step === 0)) throw new RangeError("Not an economy tier");
  return family === "referral" && threshold === 1 ? 0.5 : ECONOMY_FAMILIES[family].xpPerTier;
}
export function economyLevelRequired(level: number): number {
  if (!Number.isSafeInteger(level) || level < 1 || level > ECONOMY_MAX_LEVEL) throw new RangeError("Invalid level");
  return level <= 4 ? (level - 1) * (level + 4) / 4 : 6 + 3 * (level - 4);
}
export function economyLevel(xp: number): number {
  if (!Number.isFinite(xp) || xp < 0) throw new RangeError("Invalid XP");
  if (xp >= 6) return Math.min(ECONOMY_MAX_LEVEL, 4 + Math.floor((xp - 6) / 3));
  if (xp >= 3.5) return 3;
  return xp >= 1.5 ? 2 : 1;
}
/** One terrain base award per account/action. Caller proves both roles. */
export function economyTerrainBaseXp(confirmedAttendance: boolean, organizerCount: number | null): number {
  if (organizerCount !== null && (!Number.isSafeInteger(organizerCount) || organizerCount < 1)) throw new RangeError("Invalid organizers");
  return Math.max(confirmedAttendance ? ECONOMY_FAMILIES.participation.xpPerProof : 0, organizerCount === null ? 0 : 1 / organizerCount);
}
/** Distinct one-shot only; aliases are legacy presentation, not additional awards. */
export const ECONOMY_MILESTONE_XP = {
  boucle_bouclee: 0.5, donnee_exemplaire: 0.25,
  premiere_validation_participation: 0.25, premiere_correction_impact_justifiee: 0.25,
  moderateur_polyvalent: 0.5, spogomi_first_referee: 0.5,
  "engagement_milestone:terrain_cartographie": 0.5,
  "engagement_milestone:terrain_apprentissage": 0.5,
  "engagement_milestone:bilan_complet": 0.5,
  "engagement_milestone:mobilisation_responsable": 0.25,
  "engagement_milestone:terrain_produit": 0.25,
  "engagement_milestone:feedback_polyvalent": 0.25,
  "engagement_milestone:parrain_actif": 0.25,
  "engagement_milestone:terrain_zones_propres": 0.25,
  "engagement_milestone:contributeur_complet": 1,
} as const;
export const ECONOMY_COMPANION_BADGES = {
  premiere_trace_utile: "organisation", trace_fondatrice: "boucle_bouclee",
  mobilisateur: "engagement_collection:mobilisation", mesure_tracable: "engagement_collection:mesures",
  tri_documente: "engagement_collection:tri", formalites_preparees: "engagement_collection:formalites",
  parcours_documente: "engagement_collection:parcours", parrainage_utile: "engagement_collection:parrainage",
  premiere_moderation: "moderation",
} as const;
/** Impact milestones are finite, small fixed credits, never XP proportional to quantities. */
export const ECONOMY_IMPACT_THRESHOLDS = {
  waste: [5,10,20,30,45,60,90,120,180],
  butts: [500,1000,2000,3000,4500,6000,9000,12000,18000],
} as const;

/** Synthetic count arithmetic, not an entitlement or a runtime projection. */
export function simulateEconomyFamily(family: EconomyFamily, count: number) {
  const t = economyTiers(family, count);
  return { ...t, xp: count * ECONOMY_FAMILIES[family].xpPerProof + t.reached.reduce((sum,n) => sum + economyTierXp(family,n),0), badges: t.grade > 0 ? 1 : 0 };
}
