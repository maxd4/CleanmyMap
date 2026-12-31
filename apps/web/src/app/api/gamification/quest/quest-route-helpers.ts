import { NextResponse } from "next/server";
import type { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { handleApiError, parseJsonBodyWithValidation } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

type QuestServerSupabase = ReturnType<typeof getSupabaseServerClient>;

export function questPrivateJson(payload: unknown, status: number = 200): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function handleAuthenticatedQuestGet(
  routeLabel: string,
  execute: (getSupabase: () => QuestServerSupabase, userId: string) => Promise<NextResponse>,
): Promise<NextResponse> {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    return await execute(() => getSupabaseServerClient(true), access.userId);
  } catch (error) {
    return handleApiError(error, routeLabel);
  }
}

export async function handleAuthenticatedQuestPost<T>(
  request: Request,
  options: {
    routeLabel: string;
    schema: z.ZodType<T>;
    rateLimit: { limit: number; window: number };
  },
  execute: (getSupabase: () => QuestServerSupabase, userId: string, data: T) => Promise<Response>,
): Promise<Response> {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const { userId } = access;

  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(
    request,
    userId,
    options.rateLimit,
  );
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const parsed = await parseJsonBodyWithValidation(request, options.schema);
    if (!parsed.ok) return parsed.response;
    return await execute(() => getSupabaseServerClient(true), userId, parsed.data);
  } catch (error) {
    return handleApiError(error, options.routeLabel);
  }
}
