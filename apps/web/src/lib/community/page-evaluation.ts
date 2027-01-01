export const PAGE_EVALUATION_PRIORITIES = ["high", "medium", "low"] as const;
export const PAGE_EVALUATION_FREQUENCIES = [
  "never",
  "occasionally",
  "monthly",
  "weekly",
  "daily",
] as const;
const PAGE_EVALUATION_PUBLIC_MIN_RESPONSES = 5;

export type PageEvaluationPriority = (typeof PAGE_EVALUATION_PRIORITIES)[number];
export type PageEvaluationFrequency = (typeof PAGE_EVALUATION_FREQUENCIES)[number];

type PageEvaluationRecord = {
  submittedByUserId: string;
  utilityScore: number | null;
  requestedPriority: PageEvaluationPriority | null;
  declaredFrequency: PageEvaluationFrequency | null;
};

export type PageEvaluationSummary =
  | {
      status: "no_responses";
      responseCount: 0;
      utility: { average: null; responseCount: 0 };
      priority: { responseCount: 0; high: 0; medium: 0; low: 0 };
      frequency: { responseCount: 0; never: 0; occasionally: 0; monthly: 0; weekly: 0; daily: 0 };
    }
  | {
      status: "insufficient";
      responseCount: null;
      utility: null;
      priority: null;
      frequency: null;
    }
  | {
      status: "available";
      responseCount: number;
      utility: { average: number | null; responseCount: number };
      priority: { responseCount: number; high: number; medium: number; low: number };
      frequency: { responseCount: number; never: number; occasionally: number; monthly: number; weekly: number; daily: number };
    };

export function isValidPageEvaluationInput(input: {
  utilityScore: unknown;
  requestedPriority: unknown;
  declaredFrequency: unknown;
}): boolean {
  const utilityValid = input.utilityScore === null || (
    Number.isInteger(input.utilityScore) &&
    typeof input.utilityScore === "number" &&
    input.utilityScore >= 0 && input.utilityScore <= 10
  );
  const priorityValid = input.requestedPriority === null ||
    PAGE_EVALUATION_PRIORITIES.includes(input.requestedPriority as PageEvaluationPriority);
  const frequencyValid = input.declaredFrequency === null ||
    PAGE_EVALUATION_FREQUENCIES.includes(input.declaredFrequency as PageEvaluationFrequency);
  return utilityValid && priorityValid && frequencyValid &&
    (input.utilityScore !== null || input.requestedPriority !== null || input.declaredFrequency !== null);
}

export function buildPageEvaluationSummary(
  records: readonly PageEvaluationRecord[],
): PageEvaluationSummary {
  const users = new Set<string>();
  const uniqueRecords = records.filter((record) => {
    if (!record.submittedByUserId || users.has(record.submittedByUserId)) return false;
    users.add(record.submittedByUserId);
    return true;
  });
  if (uniqueRecords.length === 0) {
    return {
      status: "no_responses",
      responseCount: 0,
      utility: { average: null, responseCount: 0 },
      priority: { responseCount: 0, high: 0, medium: 0, low: 0 },
      frequency: { responseCount: 0, never: 0, occasionally: 0, monthly: 0, weekly: 0, daily: 0 },
    };
  }
  if (uniqueRecords.length < PAGE_EVALUATION_PUBLIC_MIN_RESPONSES) {
    return { status: "insufficient", responseCount: null, utility: null, priority: null, frequency: null };
  }

  const utilityValues = uniqueRecords.flatMap((record) =>
    record.utilityScore === null ? [] : [record.utilityScore],
  );
  const priorities = { responseCount: 0, high: 0, medium: 0, low: 0 };
  const frequencies = { responseCount: 0, never: 0, occasionally: 0, monthly: 0, weekly: 0, daily: 0 };
  for (const record of uniqueRecords) {
    if (record.requestedPriority) {
      priorities.responseCount += 1;
      priorities[record.requestedPriority] += 1;
    }
    if (record.declaredFrequency) {
      frequencies.responseCount += 1;
      frequencies[record.declaredFrequency] += 1;
    }
  }
  return {
    status: "available",
    responseCount: uniqueRecords.length,
    utility: {
      average: utilityValues.length
        ? utilityValues.reduce((sum, value) => sum + value, 0) / utilityValues.length
        : null,
      responseCount: utilityValues.length,
    },
    priority: priorities,
    frequency: frequencies,
  };
}
