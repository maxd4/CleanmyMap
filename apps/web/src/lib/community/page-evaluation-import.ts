import { resolveFeedbackPageTarget } from "./feedback-page-targets";
import {
  PAGE_EVALUATION_FREQUENCIES,
  PAGE_EVALUATION_PRIORITIES,
  type PageEvaluationFrequency,
  type PageEvaluationPriority,
} from "./page-evaluation";

type VueProjetEvaluationRow = {
  pageId: unknown;
  utilityScore: unknown;
  requestedPriority: unknown;
  declaredFrequency: unknown;
};

type ImportedVueProjetEvaluation = {
  pageId: string;
  utilityScore: number | null;
  requestedPriority: PageEvaluationPriority | null;
  declaredFrequency: PageEvaluationFrequency | null;
};

type VueProjetEvaluationImport = {
  status: "ready" | "rejected";
  rows: ImportedVueProjetEvaluation[];
  rejected: Array<{ index: number; reason: "duplicate" | "unknown_page" | "invalid_value" }>;
};

function parseUtility(value: unknown): number | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10) return value;
  if (typeof value === "string" && /^(?:[0-9]|10)$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[]): T | null | undefined {
  if (value === null || value === "") return null;
  return typeof value === "string" && allowed.includes(value as T) ? value as T : undefined;
}

/** Imports only manually entered community fields. Formula cells must be passed as undefined. */
export function importVueProjetEvaluations(
  input: readonly VueProjetEvaluationRow[],
): VueProjetEvaluationImport {
  const rows: ImportedVueProjetEvaluation[] = [];
  const rejected: VueProjetEvaluationImport["rejected"] = [];
  const seen = new Set<string>();

  input.forEach((source, index) => {
    const hasData = [source.utilityScore, source.requestedPriority, source.declaredFrequency]
      .some((value) => value !== undefined && value !== null && value !== "");
    if (!hasData) return; // separators and pages without community responses

    if (typeof source.pageId !== "string" || !resolveFeedbackPageTarget(source.pageId)) {
      rejected.push({ index, reason: "unknown_page" });
      return;
    }
    if (seen.has(source.pageId)) {
      rejected.push({ index, reason: "duplicate" });
      return;
    }
    const utilityScore = parseUtility(source.utilityScore);
    const requestedPriority = parseEnum(source.requestedPriority, PAGE_EVALUATION_PRIORITIES);
    const declaredFrequency = parseEnum(source.declaredFrequency, PAGE_EVALUATION_FREQUENCIES);
    if (utilityScore === undefined || requestedPriority === undefined || declaredFrequency === undefined ||
        (utilityScore === null && requestedPriority === null && declaredFrequency === null)) {
      rejected.push({ index, reason: "invalid_value" });
      return;
    }
    seen.add(source.pageId);
    rows.push({ pageId: source.pageId, utilityScore, requestedPriority, declaredFrequency });
  });

  return rejected.length
    ? { status: "rejected", rows: [], rejected }
    : { status: "ready", rows, rejected };
}
