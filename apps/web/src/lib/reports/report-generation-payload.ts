import { z } from "zod";
import type { PdfReportPayload } from "@/lib/pdf-export/simple-pdf";
import { organizationReportScopeSchema } from "@/lib/organizations/contracts";
import {
  REPORT_SNAPSHOT_SCHEMA_VERSION,
  REPORT_RENDERER_VERSION,
  REPORT_TEMPLATE_VERSION,
} from "./report-generation-snapshot";
import { getReportGenerationPeriodTimeZone, REPORT_GENERATION_FILTERS_VERSION } from "./generation-period";
import { verifiedOrganizationBrandingSchema } from "@/lib/partners/organization-branding-contract";
import {
  REPORT_ADVANCED_FILTERS_VERSION,
  reportAdvancedFiltersSchema,
} from "./report-advanced-filters";

export { REPORT_SNAPSHOT_SCHEMA_VERSION } from "./report-generation-snapshot";

const pdfReportColumnSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
}).passthrough();

const pdfReportStatSchema = z.object({
  label: z.string().min(1),
  value: z.union([z.string(), z.number().finite(), z.null()]),
  detail: z.string().optional(),
}).passthrough();

const pdfReportChapterSchema = z.object({
  id: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  lines: z.array(z.string()).optional(),
  stats: z.array(pdfReportStatSchema).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).optional(),
  columns: z.array(pdfReportColumnSchema).optional(),
  locked: z.boolean().optional(),
  requiredDetailLevelLabel: z.string().optional(),
}).passthrough();

const pdfReportDataSchema = z.object({
  title: z.string().optional(),
  summary: z.array(z.string()).optional(),
  stats: z.array(pdfReportStatSchema).optional(),
  chapters: z.array(pdfReportChapterSchema).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).optional(),
  columns: z.array(pdfReportColumnSchema).optional(),
  generatedAt: z.string().datetime(),
  periodRange: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    timeZone: z.enum(["UTC", "Europe/Paris"]),
  }).strict().optional(),
  verifiedOrganizationBranding: z.array(verifiedOrganizationBrandingSchema).max(3).optional(),
}).passthrough();

const moduleStateSchema = z.object({
  dataAndCartography: z.boolean(),
  transparencyAndMethods: z.boolean(),
  rawData: z.boolean(),
  detailedFiles: z.boolean(),
}).strict();

const snapshotMetadataSchema = z.object({
  snapshotSchemaVersion: z.literal(REPORT_SNAPSHOT_SCHEMA_VERSION),
  templateVersion: z.string().min(1),
  rendererVersion: z.string().min(1),
  generationId: z.string().uuid().optional(),
  sourceGenerationId: z.string().uuid().nullable().optional(),
  filtersVersion: z.string().min(1).optional(),
  advancedFiltersVersion: z.string().min(1).optional(),
  filters: reportAdvancedFiltersSchema.optional(),
  generatedAt: z.string().datetime(),
  period: z.object({
    id: z.enum([
      "thirty_days",
      "three_months",
      "six_months",
      "twelve_months",
      "current_year",
      "full_history",
      "calendar_week_v2",
      "calendar_month_v2",
      "first_half_year_v2",
      "calendar_year_v2",
      "all_time_v2",
      "custom_range",
      "custom_range_v2",
    ]),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    timeZone: z.enum(["UTC", "Europe/Paris"]),
  }).strict(),
  scope: z.object({
    kind: z.enum(["global", "account", "association", "arrondissement", "single_action", "organization"]),
    value: z.string(),
    label: z.string().min(1),
  }).strict(),
  detailLevel: z.enum(["concis", "default", "exhaustif"]),
  modules: moduleStateSchema,
  provenance: z.union([
    z.object({
      type: z.literal("single_action"),
      actionId: z.string().uuid(),
      source: z.literal("public.actions"),
      resolvedAt: z.string().datetime(),
    }).strict(),
    z.object({
      type: z.literal("multi_action"),
      source: z.literal("public.actions"),
      resolvedAt: z.string().datetime(),
      actionCount: z.number().int().positive(),
    }).strict(),
    z.object({
      type: z.literal("organization"),
      source: z.literal("organization_report_action_ids"),
      resolvedAt: z.string().datetime(),
      actionCount: z.number().int().nonnegative(),
    }).strict(),
  ]),
  methodology: z.object({
    proxyVersion: z.string().min(1),
    qualityRulesVersion: z.string().min(1),
  }).strict(),
  dataAvailability: z.object({
    truncated: z.boolean(),
    availableSources: z.array(z.string()),
    failedSources: z.array(z.string()),
    communityEvents: z.enum(["available", "partial", "unavailable"]),
  }).strict(),
  organizationScope: organizationReportScopeSchema.optional(),
}).strict().superRefine((value, context) => {
  if (value.scope.kind === "organization" && (!value.organizationScope || value.scope.value !== value.organizationScope.organizationId)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Organization snapshots require an exact, matching private scope." });
  }
  if (value.scope.kind !== "organization" && value.organizationScope) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Organization scope metadata is not valid for this report kind." });
  }
});

