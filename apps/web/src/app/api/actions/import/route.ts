import { z } from "zod";
import type { ActionStatus } from "@/lib/actions/types";
import { createAction } from "@/lib/actions/store";
import { appendActionMetadataToNotes } from "@/lib/actions/metadata";
import { isValidAssociationName } from "@/lib/actions/association-options";
import type { ActionDataQualitySummary } from "@/lib/actions/quality/data-quality-types";
import { normalizeExternalActionImport } from "@/lib/actions/unified-source";
import { requireAdminAccess } from "@/lib/authz";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import {
  createDryRunProof,
  hashImportPayload,
  verifyDryRunProof,
} from "@/lib/admin/import/dry-run-proof";
import {
  adminErrorResponse,
  adminSuccessResponse,
  newOperationId,
} from "@/lib/admin/response";
import { adminAccessErrorJsonResponse } from "@/lib/http/auth-responses";
import { acquireBackpressure, releaseBackpressure } from "@/lib/backpressure";
import { isIsoDateString } from "@/lib/security/validation";
import { ACTION_WASTE_MEASUREMENT_METHODS } from "@/lib/waste/measurement";
import { hasUnsupportedCigaretteButtsVisionEstimate } from "@/lib/actions/metadata";
import { declaredActivitySummaryFieldsSchema } from "@/lib/validation/action-preparation";
import { readBoundedRequestJson, RequestBodyTooLargeError } from "@/lib/http/bounded-request-body";

export const runtime = "nodejs";
const IMPORT_CONFIRM_PHRASE = "CONFIRMER IMPORT";
const MAX_IMPORT_BODY_BYTES = 8_000_000;

const importActionSchema = z.object({
  actorName: z.string().trim().min(1).max(200).optional(),
  associationName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((value) => isValidAssociationName(value), "Association invalide.")
    .optional(),
  actionDate: z
    .string()
    .refine(isIsoDateString, "Date attendue au format YYYY-MM-DD"),
  locationLabel: z.string().trim().min(2).max(255),
  departmentCode: z.string().trim().max(20).nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  // Les bornes sont auditees par le contrat commun pour distinguer invalide et partiel.
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  wasteKg: z.number().nullable(),
  wasteMeasurementMethod: z.enum(ACTION_WASTE_MEASUREMENT_METHODS).nullable().optional(),
  cigaretteButts: z.number().int().nullable(),
  volunteersCount: z.number().int().min(1).max(500),
  durationMinutes: z.number().int(),
  ...declaredActivitySummaryFieldsSchema.shape,
  notes: z.string().trim().max(2000).refine(
    (value) => !hasUnsupportedCigaretteButtsVisionEstimate(value),
    "Les estimations visuelles ou IA ne peuvent pas porter sur les mégots.",
  ).optional(),
  visionEstimate: z.never().nullable().optional(),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
});

const importPayloadSchema = z.object({
  items: z.array(importActionSchema).min(1).max(2000),
  dryRunProof: z.string().min(24).optional(),
  confirmPhrase: z.string().trim().max(120).optional(),
});

type ImportItem = z.infer<typeof importActionSchema>;

type PreparedImport = {
  payload: ReturnType<typeof normalizeExternalActionImport>["payload"];
  status: Exclude<ActionStatus, "cancelled">;
  dataQuality: ActionDataQualitySummary;
};

type ImportStage = "preparation" | "item_write" | "audit_finalize";
type ImportProgress = {
  dryRun: boolean;
  attemptedCount: number;
  importedCount: number;
  currentItemIndex: number | null;
  totalCount: number;
  stage: ImportStage;
  stats: ReturnType<typeof buildImportStats> | undefined;
  finalAuditAttempted: boolean;
};
type ParsedImportPayload = z.infer<typeof importPayloadSchema>;
type PreparedImportBatch = {
  preparedItems: PreparedImport[];
  payloadHash: string;
  stats: ReturnType<typeof buildImportStats>;
  proofToken: string | null;
  confirmationPhrase: string | null;
};

function extractProofFromRequest(
  parsed: z.infer<typeof importPayloadSchema>,
  request: Request,
): string | null {
  return parsed.dryRunProof ?? request.headers.get("x-import-dry-run-proof");
}

function extractConfirmationPhrase(
  parsed: z.infer<typeof importPayloadSchema>,
  request: Request,
): string | null {
  return parsed.confirmPhrase ?? request.headers.get("x-admin-confirmation");
}

