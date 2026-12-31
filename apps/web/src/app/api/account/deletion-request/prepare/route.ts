import { NextResponse } from "next/server";
import { z } from "zod";
import { prepareAccountErasureConfirmation } from "@/lib/account-erasure/confirmation";
import { resolveAccountErasureActor } from "@/lib/account-erasure/request-access";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { parseJsonBodyWithSchema } from "@/lib/security/validation";

export const runtime = "nodejs";

const requestSchema = z.object({ operation: z.literal("account_erasure_request") }).strict();

export async function POST(request: Request) {
  const access = await resolveAccountErasureActor(request);
  if (!access.ok) return access.response;
  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(request, access.actor.userId, { limit: 6, window: 3600 });
  if (rateLimitResponse) return rateLimitResponse;

  const parsed = await parseJsonBodyWithSchema(request, requestSchema);
  if (!parsed.ok) return validationErrorResponse({ operation: ["Opération de confirmation invalide."] });

  try {
    const challenge = await prepareAccountErasureConfirmation({
      userClerkId: access.actor.userId,
      sessionId: access.actor.sessionId,
    });
// Justification: keep this private response out of shared cache.
    return NextResponse.json({ ...challenge, operation: parsed.data.operation }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error, "POST /api/account/deletion-request/prepare");
  }
}
