import { NextResponse } from "next/server";
import type { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { handleApiError, parseJsonBodyWithValidation } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import type { QuestSupabaseClient } from "@/lib/gamification/quest/quest-store";
import { getSupabaseServerClient } from "@/lib/supabase/server";

type QuestServerSupabase = QuestSupabaseClient;

export function getQuestSupabaseClient(): QuestServerSupabase {
  const supabase = getSupabaseServerClient(true);
  return {
    from: (table) => ({
      select: (columns) => {
        const query = supabase.from(table).select(columns);
        return {
          eq: (column, value) => {
            const filtered = query.eq(column, value);
            return {
              then: (onfulfilled, onrejected) => filtered.then(onfulfilled, onrejected),
              order: (orderColumn, options) => {
                const ordered = filtered.order(orderColumn, options);
                return { then: (onfulfilled, onrejected) => ordered.then(onfulfilled, onrejected) };
              },
              maybeSingle: () => {
                const single = filtered.maybeSingle();
                return { then: (onfulfilled, onrejected) => single.then(onfulfilled, onrejected) };
              },
              eq: (secondColumn, secondValue) => {
                const singleFiltered = filtered.eq(secondColumn, secondValue);
                return {
                  maybeSingle: () => {
                    const single = singleFiltered.maybeSingle();
                    return { then: (onfulfilled, onrejected) => single.then(onfulfilled, onrejected) };
                  },
                };
              },
            };
          },
        };
      },
    }),
    rpc: (fn, args) => {
      const result = supabase.rpc(fn, args);
      return { then: (onfulfilled, onrejected) => result.then(onfulfilled, onrejected) };
    },
  };
}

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
    return await execute(getQuestSupabaseClient, access.userId);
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
    return await execute(getQuestSupabaseClient, userId, parsed.data);
  } catch (error) {
    return handleApiError(error, options.routeLabel);
  }
}