function isValidImportConfirmationPhrase(value: string | null): boolean {
  return (value ?? "").trim().toUpperCase() === IMPORT_CONFIRM_PHRASE;
}

async function auditImportFailure(params: {
  operationId: string;
  userId: string;
  dryRun: boolean;
  code: string;
}): Promise<void> {
  await appendAdminOperationAudit({
    operationId: params.operationId,
    at: new Date().toISOString(),
    actorUserId: params.userId,
    operationType: params.dryRun ? "import_dry_run" : "import_confirm",
    outcome: "error",
    details: { code: params.code },
  });
}

function prepareImportItem(item: ImportItem): PreparedImport {
  const normalized = normalizeExternalActionImport({
    type: "action",
    source: "admin_import",
    location: {
      label: item.locationLabel,
      latitude: item.latitude ?? undefined,
      longitude: item.longitude ?? undefined,
      departmentCode: item.departmentCode ?? null,
      departmentName: item.departmentName ?? null,
    },
    dates: { observedAt: item.actionDate },
    metadata: {
      actorName: item.actorName,
      associationName: item.associationName,
      wasteKg: item.wasteKg,
      wasteMeasurementMethod: item.wasteMeasurementMethod,
      cigaretteButts: item.cigaretteButts,
      volunteersCount: item.volunteersCount,
      durationMinutes: item.durationMinutes,
      notes:
        appendActionMetadataToNotes(item.notes, {
          associationName: item.associationName,
        }) ?? undefined,
    },
  });
  const preparationData = {
    ...(normalized.payload.preparationData ?? {}),
    durationMinutesDeclared: true,
    declaredTotalDistanceMeters: item.declaredTotalDistanceMeters,
    declaredStepCount: item.declaredStepCount,
    declaredActivitySummarySource: item.declaredActivitySummarySource ?? "unknown",
  };

  return {
    payload: { ...normalized.payload, preparationData },
    status: item.status ?? "approved",
    dataQuality: normalized.dataQuality,
  };
}

function buildImportStats(items: PreparedImport[]) {
  const stats = {
    withCoordinates: 0,
    missingCoordinates: 0,
    partialCoordinates: 0,
    invalidCoordinates: 0,
    totalWasteKg: 0,
    totalButts: 0,
    totalVolunteers: 0,
    blockingAnomalies: 0,
    warningAnomalies: 0,
    estimatedMeasures: 0,
    dateMin: null as string | null,
    dateMax: null as string | null,
  };

  for (const item of items) {
    const quality = item.dataQuality;
    if (quality.geolocation.state === "valid") stats.withCoordinates += 1;
    if (quality.geolocation.state === "missing") stats.missingCoordinates += 1;
    if (quality.geolocation.state === "partial") stats.partialCoordinates += 1;
    if (quality.geolocation.state === "invalid") stats.invalidCoordinates += 1;
    stats.totalWasteKg += Number(item.payload.wasteKg || 0);
    stats.totalButts += Number(item.payload.cigaretteButts || 0);
    stats.totalVolunteers += Number(item.payload.volunteersCount || 0);
    stats.blockingAnomalies += quality.blockingAnomalies.length;
    stats.warningAnomalies += quality.warnings.length;
    if (quality.provenance.measures === "estimated") stats.estimatedMeasures += 1;
    stats.dateMin =
      stats.dateMin === null || item.payload.actionDate < stats.dateMin
        ? item.payload.actionDate
        : stats.dateMin;
    stats.dateMax =
      stats.dateMax === null || item.payload.actionDate > stats.dateMax
        ? item.payload.actionDate
        : stats.dateMax;
  }

  return stats;
}

async function buildImportPreview(params: {
  preparedItems: PreparedImport[];
  payloadHash: string;
  stats: ReturnType<typeof buildImportStats>;
  operationId: string;
  userId: string;
}) {
  const proof = createDryRunProof({ userId: params.userId, payloadHash: params.payloadHash });
  await appendAdminOperationAudit({
    operationId: params.operationId,
    at: new Date().toISOString(),
    actorUserId: params.userId,
    operationType: "import_dry_run",
    outcome: "success",
    details: { count: params.preparedItems.length, payloadHash: params.payloadHash, stats: params.stats },
  });
  return adminSuccessResponse({
    operationId: params.operationId,
    payload: { status: "dry_run", count: params.preparedItems.length, stats: params.stats, dryRunProof: proof },
  });
}

