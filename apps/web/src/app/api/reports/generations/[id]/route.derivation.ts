import { randomUUID } from "node:crypto";
import { getCurrentUserIdentity } from "@/lib/authz";
import { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import { OrganizationServiceError } from "@/lib/organizations/service";
import {
  InvalidReportGenerationIdError,
  persistDerivedReportGeneration,
  resolveDerivedReportGenerationPersistence,
} from "@/lib/reports/report-generation-history-store";
import {
  getAccessibleReportGenerationSnapshot,
  revalidateOrganizationReportScope,
} from "@/lib/reports/organization-report-history-access";
import { InvalidReportGenerationSnapshotError } from "@/lib/reports/report-generation-payload";
import {
  assertReportGenerationCanBeDerived,
  ReportGenerationDerivationUnavailableError,
} from "@/lib/reports/report-generation-derivation";
import { buildPdfReportFilename } from "@/lib/pdf-export/simple-pdf";
import { releaseReportExportSlot, reserveReportExportSlot } from "@/lib/reports/report-export-quota";
import { getReportExportDailyLimit, type ReportExportRole } from "@/lib/reports/report-export-quota-contract";

type Source = NonNullable<Awaited<ReturnType<typeof getAccessibleReportGenerationSnapshot>>>;
type Item = Awaited<ReturnType<typeof persistDerivedReportGeneration>>;

export type DerivationFailure =
  | { kind: "forbidden" }
  | { kind: "scope_changed" }
  | { kind: "invalid_id" }
  | { kind: "invalid_snapshot" }
  | { kind: "source_unavailable" }
  | { kind: "not_found" }
  | { kind: "incompatible" }
  | { kind: "quota_unavailable" }
  | { kind: "quota_exceeded"; quotaDay: string }
  | { kind: "persistence_uncertain"; generationId: string }
  | { kind: "persistence_failed" }
  | { kind: "audit_failed"; generationId: string };

export type DerivationResult =
  | { kind: "success"; item: Item; generation: Source & { id: string; filename: string; generatedAt: string; snapshot: Source["snapshot"] } }
  | { kind: "failure"; failure: DerivationFailure };

async function resolveDerivationSource(id: string, userId: string): Promise<{ source: Source } | { failure: DerivationFailure }> {
  try {
    const source = await getAccessibleReportGenerationSnapshot(userId, id);
    return source ? { source } : { failure: { kind: "not_found" } };
  } catch (error) {
    if (error instanceof OrganizationServiceError) {
      if (error.status === 403) return { failure: { kind: "forbidden" } };
      if (error.status === 409) return { failure: { kind: "scope_changed" } };
    }
    if (error instanceof InvalidReportGenerationIdError) return { failure: { kind: "invalid_id" } };
    if (error instanceof InvalidReportGenerationSnapshotError) return { failure: { kind: "invalid_snapshot" } };
    return { failure: { kind: "source_unavailable" } };
  }
}

async function reserveDerivationQuota(operationId: string, userId: string, targetId: string, role: ReportExportRole): Promise<{ reservation: Awaited<ReturnType<typeof reserveReportExportSlot>> } | { failure: DerivationFailure }> {
  try {
    const reservation = await reserveReportExportSlot(userId, "pdf", getReportExportDailyLimit("pdf", role)!);
    if (!reservation.allowed) {
      await appendAdminOperationAudit({
        operationId,
        at: new Date().toISOString(),
        actorUserId: userId,
        operationType: "admin_operation",
        outcome: "error",
        targetId,
        details: { operation: "derive_report_generation", stage: "quota", code: "daily_quota_exceeded" },
      });
      return { failure: { kind: "quota_exceeded", quotaDay: reservation.quotaDay } };
    }
    return { reservation };
  } catch {
    await appendAdminOperationAudit({
      operationId,
      at: new Date().toISOString(),
      actorUserId: userId,
      operationType: "admin_operation",
      outcome: "error",
      targetId,
      details: { operation: "derive_report_generation", stage: "quota", code: "quota_unavailable" },
    });
    return { failure: { kind: "quota_unavailable" } };
  }
}

async function auditDerivationFailure(params: {
  operationId: string;
  userId: string;
  targetId: string;
  details: Record<string, unknown>;
  message: string;
  context: Record<string, unknown>;
}): Promise<void> {
  try {
    await appendAdminOperationAudit({
      operationId: params.operationId,
      at: new Date().toISOString(),
      actorUserId: params.userId,
      operationType: "admin_operation",
      outcome: "error",
      targetId: params.targetId,
      details: params.details,
    });
  } catch (error) {
    console.error(params.message, { ...params.context, error });
  }
}

async function persistDerivation(params: {
  operationId: string;
  userId: string;
  source: Source;
  reservation: Awaited<ReturnType<typeof reserveReportExportSlot>>;
  generationId: string;
  generatedAt: string;
}): Promise<{ item: Item } | { failure: DerivationFailure }> {
  try {
    return {
      item: await persistDerivedReportGeneration({
        createdByClerkId: params.userId,
        source: params.source,
        generationId: params.generationId,
        generatedAt: params.generatedAt,
      }),
    };
  } catch (persistenceError) {
    const resolution = await resolveDerivedReportGenerationPersistence({
      createdByClerkId: params.userId,
      generationId: params.generationId,
      sourceGenerationId: params.source.id,
    });
    if (resolution.kind === "persisted") return { item: resolution.item };
    if (resolution.kind === "uncertain") {
      console.error("Report derived generation persistence outcome is uncertain", {
        operationId: params.operationId,
        generationId: params.generationId,
        sourceGenerationId: params.source.id,
        error: persistenceError,
      });
      await auditDerivationFailure({
        operationId: params.operationId,
        userId: params.userId,
        targetId: params.generationId,
        details: { operation: "derive_report_generation", stage: "persistence", code: "persistence_uncertain", sourceGenerationId: params.source.id },
        message: "Report derived generation uncertainty audit failed",
        context: { operationId: params.operationId, generationId: params.generationId, sourceGenerationId: params.source.id },
      });
      return { failure: { kind: "persistence_uncertain", generationId: params.generationId } };
    }
    await releaseReportExportSlot({ userId: params.userId, reservation: params.reservation }).catch(() => undefined);
    await auditDerivationFailure({
      operationId: params.operationId,
      userId: params.userId,
      targetId: params.source.id,
      details: { operation: "derive_report_generation", stage: "persistence", code: "persistence_failed" },
      message: "Report derived generation persistence failure audit failed",
      context: { operationId: params.operationId, generationId: params.generationId, sourceGenerationId: params.source.id },
    });
    return { failure: { kind: "persistence_failed" } };
  }
}

function buildDerivedGeneration(source: Source, item: Item, generationId: string, generatedAt: string) {
  const metadata = source.snapshot.snapshotMetadata!;
  const snapshot = {
    ...source.snapshot,
    snapshotMetadata: { ...metadata, generationId, sourceGenerationId: source.id, generatedAt },
    data: { ...source.snapshot.data, generatedAt },
  };
  return {
    ...source,
    id: item.id,
    filename: buildPdfReportFilename({ rubrique: snapshot.rubrique, periode: snapshot.periode }),
    generatedAt,
    snapshot,
  };
}

async function auditDerivationSuccess(params: {
  operationId: string;
  userId: string;
  sourceId: string;
  generationId: string;
}): Promise<DerivationFailure | null> {
  try {
    await appendAdminOperationAudit({
      operationId: params.operationId,
      at: new Date().toISOString(),
      actorUserId: params.userId,
      operationType: "admin_operation",
      outcome: "success",
      targetId: params.generationId,
      details: { operation: "derive_report_generation", stage: "persistence", sourceGenerationId: params.sourceId },
    });
    return null;
  } catch (auditError) {
    console.error("Report derived generation success audit failed after persistence", {
      operationId: params.operationId,
      generationId: params.generationId,
      sourceGenerationId: params.sourceId,
      error: auditError,
    });
    try {
      await appendAdminOperationAudit({
        operationId: params.operationId,
        at: new Date().toISOString(),
        actorUserId: params.userId,
        operationType: "admin_operation",
        outcome: "error",
        targetId: params.generationId,
        details: { operation: "derive_report_generation", stage: "audit", code: "audit_failed_after_persistence", sourceGenerationId: params.sourceId },
      });
    } catch (reportingError) {
      console.error("Report derived generation audit failure could not be recorded", {
        operationId: params.operationId,
        generationId: params.generationId,
        sourceGenerationId: params.sourceId,
        error: reportingError,
      });
    }
    return { kind: "audit_failed", generationId: params.generationId };
  }
}

async function revalidateOrganizationDerivationScope(
  userId: string,
  source: Source,
): Promise<DerivationFailure | null> {
  if (source.scopeKind !== "organization" || !source.organizationScope) return null;
  try {
    await revalidateOrganizationReportScope(userId, source.organizationScope);
    return null;
  } catch (error) {
    if (error instanceof OrganizationServiceError) {
      if (error.status === 403) return { kind: "forbidden" };
      if (error.status === 409) return { kind: "scope_changed" };
    }
    return { kind: "source_unavailable" };
  }
}

export async function deriveReportGeneration(params: {
  id: string;
  userId: string;
  operationId: string;
}): Promise<DerivationResult> {
  const sourceResult = await resolveDerivationSource(params.id, params.userId);
  if ("failure" in sourceResult) return { kind: "failure", failure: sourceResult.failure };
  const identity = await getCurrentUserIdentity({ userId: params.userId, readOnly: true });
  const role: ReportExportRole = identity?.userId === params.userId ? identity.role : "benevole";
  try {
    assertReportGenerationCanBeDerived(sourceResult.source.snapshot);
  } catch (error) {
    if (!(error instanceof ReportGenerationDerivationUnavailableError)) throw error;
    await auditDerivationFailure({
      operationId: params.operationId,
      userId: params.userId,
      targetId: sourceResult.source.id,
      details: {
        operation: "derive_report_generation",
        stage: "compatibility",
        code: "derivation_incompatible",
      },
      message: "Report derived generation compatibility audit failed",
      context: {
        operationId: params.operationId,
        sourceGenerationId: sourceResult.source.id,
      },
    });
    return { kind: "failure", failure: { kind: "incompatible" } };
  }
  const quota = await reserveDerivationQuota(params.operationId, params.userId, sourceResult.source.id, role);
  if ("failure" in quota) return { kind: "failure", failure: quota.failure };
  const prePersistFailure = await revalidateOrganizationDerivationScope(params.userId, sourceResult.source);
  if (prePersistFailure) {
    await releaseReportExportSlot({ userId: params.userId, reservation: quota.reservation }).catch(() => undefined);
    await auditDerivationFailure({
      operationId: params.operationId,
      userId: params.userId,
      targetId: sourceResult.source.id,
      details: { operation: "derive_report_generation", stage: "authorization", code: prePersistFailure.kind },
      message: "Report derived generation pre-persistence authorization audit failed",
      context: { operationId: params.operationId, sourceGenerationId: sourceResult.source.id },
    });
    return { kind: "failure", failure: prePersistFailure };
  }
  const generationId = randomUUID();
  const generatedAt = new Date().toISOString();
  const persisted = await persistDerivation({
    operationId: params.operationId,
    userId: params.userId,
    source: sourceResult.source,
    reservation: quota.reservation,
    generationId,
    generatedAt,
  });
  if ("failure" in persisted) return { kind: "failure", failure: persisted.failure };
  const auditFailure = await auditDerivationSuccess({
    operationId: params.operationId,
    userId: params.userId,
    sourceId: sourceResult.source.id,
    generationId: persisted.item.id,
  });
  if (auditFailure) return { kind: "failure", failure: auditFailure };
  const postPersistFailure = await revalidateOrganizationDerivationScope(params.userId, sourceResult.source);
  if (postPersistFailure) return { kind: "failure", failure: postPersistFailure };
  return {
    kind: "success",
    item: persisted.item,
    generation: buildDerivedGeneration(sourceResult.source, persisted.item, generationId, generatedAt),
  };
}
