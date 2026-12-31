import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBodyWithLimit } from "@/lib/http/request-body";
import { auditReportGenerationError } from "./route.persistence";
import type { ReportGenerationHistoryInput } from "@/lib/reports/report-generation-history-contract";
import { organizationReportGenerationRequestSchema, type ReportGenerationRequest } from "@/lib/reports/report-generation-request";
import {
  buildSingleActionReportGenerationInput,
  resolveSingleActionReportContract,
  SingleActionReportTargetUnavailableError,
} from "@/lib/reports/single-action-report";
import {
  buildMultiActionReportGenerationInput,
  MultiActionReportEmptyError,
  MultiActionReportPeriodInvalidError,
  MultiActionReportScopeUnavailableError,
  MultiActionReportSourceUnavailableError,
} from "@/lib/reports/multi-action-report";
import {
  reportAdvancedFiltersSchema,
  ReportAdvancedFilterSourceUnavailableError,
} from "@/lib/reports/report-advanced-filters";
import { reportSelectionSchema } from "@/lib/reports/report-selection";
import { OrganizationServiceError } from "@/lib/organizations/service";
import { buildOrganizationReportGenerationInput } from "@/lib/reports/organization-report-generation";
import { projectVerifiedActionBranding } from "@/lib/partners/organization-branding";

const MAX_REPORT_GENERATION_REQUEST_BYTES = 2 * 1024 * 1024;
const detailLevelSchema = z.enum(["concis", "default", "exhaustif"]);
const reportThemeSchema = z.enum(["impact", "scientific"]);
const aiPresentationSchema = z.object({
  mode: z.enum(["default", "one_page"]),
  style: z.enum(["monochrome", "colorful"]),
  locale: z.enum(["fr", "en"]),
}).strict();
const scopeKindSchema = z.enum(["global", "account", "association", "arrondissement"]);
const periodIdSchema = z.enum([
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
]);
const civilDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});
const modulesSchema = z.object({
  dataAndCartography: z.boolean(),
  transparencyAndMethods: z.boolean(),
  rawData: z.boolean(),
  detailedFiles: z.boolean(),
});
const singleActionRequestSchema = z.object({
  input: z.object({ type: z.literal("single_action"), actionId: z.string().uuid() }).strict(),
  detailLevel: detailLevelSchema,
  modules: modulesSchema.strict(),
  theme: reportThemeSchema.optional(),
  aiPresentation: aiPresentationSchema.optional(),
}).strict();
const multiActionRequestSchema = z.object({
  input: z.object({
    type: z.literal("multi_action"),
    period: z.union([
      z.object({ id: periodIdSchema }).strict(),
      z.object({ id: z.enum(["custom_range", "custom_range_v2"]), from: civilDateSchema, to: civilDateSchema }).strict(),
    ]),
    scope: z.object({ kind: scopeKindSchema, value: z.string().trim().max(180).nullable().optional() }).strict(),
    filters: reportAdvancedFiltersSchema.optional(),
    selection: reportSelectionSchema.optional(),
  }).strict(),
  detailLevel: detailLevelSchema,
  modules: modulesSchema.strict(),
  theme: reportThemeSchema.optional(),
  aiPresentation: aiPresentationSchema.optional(),
}).strict();
export type ParsedReportGenerationRequest =
  | { kind: "single_action"; request: Extract<ReportGenerationRequest, { input: { type: "single_action" } }> }
  | { kind: "multi_action"; request: Extract<ReportGenerationRequest, { input: { type: "multi_action" } }> }
  | { kind: "organization"; request: Extract<ReportGenerationRequest, { input: { type: "organization" } }> };

function hasTypedInput(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "input"));
}

