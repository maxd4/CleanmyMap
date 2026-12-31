import { requireAdminAccess } from "@/lib/authz";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import { normalizeModerationReason } from "@/lib/actions/moderation-audit";
import { adminErrorResponse, newOperationId } from "@/lib/admin/response";
import { adminAccessErrorJsonResponse } from "@/lib/http/auth-responses";
import {
  moderateAction,
} from "./route.action";
import { moderateActionCollaboration } from "./route.action-collaboration";
import { moderateCleanPlace } from "./route.clean-place";
import {
  MODERATION_CONFIRM_PHRASE,
  moderationPayloadSchema,
  isValidModerationConfirmationPhrase,
  resolveActionModerationOperation,
  type ModerationErrorStage,
} from "./route.shared";

export const runtime = "nodejs";

type ModerationPayload = import("zod").infer<typeof moderationPayloadSchema>;
type AdminErrorCode = Parameters<typeof adminErrorResponse>[0]["code"];
type PreparedModeration = {
  payload: ModerationPayload;
  requiredReasonOperation: ReturnType<typeof resolveActionModerationOperation> | null;
  reason: string | null;
};

async function moderationInputError(params: {
  operationId: string;
  userId: string;
  status: number;
  code: AdminErrorCode;
  message: string;
  hint: string;
  auditDetails?: Record<string, unknown>;
  responseDetails?: unknown;
  targetId?: string;
}) {
  await appendAdminOperationAudit({
    operationId: params.operationId,
    at: new Date().toISOString(),
    actorUserId: params.userId,
    operationType: "moderation",
    outcome: "error",
    ...(params.targetId ? { targetId: params.targetId } : {}),
    details: {
      code: params.code,
      ...params.auditDetails,
    },
  });
  return adminErrorResponse({
    status: params.status,
    code: params.code,
    message: params.message,
    hint: params.hint,
    operationId: params.operationId,
    ...(params.responseDetails ? { details: params.responseDetails } : {}),
  });
}

async function parseModerationRequest(request: Request, operationId: string, userId: string): Promise<PreparedModeration | Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return moderationInputError({
      operationId,
      userId,
      status: 400,
      code: "invalid_json",
      message: "Invalid JSON payload",
      hint: "Verifier le JSON de moderation puis relancer.",
    });
  }
  const parsed = moderationPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return moderationInputError({
      operationId,
      userId,
      status: 400,
      code: "invalid_payload",
      message: "Invalid payload",
      hint: "Le payload doit cibler une entite action|clean_place avec un statut valide.",
      responseDetails: parsed.error.flatten().fieldErrors,
    });
  }
  if (!isValidModerationConfirmationPhrase(parsed.data.confirmPhrase)) {
    return moderationInputError({
      operationId,
      userId,
      status: 409,
      code: "confirmation_required",
      message: "Explicit confirmation phrase required",
      hint: `Renseigne exactement la phrase: ${MODERATION_CONFIRM_PHRASE}`,
    });
  }
  const requiredReasonOperation = parsed.data.entityType === "action"
    ? resolveActionModerationOperation(parsed.data)
    : null;
  const reason = normalizeModerationReason(parsed.data.reason, { required: Boolean(requiredReasonOperation) });
  if (requiredReasonOperation && !reason) {
    return moderationInputError({
      operationId,
      userId,
      status: 400,
      code: "reason_required",
      message: "Motif de modération obligatoire.",
      hint: "Renseigne un motif clair d'au moins 5 caractères pour cette opération sensible.",
      targetId: parsed.data.id,
      auditDetails: { entityType: parsed.data.entityType, operation: requiredReasonOperation },
    });
  }
  return { payload: parsed.data, requiredReasonOperation, reason };
}

async function executeModeration(value: PreparedModeration, userId: string, operationId: string): Promise<Response> {
  const supabase = getSupabaseAdminClient();
  let auditRecorded = false;
  let errorStage: ModerationErrorStage = "lookup";
  const appendAuditOnce = async (entry: Parameters<typeof appendAdminOperationAudit>[0]): Promise<void> => {
    if (auditRecorded) return;
    auditRecorded = true;
    await appendAdminOperationAudit(entry);
  };
  const setErrorStage = (stage: ModerationErrorStage) => { errorStage = stage; };

  try {
    if (value.payload.entityType === "action") {
      if (value.payload.collaborationOperation) {
        return await moderateActionCollaboration({
          supabase,
          payload: value.payload,
          operationId,
          actorUserId: userId,
          reason: value.reason,
          appendAuditOnce,
        });
      }
      return await moderateAction({
        supabase,
        payload: value.payload,
        operationId,
        actorUserId: userId,
        requiredReasonOperation: value.requiredReasonOperation,
        reason: value.reason,
        appendAuditOnce,
        setErrorStage,
      });
    }
    return await moderateCleanPlace({
      supabase,
      payload: value.payload,
      operationId,
      actorUserId: userId,
      reason: value.reason,
      appendAuditOnce,
      setErrorStage,
    });
  } catch {
    console.error("[Admin Moderation] Operation failed", { operationId, stage: errorStage });
    await appendAuditOnce({
      operationId,
      at: new Date().toISOString(),
      actorUserId: userId,
      operationType: "moderation",
      outcome: "error",
      targetId: value.payload.id,
      details: {
        code: "server_error",
        entityType: value.payload.entityType,
        stage: errorStage,
        ...(value.requiredReasonOperation ? { operation: value.requiredReasonOperation } : {}),
        ...(value.reason ? { reason: value.reason } : {}),
      },
    });
    return adminErrorResponse({
      status: 500,
      code: "server_error",
      message: "La modération a échoué.",
      hint: "Verifier la connectivite base de donnees et relancer l'operation.",
      operationId,
    });
  }
}

export async function POST(request: Request) {
  const operationId = newOperationId();
  const access = await requireAdminAccess();
  if (!access.ok) {
    return adminAccessErrorJsonResponse(access, operationId);
  }

  const prepared = await parseModerationRequest(request, operationId, access.userId);
  if (prepared instanceof Response) return prepared;
  return executeModeration(prepared, access.userId, operationId);
}
