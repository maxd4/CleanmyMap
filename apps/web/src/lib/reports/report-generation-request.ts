import { z } from "zod";
import { organizationReportScopeSchema } from "@/lib/organizations/contracts";
import type { ReportAdvancedFilters } from "./report-advanced-filters";
import type { ReportGenerationPeriodSelection } from "./generation-period";
import type { ReportScopeKind } from "./scope";
import type { DetailLevelId, ModuleState } from "./report-pdf-data";
import type { ReportSelection } from "./report-selection";
import type { ReportAiPresentation } from "./report-ai-presentation";

type ReportGenerationRequestOptions = {
  detailLevel: DetailLevelId;
  modules: ModuleState;
  theme?: "impact" | "scientific";
  /** Ephemeral Markdown presentation; generation snapshots do not persist it. */
  aiPresentation?: ReportAiPresentation;
};

type SingleActionReportGenerationRequest = ReportGenerationRequestOptions & {
  input: { type: "single_action"; actionId: string };
};

type MultiActionReportGenerationRequest = ReportGenerationRequestOptions & {
  input: {
    type: "multi_action";
    period: ReportGenerationPeriodSelection;
    scope: { kind: ReportScopeKind; value?: string | null };
    filters?: ReportAdvancedFilters;
    selection?: ReportSelection;
  };
};

export const organizationReportGenerationRequestSchema = z.object({
  input: z.object({ type: z.literal("organization"), scope: organizationReportScopeSchema }).strict(),
  detailLevel: z.enum(["concis", "default", "exhaustif"]),
  modules: z.object({
    dataAndCartography: z.boolean(),
    transparencyAndMethods: z.boolean(),
    rawData: z.boolean(),
    detailedFiles: z.boolean(),
  }).strict(),
  theme: z.enum(["impact", "scientific"]).optional(),
  aiPresentation: z.object({
    mode: z.enum(["default", "one_page"]),
    style: z.enum(["monochrome", "colorful"]),
    locale: z.enum(["fr", "en"]),
  }).strict().optional(),
  includeEngagements: z.boolean().optional(),
}).strict();

type OrganizationReportGenerationRequest = z.infer<typeof organizationReportGenerationRequestSchema>;

export type ReportGenerationRequest =
  | SingleActionReportGenerationRequest
  | MultiActionReportGenerationRequest
  | OrganizationReportGenerationRequest;
