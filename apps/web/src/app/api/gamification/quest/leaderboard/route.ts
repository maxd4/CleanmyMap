import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { handleApiError } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getQuestAggregatedLeaderboard } from "@/lib/gamification/quest/quest-collab";
import { getQuestSupabaseClient, questPrivateJson } from "../quest-route-helpers";

const leaderboardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();

export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();

  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(
    request,
    access.userId,
    { limit: 30, window: 60 },
  );
  if (rateLimitResponse) return rateLimitResponse;

  const url = new URL(request.url);
  const queryEntries = [...url.searchParams.entries()];
  if (new Set(queryEntries.map(([key]) => key)).size !== queryEntries.length) {
    return NextResponse.json({ error: "Duplicate query parameters are not accepted." }, { status: 400 });
  }
  const parsed = leaderboardQuerySchema.safeParse(Object.fromEntries(queryEntries));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid leaderboard page." }, { status: 400 });
  }

  try {
    const items = await getQuestAggregatedLeaderboard(getQuestSupabaseClient(), parsed.data);
    return questPrivateJson({ items });
  } catch (error) {
    return handleApiError(error, "GET /api/gamification/quest/leaderboard");
  }
}
