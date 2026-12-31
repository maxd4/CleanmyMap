import { randomUUID } from "node:crypto";
import { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import { env } from "@/lib/env";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { handleApiError, parseJsonBodyWithValidation } from "@/lib/http/api-errors";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getQuestSupabaseClient, questPrivateJson } from "@/app/api/gamification/quest/quest-route-helpers";
import {
  applyQuestSelfTestAction,
  authorizeQuestSelfTestOwner,
  questSelfTestActionSchema,
} from "@/lib/gamification/quest/quest-selftest";

const ROUTE_LABEL = "POST /api/admin/quest/self-test";
const RATE_LIMIT = { limit: 6, window: 60 } as const;

// Justification no-store: this route returns the owner's mutable private quest state and never serves a shared projection.
function privateResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function auditEntry(actorUserId: string, operationId: string, correlationId: string, stage: "before" | "after", action: string, outcome: "success" | "error") {
  return appendAdminOperationAudit({
    operationId,
    at: new Date().toISOString(),
    actorUserId,
    operationType: "admin_operation",
    outcome,
    targetUserId: actorUserId,
    details: { operation: "quest_self_test", correlationId, stage, action },
  });
}

export async function POST(request: Request): Promise<Response> {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return questPrivateJson({ status: "error", error: "Unauthorized" }, 401);
  }

  const ownerAuthorization = authorizeQuestSelfTestOwner(access.userId, env.CLERK_IMU_OWNER_USER_ID);
  if (!ownerAuthorization.ok) {
    return ownerAuthorization.reason === "owner_not_configured"
      ? questPrivateJson({ status: "error", error: "Self-test unavailable" }, 503)
      : questPrivateJson({ status: "error", error: "Forbidden" }, 403);
  }

  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(
    request,
    ownerAuthorization.userId,
    RATE_LIMIT,
  );
  if (rateLimitResponse) return privateResponse(rateLimitResponse);

  const parsed = await parseJsonBodyWithValidation(request, questSelfTestActionSchema);
  if (!parsed.ok) return privateResponse(parsed.response);

  const correlationId = randomUUID();
  try {
    await auditEntry(access.userId, randomUUID(), correlationId, "before", parsed.data.action, "success");
    const summary = await applyQuestSelfTestAction(
      getQuestSupabaseClient(),
      ownerAuthorization.userId,
      parsed.data,
    );
    await auditEntry(access.userId, randomUUID(), correlationId, "after", parsed.data.action, "success");
    return questPrivateJson({ status: "ok", quest: summary });
  } catch (error) {
    try {
      await auditEntry(access.userId, randomUUID(), correlationId, "after", parsed.data.action, "error");
    } catch (auditError) {
      return privateResponse(handleApiError(auditError, `${ROUTE_LABEL}:audit`));
    }
    return privateResponse(handleApiError(error, `${ROUTE_LABEL}:${correlationId}`));
  }
}
