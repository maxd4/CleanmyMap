import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { handleApiError, parseJsonBodyWithValidation } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import {
  enrollQuestCollabMember,
  getQuestCollabStatus,
  leaveQuestCollabMember,
} from "@/lib/gamification/quest/quest-collab";
import { getQuestSupabaseClient, questPrivateJson } from "../quest-route-helpers";

const emptyQuerySchema = z.object({}).strict();
const enrollSchema = z.object({ action: z.literal("enroll") }).strict();
const COLLAB_RATE_LIMIT = { limit: 12, window: 60 } as const;

function parseEmptyQuery(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams.entries());
  return emptyQuerySchema.safeParse(query);
}

export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();

  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(
    request,
    access.userId,
    COLLAB_RATE_LIMIT,
  );
  if (rateLimitResponse) return rateLimitResponse;
  if (!parseEmptyQuery(request).success) {
    return NextResponse.json({ error: "Query parameters are not accepted." }, { status: 400 });
  }

  try {
    const status = await getQuestCollabStatus(getQuestSupabaseClient(), access.userId);
    return questPrivateJson(status);
  } catch (error) {
    return handleApiError(error, "GET /api/gamification/quest/collab");
  }
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();

  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(
    request,
    access.userId,
    COLLAB_RATE_LIMIT,
  );
  if (rateLimitResponse) return rateLimitResponse;

  const parsed = await parseJsonBodyWithValidation(request, enrollSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const status = await enrollQuestCollabMember(getQuestSupabaseClient(), access.userId);
    return questPrivateJson(status);
  } catch (error) {
    return handleApiError(error, "POST /api/gamification/quest/collab");
  }
}

export async function DELETE(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();

  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(
    request,
    access.userId,
    COLLAB_RATE_LIMIT,
  );
  if (rateLimitResponse) return rateLimitResponse;
  if (!parseEmptyQuery(request).success || request.body !== null) {
    return NextResponse.json({ error: "Only an empty leave request is accepted." }, { status: 400 });
  }

  try {
    const result = await leaveQuestCollabMember(getQuestSupabaseClient(), access.userId);
    return questPrivateJson({ isActive: false, isPaired: false, alreadyLeft: result.alreadyLeft });
  } catch (error) {
    return handleApiError(error, "DELETE /api/gamification/quest/collab");
  }
}
