import {
  detailLevelLabel,
  periodLabel,
  type DetailLevelId,
  type ModuleState,
  type PeriodId,
} from "@/lib/reports/report-pdf-data";
import type { PdfReportPayload } from "@/lib/pdf-export/simple-pdf";
import type { AiReportProjection } from "@/lib/reports/report-ai-projection";
import type { LongitudinalSeries } from "@/lib/organizations/longitudinal-series";

export const REPORT_GENERATION_HISTORY_LIMIT = 12;

export type ReportGenerationHistoryTheme = "impact" | "scientific";
export type ReportGenerationHistorySort = "asc" | "desc";

export type ReportGenerationHistoryRow = {
  id: string;
  report: string;
  period: string;
  perimeter: string;
  detail: string;
  generatedAt: string;
  theme?: ReportGenerationHistoryTheme | null;
  publicationStatus?: "private" | "published";
  publicationPublishedAt?: string | null;
};

export type ReportGenerationHistoryPage = {
  rows: ReportGenerationHistoryRow[];
  page: number;
  pageSize: number;
  total: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

export type ReportGenerationHistoryFilters = {
  page?: number;
  pageSize?: number;
  search?: string;
  periodId?: PeriodId;
  theme?: ReportGenerationHistoryTheme;
  sort?: ReportGenerationHistorySort;
};

export type ReportGenerationHistoryInput = {
  payload: PdfReportPayload;
  /** Ephemeral allowlisted projection used only by the Markdown IA endpoint. */
  aiProjection?: AiReportProjection;
  longitudinalSeries?: LongitudinalSeries[];
  scopeKind: "global" | "account" | "association" | "arrondissement" | "single_action" | "organization";
  scopeValue: string;
  scopeLabel: string;
  detailLevel: DetailLevelId;
  modules: ModuleState;
  theme?: ReportGenerationHistoryTheme | null;
};

export type ReportGenerationHistoryMetadata = {
  id: string;
  title: string;
  periodId: PeriodId;
  scopeLabel: string;
  detailLevel: DetailLevelId;
  generatedAt: string;
  theme?: ReportGenerationHistoryTheme | null;
};

export function isReportGenerationHistoryRow(
  value: unknown,
): value is ReportGenerationHistoryRow {
  if (!value || typeof value !== "object") {
    return false;
  }
  const row = value as Record<string, unknown>;
  return ["id", "report", "period", "perimeter", "detail", "generatedAt"].every(
    (key) => typeof row[key] === "string" && row[key] !== "",
  );
}

export function formatReportGenerationDate(value: string): string | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function toReportGenerationHistoryRow(
  metadata: ReportGenerationHistoryMetadata,
): ReportGenerationHistoryRow | null {
  const generatedAt = formatReportGenerationDate(metadata.generatedAt);
  if (!generatedAt) {
    return null;
  }

  return {
    id: metadata.id,
    report: metadata.title,
    period: periodLabel(metadata.periodId),
    perimeter: metadata.scopeLabel,
    detail: detailLevelLabel(metadata.detailLevel),
    generatedAt,
    theme: metadata.theme ?? null,
  };
}
