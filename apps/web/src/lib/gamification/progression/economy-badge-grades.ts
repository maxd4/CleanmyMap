import { economyTiers, type EconomyFamily } from "./economy-calibration";
import { badgeGradeLabel, getBadgeVisualIdentity } from "./badge-visual-identity";

export type VisualGrade = Readonly<{ id: string; label: string; threshold: number; rank: number }>;
export type VisualGrades = Readonly<{ current: VisualGrade | null; next: VisualGrade; previous: readonly VisualGrade[]; historical?: readonly { id: string; label: string }[] }>;

/** Only call with a complete, eligible V3 counter, not a legacy approximation. */
export function projectEconomyVisualGrades(missionId: string, family: EconomyFamily, qualifiedCount: number): VisualGrades {
  const identity = getBadgeVisualIdentity(missionId);
  if (!identity) throw new Error("Unknown visual mission");
  const expectedFamily = missionId.startsWith("terrain_specialization:") ? "specialization"
    : missionId === "engagement_collection:parrainage" ? "referral"
      : missionId.startsWith("engagement_collection:") ? "collection" : missionId;
  if (family !== expectedFamily) throw new Error("Mismatched economy family");
  const tiers = economyTiers(family,qualifiedCount);
  const makeGrade=(threshold:number,rank:number):VisualGrade=>({
    // Stable presentation key, NOT a new ledger or acquired badge identity.
    id:`${missionId}:visual-grade:${threshold}`,
    label:badgeGradeLabel(identity.scale,rank), threshold,rank,
  });
  const acquired = tiers.gradesReached.map((threshold,index)=>makeGrade(threshold,index+1));
  return {current:acquired.at(-1)??null,next:makeGrade(tiers.nextGrade,acquired.length+1),previous:acquired.slice(0,-1)};
}
