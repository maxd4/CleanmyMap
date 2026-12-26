import type { DetailLevelId } from "./report-pdf-data";
import type { ReportGenerationHistoryTheme } from "./report-generation-history-contract";

export type ReportAiPresentationMode = "default" | "one_page";
export type ReportAiVisualStyle = "monochrome" | "colorful";
export type ReportAiLocale = "fr" | "en";

export type ReportAiPresentation = {
  mode: ReportAiPresentationMode;
  style: ReportAiVisualStyle;
  locale: ReportAiLocale;
};

export const DEFAULT_REPORT_AI_PRESENTATION: ReportAiPresentation = {
  mode: "default",
  style: "colorful",
  locale: "fr",
};

/** Resolves new Markdown choices without rewriting historical generation snapshots. */
export function resolveReportAiPresentation(params: {
  requested?: Partial<ReportAiPresentation>;
  legacyDetailLevel?: DetailLevelId | null;
  legacyTheme?: ReportGenerationHistoryTheme | null;
} = {}): ReportAiPresentation {
  return {
    mode: params.requested?.mode ?? (params.legacyDetailLevel === "concis" ? "one_page" : DEFAULT_REPORT_AI_PRESENTATION.mode),
    style: params.requested?.style ?? (params.legacyTheme === "scientific" ? "monochrome" : DEFAULT_REPORT_AI_PRESENTATION.style),
    locale: params.requested?.locale ?? DEFAULT_REPORT_AI_PRESENTATION.locale,
  };
}