const reportGenerationPayloadSchema = z.object({
  title: z.string().trim().min(1).max(240),
  rubrique: z.literal("reporting"),
  periode: z.enum([
    "thirty_days",
    "three_months",
    "six_months",
    "twelve_months",
    "current_year",
    "full_history",
    "calendar_week_v2",
    "calendar_month_v2",
    "first_half_year_v2",
    "calendar_year_v2",
    "all_time_v2",
    "custom_range",
    "custom_range_v2",
  ]),
  organizationType: z.string().trim().min(1).max(180),
  organizationName: z.string().trim().max(180).optional(),
  snapshotSchemaVersion: z.union([z.literal(1), z.literal(REPORT_SNAPSHOT_SCHEMA_VERSION)]).optional(),
  snapshotMetadata: snapshotMetadataSchema.optional(),
  provenance: z.object({
    type: z.literal("single_action"),
    actionId: z.string().uuid(),
    source: z.literal("public.actions"),
    resolvedAt: z.string().datetime(),
  }).strict().optional(),
  data: pdfReportDataSchema,
}).passthrough().superRefine((value, context) => {
  if (value.snapshotSchemaVersion === REPORT_SNAPSHOT_SCHEMA_VERSION) {
    if (!value.snapshotMetadata) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Current snapshots require complete metadata." });
      return;
    }
    if (value.snapshotMetadata.generatedAt !== value.data.generatedAt) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Snapshot metadata generatedAt must match the report data." });
    }
    if (value.snapshotMetadata.period.timeZone !== getReportGenerationPeriodTimeZone(value.snapshotMetadata.period.id)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Snapshot period time zone must match its versioned period contract." });
    }
  } else if (value.snapshotMetadata) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Snapshot metadata requires the current snapshot schema version." });
  }
});

export class InvalidReportGenerationSnapshotError extends Error {
  constructor() {
    super("Report generation snapshot is invalid or incompatible.");
    this.name = "InvalidReportGenerationSnapshotError";
  }
}

export function parseReportGenerationPayload(value: unknown): PdfReportPayload {
  const parsed = reportGenerationPayloadSchema.safeParse(value);
  if (!parsed.success) {
    throw new InvalidReportGenerationSnapshotError();
  }

  return parsed.data as PdfReportPayload;
}

export function isReportGenerationPayload(value: unknown): value is PdfReportPayload {
  return reportGenerationPayloadSchema.safeParse(value).success;
}

export function parseCurrentReportGenerationPayload(value: unknown): PdfReportPayload & {
  snapshotSchemaVersion: typeof REPORT_SNAPSHOT_SCHEMA_VERSION;
  snapshotMetadata: NonNullable<PdfReportPayload["snapshotMetadata"]>;
} {
  const parsed = parseReportGenerationPayload(value);
  const metadata = parsed.snapshotMetadata;
  if (parsed.snapshotSchemaVersion !== REPORT_SNAPSHOT_SCHEMA_VERSION ||
    !metadata ||
    !metadata.generationId ||
    !metadata.sourceGenerationId && metadata.sourceGenerationId !== null ||
    metadata.filtersVersion !== REPORT_GENERATION_FILTERS_VERSION ||
    metadata.templateVersion !== REPORT_TEMPLATE_VERSION ||
    metadata.rendererVersion !== REPORT_RENDERER_VERSION ||
    (metadata.provenance.type === "multi_action" &&
      (metadata.advancedFiltersVersion !== REPORT_ADVANCED_FILTERS_VERSION || !metadata.filters))) {
    throw new InvalidReportGenerationSnapshotError();
  }
  return parsed as PdfReportPayload & {
    snapshotSchemaVersion: typeof REPORT_SNAPSHOT_SCHEMA_VERSION;
    snapshotMetadata: NonNullable<PdfReportPayload["snapshotMetadata"]>;
  };
}
