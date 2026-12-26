/**
 * API admin Brigade Verte — Parcours Éco-Citoyen Quartier Propre.
 *
 * ACCÈS : IMU max uniquement (requireCreatorAccess).
 * AUDIT : toute mutation écrit dans admin_operations_audit via la RPC PostgreSQL atomique ou le handler d'erreur.
 *
 * GET  /api/admin/brigade-verte?actionId=<uuid>          → qualification + historique
 * GET  /api/admin/brigade-verte?query=<text>&date=<date>&page=<number> → recherche paginée d'actions éligibles
 * POST /api/admin/brigade-verte { action: "qualify", actionId, justificationUrl, qualificationReason }
 * POST /api/admin/brigade-verte { action: "revoke", qualificationId, revocationReason }
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCreatorAccess } from "@/lib/authz";
import { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import { adminErrorResponse, newOperationId } from "@/lib/admin/response";
import { adminAccessErrorJsonResponse } from "@/lib/http/auth-responses";
import {
  qualifyAction,
  revokeQualification,
  getQualificationWithHistory,
  searchEligibleActions,
} from "@/lib/brigade-verte/brigade-verte-service";

export const runtime = "nodejs";

// ---------------------------------------------------------------------------
// Schémas de validation
// ---------------------------------------------------------------------------

const qualifyPayloadSchema = z.object({
  action: z.literal("qualify"),
  actionId: z.string().uuid({ message: "actionId doit être un UUID valide." }),
  justificationUrl: z
    .string()
    .url({ message: "justificationUrl doit être une URL valide." })
    .refine((url) => url.startsWith("https://"), {
      message: "justificationUrl doit commencer par https://.",
    }),
  qualificationReason: z
    .string()
    .trim()
    .min(5, { message: "Le motif de qualification doit comporter au moins 5 caractères." })
    .max(500, { message: "Le motif de qualification ne peut pas dépasser 500 caractères." }),
});

const revokePayloadSchema = z.object({
  action: z.literal("revoke"),
  qualificationId: z.string().uuid({ message: "qualificationId doit être un UUID valide." }),
  revocationReason: z
    .string()
    .trim()
    .min(5, { message: "Le motif de révocation doit comporter au moins 5 caractères." })
    .max(500, { message: "Le motif de révocation ne peut pas dépasser 500 caractères." }),
});

const brigadeVerteAdminPayloadSchema = z.discriminatedUnion("action", [
  qualifyPayloadSchema,
  revokePayloadSchema,
]);

type QualifyPayload = z.infer<typeof qualifyPayloadSchema>;
type RevokePayload = z.infer<typeof revokePayloadSchema>;

async function recordInvalidPayload(params: {
  operationId: string;
  userId: string;
  code: "invalid_json" | "invalid_payload";
  fieldErrors?: Record<string, string[] | undefined>;
}) {
  await appendAdminOperationAudit({
    operationId: params.operationId,
    at: new Date().toISOString(),
    actorUserId: params.userId,
    operationType: "brigade_verte_qualification",
    outcome: "error",
    details: {
      code: params.code,
      ...(params.fieldErrors ? { fieldErrors: params.fieldErrors } : {}),
    },
  });
}

async function qualifyBrigadeAction(payload: QualifyPayload, userId: string, operationId: string): Promise<Response> {
  const result = await qualifyAction({
    actionId: payload.actionId,
    justificationUrl: payload.justificationUrl,
    qualificationReason: payload.qualificationReason,
    qualifiedBy: userId,
    operationId,
  });
  if (result.ok) {
    return NextResponse.json({
      ok: true,
      qualificationId: result.qualificationId,
      decision: result.decision,
      idempotent: result.idempotent ?? false,
      operationId,
    }, { status: 200 });
  }

  await appendAdminOperationAudit({
    operationId,
    at: new Date().toISOString(),
    actorUserId: userId,
    operationType: "brigade_verte_qualification",
    outcome: "error",
    targetId: payload.actionId,
    details: { error: result.error, message: result.message },
  });
  const alreadyActive = result.error === "already_active";
  return adminErrorResponse({
    status: alreadyActive ? 409 : result.error === "action_not_eligible" ? 422 : 500,
    code: alreadyActive ? "state_conflict" : "server_error",
    message: result.message,
    hint: alreadyActive
      ? "Cette action est déjà qualifiée Brigade Verte. Révoquer d'abord avant de requalifier."
      : "Vérifier l'éligibilité de l'action.",
    operationId,
  });
}

async function revokeBrigadeQualification(payload: RevokePayload, userId: string, operationId: string): Promise<Response> {
  const result = await revokeQualification({
    qualificationId: payload.qualificationId,
    revocationReason: payload.revocationReason,
    revokedBy: userId,
    operationId,
  });
  if (result.ok) {
    return NextResponse.json({ ok: true, idempotent: result.idempotent ?? false, operationId }, { status: 200 });
  }

  await appendAdminOperationAudit({
    operationId,
    at: new Date().toISOString(),
    actorUserId: userId,
    operationType: "brigade_verte_qualification",
    outcome: "error",
    targetId: payload.qualificationId,
    details: { error: result.error, message: result.message },
  });
  const notFound = result.error === "not_found";
  const alreadyRevoked = result.error === "already_revoked";
  return adminErrorResponse({
    status: notFound ? 404 : alreadyRevoked ? 409 : 500,
    code: notFound ? "not_found" : alreadyRevoked ? "state_conflict" : "server_error",
    message: result.message,
    hint: notFound ? "Vérifier l'identifiant de qualification." : "Cette qualification est déjà révoquée.",
    operationId,
  });
}

// ---------------------------------------------------------------------------
// GET
// ---------------------------------------------------------------------------

export async function GET(request: Request): Promise<Response> {
  const operationId = newOperationId();
  const access = await requireCreatorAccess();
  if (!access.ok) {
    return adminAccessErrorJsonResponse(access, operationId);
  }

  const url = new URL(request.url);
  const actionId = url.searchParams.get("actionId");
  const query = url.searchParams.get("query") ?? undefined;
  const date = url.searchParams.get("date") ?? undefined;
  const pageStr = url.searchParams.get("page");
  const page = pageStr ? parseInt(pageStr, 10) : 1;

  if (actionId) {
    // Lecture de la qualification + historique pour une action spécifique
    const { qualification, history } = await getQualificationWithHistory(actionId);
    return NextResponse.json({ qualification, history });
  }

  // Recherche d'actions éligibles
  const searchResult = await searchEligibleActions({ query, date, page });
  return NextResponse.json(searchResult);
}

// ---------------------------------------------------------------------------
// POST
// ---------------------------------------------------------------------------

export async function POST(request: Request): Promise<Response> {
  const operationId = newOperationId();
  const access = await requireCreatorAccess();
  if (!access.ok) {
    return adminAccessErrorJsonResponse(access, operationId);
  }

  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    await recordInvalidPayload({ operationId, userId: access.userId, code: "invalid_json" });
    return adminErrorResponse({
      status: 400,
      code: "invalid_json",
      message: "Payload JSON invalide.",
      hint: "Vérifier le JSON avant de relancer.",
      operationId,
    });
  }

  const parsed = brigadeVerteAdminPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    await recordInvalidPayload({ operationId, userId: access.userId, code: "invalid_payload", fieldErrors });
    return adminErrorResponse({
      status: 400,
      code: "invalid_payload",
      message: "Payload invalide.",
      hint: "Vérifier les champs action, actionId/qualificationId, justificationUrl/qualificationReason/revocationReason.",
      operationId,
      details: fieldErrors,
    });
  }
  return parsed.data.action === "qualify"
    ? qualifyBrigadeAction(parsed.data, access.userId, operationId)
    : revokeBrigadeQualification(parsed.data, access.userId, operationId);
}