async function validateImportConfirmation(params: {
  confirmationPhrase: string | null;
  proofToken: string | null;
  userId: string;
  payloadHash: string;
  stats: ReturnType<typeof buildImportStats>;
  operationId: string;
  dryRun: boolean;
}): Promise<Response | null> {
  if (!isValidImportConfirmationPhrase(params.confirmationPhrase)) {
    await auditImportFailure({ operationId: params.operationId, userId: params.userId, dryRun: params.dryRun, code: "confirmation_required" });
    return adminErrorResponse({
      status: 409,
      code: "confirmation_required",
      message: "Explicit confirmation phrase required",
      hint: `Renseigne exactement la phrase: ${IMPORT_CONFIRM_PHRASE}`,
      operationId: params.operationId,
    });
  }
  const verification = verifyDryRunProof({ token: params.proofToken ?? "", userId: params.userId, payloadHash: params.payloadHash });
  if (!verification.ok) {
    const outcome = verification.code === "expired"
      ? { code: "dry_run_expired" as const, message: "Dry-run proof expired", hint: "Relance la previsualisation dry-run avant de confirmer." }
      : verification.code === "mismatch"
        ? { code: "dry_run_mismatch" as const, message: "Dry-run proof mismatch", hint: "Le payload confirme ne correspond pas au dry-run valide." }
        : { code: "dry_run_required" as const, message: "Invalid dry-run proof", hint: "Regenerer un dry-run valide puis confirmer." };
    await auditImportFailure({ operationId: params.operationId, userId: params.userId, dryRun: params.dryRun, code: outcome.code });
    return adminErrorResponse({ status: 409, ...outcome, operationId: params.operationId });
  }
  if (params.stats.blockingAnomalies > 0) {
    await appendAdminOperationAudit({
      operationId: params.operationId,
      at: new Date().toISOString(),
      actorUserId: params.userId,
      operationType: "import_confirm",
      outcome: "error",
      details: { code: "data_quality_blocking", stats: params.stats },
    });
    return adminErrorResponse({
      status: 422,
      code: "data_quality_blocking",
      message: "L'import contient des anomalies bloquantes.",
      hint: "Corrige les dates, mesures ou geolocalisations partielles/invalides puis relance le dry-run.",
      operationId: params.operationId,
      details: params.stats,
    });
  }
  return null;
}

async function parseImportPayload(request: Request, operationId: string, userId: string, dryRun: boolean): Promise<ParsedImportPayload | Response> {
  let payload: unknown;
  try {
    payload = await readBoundedRequestJson(request, MAX_IMPORT_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      await auditImportFailure({ operationId, userId, dryRun, code: "payload_too_large" });
      return adminErrorResponse({
        status: 413,
        code: "payload_too_large",
        message: "Import trop volumineux.",
        hint: "Réduis l’import à 8 Mo maximum puis relance la prévisualisation.",
        operationId,
      });
    }
    await auditImportFailure({ operationId, userId, dryRun, code: "invalid_json" });
    return adminErrorResponse({
      status: 400,
      code: "invalid_json",
      message: "Invalid JSON payload",
      hint: "Verifie le JSON puis relance la previsualisation dry-run.",
      operationId,
    });
  }
  const parsed = importPayloadSchema.safeParse(payload);
  if (parsed.success) return parsed.data;
  await auditImportFailure({ operationId, userId, dryRun, code: "invalid_payload" });
  return adminErrorResponse({
    status: 400,
    code: "invalid_payload",
    message: "Invalid payload",
    hint: "Le payload doit contenir items[] avec les champs attendus.",
    operationId,
    details: parsed.error.flatten().fieldErrors,
  });
}

function prepareImportBatch(parsed: ParsedImportPayload, request: Request): PreparedImportBatch {
  const preparedItems = parsed.items.map(prepareImportItem);
  const payloadHash = hashImportPayload({ items: parsed.items });
  const stats = buildImportStats(preparedItems);
  return {
    preparedItems,
    payloadHash,
    stats,
    proofToken: extractProofFromRequest(parsed, request),
    confirmationPhrase: extractConfirmationPhrase(parsed, request),
  };
}