export async function parseReportGenerationRequest(
  request: Request,
  operationId: string,
  actorUserId: string,
  options: { auditFailures?: boolean } = {},
): Promise<{ request: ParsedReportGenerationRequest } | { response: NextResponse }> {
  const auditFailures = options.auditFailures !== false;
  const body = await readJsonBodyWithLimit(request, MAX_REPORT_GENERATION_REQUEST_BYTES);
  if (!body.ok) {
    if (auditFailures) await auditReportGenerationError(operationId, actorUserId, {
      stage: "validation",
      code: body.reason === "too_large" ? "payload_too_large" : "invalid_json",
    });
    return {
      response: NextResponse.json(
        { error: body.reason === "too_large" ? "Payload too large" : "Invalid JSON payload" },
        { status: body.reason === "too_large" ? 413 : 400 },
      ),
    };
  }
  const singleAction = singleActionRequestSchema.safeParse(body.data);
  const multiAction = multiActionRequestSchema.safeParse(body.data);
  const organization = organizationReportGenerationRequestSchema.safeParse(body.data);
  if (hasTypedInput(body.data) && !singleAction.success && !multiAction.success && !organization.success) {
    if (auditFailures) await auditReportGenerationError(operationId, actorUserId, { stage: "validation", code: "invalid_typed_input" });
    return { response: NextResponse.json({ error: "Invalid report generation input" }, { status: 400 }) };
  }
  if (singleAction.success) return { request: { kind: "single_action", request: singleAction.data } };
  if (multiAction.success) return { request: { kind: "multi_action", request: multiAction.data } };
  if (organization.success) return { request: { kind: "organization", request: organization.data } };
  if (body.data && typeof body.data === "object" && "payload" in body.data) {
    if (auditFailures) await auditReportGenerationError(operationId, actorUserId, { stage: "validation", code: "legacy_payload_rejected" });
    return { response: NextResponse.json({ error: "A typed report generation input is required." }, { status: 400 }) };
  }
  if (auditFailures) await auditReportGenerationError(operationId, actorUserId, { stage: "validation", code: "invalid_typed_input" });
  return { response: NextResponse.json({ error: "Invalid report generation input" }, { status: 400 }) };
}

async function resolveSingleActionInput(
  parsed: Extract<ParsedReportGenerationRequest, { kind: "single_action" }>,
  operationId: string,
  actorUserId: string,
  generationId: string,
  auditFailures: boolean,
): Promise<{ input: ReportGenerationHistoryInput } | { response: NextResponse }> {
  try {
    const contract = await resolveSingleActionReportContract(parsed.request.input.actionId);
    const input = buildSingleActionReportGenerationInput({
          request: parsed.request.input,
          contract,
          detailLevel: parsed.request.detailLevel,
          modules: parsed.request.modules,
          generationId,
          now: new Date(),
        });
    const projection = await projectVerifiedActionBranding([parsed.request.input.actionId]);
    input.payload.data.verifiedOrganizationBranding = projection[0]?.organizations ?? [];
    return { input: { ...input, theme: parsed.request.theme ?? "impact" } };
  } catch (error) {
    const unavailable = error instanceof SingleActionReportTargetUnavailableError;
    if (auditFailures) await auditReportGenerationError(operationId, actorUserId, {
      stage: "source",
      code: unavailable ? "action_unavailable" : "action_resolution_failed",
    });
    return unavailable
      ? { response: NextResponse.json({ error: "Action indisponible." }, { status: 404 }) }
      : { response: NextResponse.json({ error: "Action temporairement indisponible." }, { status: 503 }) };
  }
}

async function resolveMultiActionInput(
  parsed: Extract<ParsedReportGenerationRequest, { kind: "multi_action" }>,
  operationId: string,
  actorUserId: string,
  generationId: string,
  auditFailures: boolean,
): Promise<{ input: ReportGenerationHistoryInput } | { response: NextResponse }> {
  try {
    return {
      input: {
        ...await buildMultiActionReportGenerationInput({
          request: parsed.request.input,
          detailLevel: parsed.request.detailLevel,
          modules: parsed.request.modules,
          generationId,
          readerUserId: actorUserId,
          now: new Date(),
        }),
        theme: parsed.request.theme ?? "impact",
      },
    };
  } catch (error) {
    const failure = getMultiActionFailure(error);
    if (auditFailures) await auditReportGenerationError(operationId, actorUserId, { stage: failure.stage, code: failure.code });
    return { response: NextResponse.json({ error: failure.message }, { status: failure.status }) };
  }
}

