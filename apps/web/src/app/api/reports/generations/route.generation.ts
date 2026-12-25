import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { buildPdfReportFilename } from "@/lib/pdf-export/simple-pdf";
import { OrganizationServiceError } from "@/lib/organizations/service";
import { revalidateOrganizationReportScope } from "@/lib/reports/organization-report-history-access";
import {
  getReportExportAvailability,
  getReportExportQuotaDay,
  releaseReportExportSlot,
  resolveReportExportRole,
  reserveReportExportSlot,
} from "@/lib/reports/report-export-quota";
import { getReportExportDailyLimit, type ReportExportRole } from "@/lib/reports/report-export-quota-contract";
import type { ReportGenerationHistoryInput } from "@/lib/reports/report-generation-history-contract";
import {
  auditReportGenerationError,
  auditReportGenerationSuccess,
  persistReportGenerationWithQuota,
  type ReportGenerationReservation,
} from "./route.persistence";
import { parseReportGenerationRequest, resolveReportGenerationInput } from "./route.input";

const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

async function reserveReportGenerationQuota(operationId: string, actorUserId: string, role: ReportExportRole): Promise<
  { reservation: ReportGenerationReservation } | { response: NextResponse }
> {
  try {
    const dailyLimit = getReportExportDailyLimit("pdf", role)!;
    const reservation = role === "admin" || role === "max"
      ? await reserveReportExportSlot(actorUserId, "pdf", dailyLimit)
      : await reserveReportExportSlot(actorUserId);
    if (!reservation.allowed) {
      await auditReportGenerationError(operationId, actorUserId, { stage: "quota", code: "daily_quota_exceeded" });
      return {
        response: NextResponse.json({
          error: "Le quota journalier PDF est épuisé.",
          quotaDay: reservation.quotaDay,
          remaining: "remaining" in reservation ? reservation.remaining : 0,
          limit: dailyLimit,
        }, { status: 429, headers: PRIVATE_NO_STORE_HEADERS }),
      };
    }
    return { reservation };
  } catch {
    await auditReportGenerationError(operationId, actorUserId, { stage: "quota", code: "quota_unavailable" });
    return { response: NextResponse.json({ error: "Quota d'export temporairement indisponible." }, { status: 503, headers: PRIVATE_NO_STORE_HEADERS }) };
  }
}

async function mapPostPersistenceAuditFailure(
  operationId: string,
  actorUserId: string,
  generationId: string,
): Promise<NextResponse> {
  try {
    await auditReportGenerationError(operationId, actorUserId, {
      stage: "audit",
      code: "audit_failed_after_persistence",
      generationId,
    }, generationId);
  } catch (reportingError) {
    console.error("Report generation audit failure could not be recorded", {
      operationId,
      generationId,
      error: reportingError instanceof Error ? reportingError.message : "unknown_error",
    });
  }
  return NextResponse.json({
    error: "Le rapport a été enregistré, mais son journal d'audit est indisponible. Ne relancez pas cette action.",
    code: "audit_failed_after_persistence",
    persisted: true,
    generationId,
  }, { status: 503, headers: PRIVATE_NO_STORE_HEADERS });
}

async function revalidateOrganizationGenerationScope(
  actorUserId: string,
  input: ReportGenerationHistoryInput,
): Promise<NextResponse | null> {
  if (input.scopeKind !== "organization") return null;
  const organizationScope = input.payload.snapshotMetadata?.organizationScope;
  if (!organizationScope) return null;
  try {
    await revalidateOrganizationReportScope(actorUserId, organizationScope);
    return null;
  } catch (error) {
    const serviceError = error instanceof OrganizationServiceError ? error : null;
    const status = serviceError?.status === 403 ? 403 : serviceError?.status === 409 ? 409 : 503;
    const message = status === 403
      ? "Périmètre organisationnel non autorisé."
      : status === 409
        ? "Le périmètre du rapport a changé pendant sa génération."
        : "Bilan organisationnel temporairement indisponible.";
    return NextResponse.json({ error: message }, { status, headers: PRIVATE_NO_STORE_HEADERS });
  }
}

export async function generateReportGeneration(actorUserId: string, request: Request): Promise<NextResponse> {
  const operationId = `report-generation-${randomUUID()}`;
  const generationId = randomUUID();
  const role: ReportExportRole = await resolveReportExportRole(actorUserId);
  const parsed = await parseReportGenerationRequest(request, operationId, actorUserId);
  if ("response" in parsed) return parsed.response;

  const availability = await getReportExportAvailability(actorUserId, role).catch((error: unknown) => {
    console.error("Report export quota availability precheck failed; continuing to atomic reservation", {
      operationId,
      userId: actorUserId,
      error: error instanceof Error ? error.message : "unknown_error",
    });
    return null;
  });
  if (availability === "used") {
    await auditReportGenerationError(operationId, actorUserId, { stage: "quota", code: "daily_quota_exceeded" });
    const limit = getReportExportDailyLimit("pdf", role)!;
    return NextResponse.json({
      error: "Le quota journalier PDF est épuisé.",
      quotaDay: getReportExportQuotaDay(),
      quota: { format: "pdf", limit, remaining: 0, quotaDay: getReportExportQuotaDay() },
    }, { status: 429, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const resolved = await resolveReportGenerationInput(parsed.request, operationId, actorUserId, generationId);
  if ("response" in resolved) return resolved.response;
  const quota = await reserveReportGenerationQuota(operationId, actorUserId, role);
  if ("response" in quota) return quota.response;
  const prePersistAuthResponse = await revalidateOrganizationGenerationScope(actorUserId, resolved.input);
  if (prePersistAuthResponse) {
    await releaseReportExportSlot({ userId: actorUserId, reservation: quota.reservation }).catch(() => undefined);
    try {
      await auditReportGenerationError(operationId, actorUserId, {
        stage: "authorization",
        code: prePersistAuthResponse.status === 403 ? "organization_scope_unavailable" : prePersistAuthResponse.status === 409 ? "organization_scope_changed" : "organization_report_unavailable",
      });
    } catch (auditError) {
      console.error("Report generation pre-persistence authorization audit failed", {
        operationId,
        error: auditError instanceof Error ? auditError.message : "unknown_error",
      });
    }
    return prePersistAuthResponse;
  }
  const persisted = await persistReportGenerationWithQuota({
    operationId,
    actorUserId,
    input: resolved.input,
    reservation: quota.reservation,
    generationId,
  });
  if ("response" in persisted) return persisted.response;

  try {
    await auditReportGenerationSuccess(operationId, actorUserId, persisted.item, resolved.input, persisted.persistenceReconciled);
  } catch (auditError) {
    console.error("Report generation success audit failed after persistence", {
      operationId,
      generationId: persisted.item.id,
      error: auditError instanceof Error ? auditError.message : "unknown_error",
    });
    return mapPostPersistenceAuditFailure(operationId, actorUserId, persisted.item.id);
  }
  const postPersistAuthResponse = await revalidateOrganizationGenerationScope(actorUserId, resolved.input);
  if (postPersistAuthResponse) return postPersistAuthResponse;
  return NextResponse.json({
    item: persisted.item,
    payload: resolved.input.payload,
    filename: buildPdfReportFilename({ rubrique: resolved.input.payload.rubrique, periode: resolved.input.payload.periode }),
    quota: {
      format: "pdf",
      limit: getReportExportDailyLimit("pdf", role),
      remaining: "remaining" in quota.reservation ? quota.reservation.remaining : 0,
      quotaDay: quota.reservation.quotaDay,
    },
  }, { headers: PRIVATE_NO_STORE_HEADERS });
}