async function executeConfirmedImport(params: {
  batch: PreparedImportBatch;
  operationId: string;
  userId: string;
  progress: ImportProgress;
}) {
  const { batch, operationId, userId, progress } = params;
  const supabase = getSupabaseServerClient(true);
  progress.stage = "item_write";
  for (const [index, item] of batch.preparedItems.entries()) {
    progress.currentItemIndex = index;
    progress.attemptedCount = index + 1;
    await createAction(supabase, {
      userId,
      creationOrigin: "admin_import",
      payload: item.payload,
      // The ingestion actor is persisted as the technical creator required by the current actions schema.
      organizers: [],
      organizerRequirement: "optional",
      status: item.status,
      departmentAttribution: { trust: "trusted", source: "admin_import" },
    });
    progress.importedCount += 1;
  }
  progress.stage = "audit_finalize";
  progress.finalAuditAttempted = true;
  await appendAdminOperationAudit({
    operationId,
    at: new Date().toISOString(),
    actorUserId: userId,
    operationType: "import_confirm",
    outcome: "success",
    details: {
      count: progress.importedCount,
      attemptedCount: progress.attemptedCount,
      importedCount: progress.importedCount,
      currentItemIndex: progress.currentItemIndex,
      totalCount: progress.totalCount,
      stage: progress.stage,
      stats: progress.stats,
    },
  });
  return adminSuccessResponse({ status: 201, operationId, payload: { status: "imported", count: progress.importedCount, stats: batch.stats } });
}

export async function POST(request: Request) {
  const operationId = newOperationId();
  const bp = acquireBackpressure("import", operationId);
  const progress: ImportProgress = {
    dryRun: false,
    attemptedCount: 0,
    importedCount: 0,
    currentItemIndex: null,
    totalCount: 0,
    stage: "preparation",
    stats: undefined,
    finalAuditAttempted: false,
  };
  if (!bp.allowed) {
    return adminErrorResponse({
      status: 429,
      code: "backpressure",
      message: bp.reason || "System busy",
      hint: bp.retryAfter ? `Retry after ${bp.retryAfter} seconds` : "Try again later",
      operationId,
      details: { position: bp.position, retryAfter: bp.retryAfter },
    });
  }

  const access = await requireAdminAccess();
  if (!access.ok) {
    releaseBackpressure("import");
    return adminAccessErrorJsonResponse(access, operationId);
  }

  try {
    const parsed = await parseImportPayload(request, operationId, access.userId, progress.dryRun);
    if (parsed instanceof Response) return parsed;
    const batch = prepareImportBatch(parsed, request);
    progress.totalCount = batch.preparedItems.length;
    progress.stats = batch.stats;

    // A request without proof or confirmation is always a preview. The URL
    // must not decide whether the write path is reachable.
    if (!batch.proofToken && !batch.confirmationPhrase) {
      progress.dryRun = true;
      return await buildImportPreview({
        preparedItems: batch.preparedItems,
        payloadHash: batch.payloadHash,
        stats: batch.stats,
        operationId,
        userId: access.userId,
      });
    }
    const confirmationError = await validateImportConfirmation({
      confirmationPhrase: batch.confirmationPhrase,
      proofToken: batch.proofToken,
      userId: access.userId,
      payloadHash: batch.payloadHash,
      stats: batch.stats,
      operationId,
      dryRun: progress.dryRun,
    });
    if (confirmationError) return confirmationError;
    return await executeConfirmedImport({
      batch,
      operationId,
      userId: access.userId,
      progress,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[Admin Import] Import failed", { operationId, message });
    if (!progress.dryRun && !progress.finalAuditAttempted) {
      await appendAdminOperationAudit({
        operationId,
        at: new Date().toISOString(),
        actorUserId: access.userId,
        operationType: "import_confirm",
        outcome: "error",
        details: {
          code: "server_error",
          attemptedCount: progress.attemptedCount,
          importedCount: progress.importedCount,
          currentItemIndex: progress.currentItemIndex,
          failedItemIndex: progress.currentItemIndex,
          totalCount: progress.totalCount,
          stage: progress.stage,
          partialMutation: progress.importedCount > 0,
          ...(progress.stats ? { stats: progress.stats } : {}),
        },
      });
    }
    return adminErrorResponse({
      status: 500,
      code: "server_error",
      message: "L'import a échoué.",
      hint: "Verifier la connexion Supabase et relancer l'import.",
      operationId,
    });
  } finally {
    releaseBackpressure("import");
  }
}
