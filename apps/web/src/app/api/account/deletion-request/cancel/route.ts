import { NextResponse } from "next/server";
import { z } from "zod";
import { cancelAccountErasureConfirmation } from "@/lib/account-erasure/confirmation";
import { resolveAccountErasureActor } from "@/lib/account-erasure/request-access";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { parseJsonBodyWithSchema } from "@/lib/security/validation";

export const runtime = "nodejs";

const requestSchema = z.object({ token: z.string().min(40).max(64).regex(/^[A-Za-z0-9_-]+$/u) }).strict();

export async function POST(request: Request) {
  const access = await resolveAccountErasureActor(request);
  if (!access.ok) return access.response;
  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(request, access.actor.userId, { limit: 6, window: 3600 });
  if (rateLimitResponse) return rateLimitResponse;

  const parsed = await parseJsonBodyWithSchema(request, requestSchema);
  if (!parsed.ok) return validationErrorResponse({ token: ["Confirmation invalide ou expirée."] });

  try {
    const result = await cancelAccountErasureConfirmation({
      userClerkId: access.actor.userId,
      sessionId: access.actor.sessionId,
      token: parsed.data.token,
    });
// Justification: keep this private response out of shared cache.
    return NextResponse.json({ ...result, deletionProcessed: false }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error, "POST /api/account/deletion-request/cancel");
  }
}