async function resolveOrganizationInput(
  parsed: Extract<ParsedReportGenerationRequest, { kind: "organization" }>,
  operationId: string,
  actorUserId: string,
  generationId: string,
  auditFailures: boolean,
): Promise<{ input: ReportGenerationHistoryInput } | { response: NextResponse }> {
  try {
    return {
      input: {
        ...await buildOrganizationReportGenerationInput({
          actorUserId,
          scope: parsed.request.input.scope,
          detailLevel: parsed.request.detailLevel,
          modules: parsed.request.modules,
          includeEngagements: parsed.request.includeEngagements,
          generationId,
          now: new Date(),
        }),
        theme: parsed.request.theme ?? "impact",
      },
    };
  } catch (error) {
    const serviceError = error instanceof OrganizationServiceError ? error : null;
    if (auditFailures) await auditReportGenerationError(operationId, actorUserId, {
      stage: serviceError?.status === 403 ? "authorization" : "source",
      code: serviceError?.status === 403 ? "organization_scope_unavailable" : serviceError?.status === 409 ? "organization_scope_changed" : "organization_report_unavailable",
    });
    const status = serviceError?.status === 403 ? 403 : serviceError?.status === 409 ? 409 : 503;
    const message = status === 403 ? "Périmètre organisationnel non autorisé." : status === 409 ? "Le périmètre du rapport a changé pendant sa génération." : "Bilan organisationnel temporairement indisponible.";
    return { response: NextResponse.json({ error: message }, { status }) };
  }
}

function getMultiActionFailure(error: unknown): {
  stage: "validation" | "authorization" | "source";
  code: string;
  status: 400 | 422 | 503;
  message: string;
} {
  if (error instanceof MultiActionReportPeriodInvalidError) {
    return { stage: "validation", code: "invalid_period", status: 400, message: "Période invalide." };
  }
  if (error instanceof MultiActionReportScopeUnavailableError) {
    return { stage: "authorization", code: "scope_unavailable", status: 422, message: "Périmètre indisponible." };
  }
  if (error instanceof MultiActionReportEmptyError) {
    return { stage: "source", code: "empty_report_window", status: 422, message: "Aucune action admissible sur cette période." };
  }
  if (error instanceof MultiActionReportSourceUnavailableError) {
    return { stage: "source", code: "actions_source_unavailable", status: 503, message: "Les données canoniques sont temporairement indisponibles." };
  }
  if (error instanceof ReportAdvancedFilterSourceUnavailableError) {
    return { stage: "source", code: "action_media_filter_source_unavailable", status: 503, message: "La preuve photographique canonique est temporairement indisponible." };
  }
  return { stage: "source", code: "multi_action_resolution_failed", status: 503, message: "Le rapport multi-actions est temporairement indisponible." };
}

export async function resolveReportGenerationInput(
  parsed: ParsedReportGenerationRequest,
  operationId: string,
  actorUserId: string,
  generationId: string,
  options: { auditFailures?: boolean } = {},
): Promise<{ input: ReportGenerationHistoryInput } | { response: NextResponse }> {
  const auditFailures = options.auditFailures !== false;
  if (parsed.kind === "single_action") return resolveSingleActionInput(parsed, operationId, actorUserId, generationId, auditFailures);
  if (parsed.kind === "organization") return resolveOrganizationInput(parsed, operationId, actorUserId, generationId, auditFailures);
  return resolveMultiActionInput(parsed, operationId, actorUserId, generationId, auditFailures);
}
