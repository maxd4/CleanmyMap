import type { QuestQuotaRecord } from "./quest-types";
export type { QuestQuotaRecord } from "./quest-types";

type QuestQuotaProfile = "light" | "moderate" | "heavy_exception";

type QuestQuotaRegistryResult = Readonly<{
  valid: boolean;
  errors: readonly string[];
  totals: Readonly<Record<QuestQuotaProfile, number>>;
}>;

export function validateQuestQuotaRecord(record: QuestQuotaRecord): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!record.mechanicCode.trim()) errors.push("mechanicCode is required");
  if (!record.supabaseSummary.trim()) errors.push("supabaseSummary is required");
  if (!record.vercelSummary.trim()) errors.push("vercelSummary is required");
  if (!record.boundsSummary.trim()) errors.push("boundsSummary is required");
  if (record.profile === "heavy_exception" && !(record.exceptionJustification ?? "").trim()) {
    errors.push("heavy_exception requires exceptionJustification");
  }
  return { valid: errors.length === 0, errors };
}

export function validateQuestQuotaRegistry(
  records: readonly QuestQuotaRecord[],
): QuestQuotaRegistryResult {
  const errors: string[] = [];
  const seen = new Set<string>();
  const totals: Record<QuestQuotaProfile, number> = {
    light: 0,
    moderate: 0,
    heavy_exception: 0,
  };

  records.forEach((record, index) => {
    const prefix = `records[${index}]`;
    errors.push(...validateQuestQuotaRecord(record).errors.map((error) => `${prefix}.${error}`));
    const normalizedCode = record.mechanicCode.trim().toLowerCase();
    if (normalizedCode && seen.has(normalizedCode)) {
      errors.push(`${prefix}.mechanicCode must be unique`);
    }
    if (normalizedCode) seen.add(normalizedCode);
    if (record.profile in totals) {
      totals[record.profile] += 1;
    } else {
      errors.push(`${prefix}.profile is invalid`);
    }
  });

  return { valid: errors.length === 0, errors, totals };
}
