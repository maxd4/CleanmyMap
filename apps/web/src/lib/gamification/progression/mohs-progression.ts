import { ECONOMY_IMPACT_THRESHOLDS } from "./economy-calibration";

export const MOHS_GRADES = [
  { grade: 1, name: "Talc", emoji: "🪨" },
  { grade: 2, name: "Gypse", emoji: "🪨" },
  { grade: 3, name: "Calcite", emoji: "🪨" },
  { grade: 4, name: "Fluorite", emoji: "💎" },
  { grade: 5, name: "Apatite", emoji: "💎" },
  { grade: 6, name: "Orthose", emoji: "💎" },
  { grade: 7, name: "Quartz", emoji: "🔷" },
  { grade: 8, name: "Topaze", emoji: "🔷" },
  { grade: 9, name: "Corindon", emoji: "✨" },
  { grade: 10, name: "Diamant", emoji: "💠" },
] as const;

export const MOHS_IMPACT_FAMILIES = ["waste", "butts"] as const;
export type MohsImpactFamily = (typeof MOHS_IMPACT_FAMILIES)[number];


const MOHS_XP_PER_GRADE = 0.25;
export const MOHS_MAX_XP = 2.25;
export const MOHS_PROGRESSION_VERSION = "mohs-impact-v2" as const;

export const MOHS_EVENT_TYPE_BY_FAMILY = {
  waste: "infinite_waste_milestone",
  butts: "infinite_butts_milestone",
} as const;

export const MOHS_SOURCE_TABLE = "personal_impact_mohs" as const;

export type MohsGradeInfo = {
  current: (typeof MOHS_GRADES)[number];
  next: (typeof MOHS_GRADES)[number] | null;
  progressPct: number;
  remainingForNext: number;
  currentThreshold: number;
  nextThreshold: number;
  stepPerGrade: number;
  nextXp: number;
};

export type MohsThreshold = {
  family: MohsImpactFamily;
  grade: number;
  threshold: number;
  xp: number;
  sourceId: string;
};

export function getMohsGradeInfo(
  value: number,
  family: MohsImpactFamily,
): MohsGradeInfo {
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const thresholds = ECONOMY_IMPACT_THRESHOLDS[family];
  const gradeIndex = thresholds.filter((threshold) => safeValue >= threshold).length;
  const current = MOHS_GRADES[gradeIndex]!;
  const next = MOHS_GRADES[gradeIndex + 1] ?? null;
  const currentThreshold = gradeIndex === 0 ? 0 : thresholds[gradeIndex - 1]!;
  const nextThreshold = next ? thresholds[gradeIndex]! : currentThreshold;
  const stepPerGrade = next ? nextThreshold - currentThreshold : currentThreshold - (thresholds[gradeIndex - 2] ?? 0);
  const progressInGrade = safeValue - currentThreshold;
  const progressPct = next
    ? Math.min(100, (progressInGrade / stepPerGrade) * 100)
    : 100;

  return {
    current,
    next,
    progressPct,
    remainingForNext: next ? Math.max(0, nextThreshold - safeValue) : 0,
    currentThreshold,
    nextThreshold,
    stepPerGrade,
    nextXp: next ? MOHS_XP_PER_GRADE : 0,
  };
}

export function getMohsThresholds(
  family: MohsImpactFamily,
  value: number,
): MohsThreshold[] {
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const thresholds = ECONOMY_IMPACT_THRESHOLDS[family];
  return MOHS_GRADES.slice(1)
    .map((grade) => ({
      family,
      grade: grade.grade,
      threshold: thresholds[grade.grade - 2]!,
      xp: MOHS_XP_PER_GRADE,
      sourceId: `mohs:${family}:grade:${grade.grade}`,
    }))
    .filter((threshold) => safeValue >= threshold.threshold);
}

export type MohsImpactRecord = {
  occurredOn: string;
  wasteValue: number | null;
  buttsValue: number | null;
};

export type MohsThresholdAward = MohsThreshold & { occurredOn: string };

/**
 * Returns the first fact date on which each threshold became eligible. The
 * event identity remains the family/grade source id, independent of replay.
 */
export function buildMohsThresholdAwards(
  records: readonly MohsImpactRecord[],
): MohsThresholdAward[] {
  const ordered = [...records].sort((left, right) =>
    left.occurredOn.localeCompare(right.occurredOn),
  );
  const totals: Record<MohsImpactFamily, number> = { waste: 0, butts: 0 };
  const awarded = new Map<string, MohsThresholdAward>();

  const recordThresholdAwards = (
    family: MohsImpactFamily,
    total: number,
    record: MohsImpactRecord,
  ) => {
    for (const threshold of getMohsThresholds(family, total)) {
      if (awarded.has(threshold.sourceId)) continue;
      awarded.set(threshold.sourceId, { ...threshold, occurredOn: record.occurredOn });
    }
  };

  for (const record of ordered) {
    for (const family of MOHS_IMPACT_FAMILIES) {
      const value = family === "waste" ? record.wasteValue : record.buttsValue;
      totals[family] += Number.isFinite(value) && value !== null ? Math.max(0, value) : 0;
      recordThresholdAwards(family, totals[family], record);
    }
  }

  return [...awarded.values()].sort((left, right) =>
    left.family.localeCompare(right.family) || left.grade - right.grade,
  );
}
