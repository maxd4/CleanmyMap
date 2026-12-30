import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { createServerRateLimitResponse, verifyRateLimit } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { loadNotificationPreferences } from "@/lib/notifications/notification-preferences-server";

export const runtime = "nodejs";
// Vercel justification: authenticated preferences are session-scoped and must not be statically cached.
export const dynamic = "force-dynamic";

const preferencesPatchSchema = z.object({
  informationalEnabled: z.boolean().optional(),
  actionRemindersEnabled: z.boolean().optional(),
  actionId: z.string().uuid().optional(),
  muted: z.boolean().optional(),
}).refine(
  (value) => Object.keys(value).length > 0
    && (value.actionId === undefined ? value.muted === undefined : value.muted !== undefined),
  "Une préférence de notification est requise.",
);

class ActionReferenceMissingError extends Error {
  constructor() {
    super("Action reference no longer exists.");
    this.name = "ActionReferenceMissingError";
  }
}

async function ensureActionReferenceExists(actionId: string): Promise<void> {
  const { data, error } = await getSupabaseServerClient(true)
    .from("actions")
    .select("id")
    .eq("id", actionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ActionReferenceMissingError();
}

async function preferenceRateLimitResponse(request: Request, options: { limit: number; window: number }) {
  const rateLimit = await verifyRateLimit(request, options);
  return createServerRateLimitResponse(rateLimit.allowed, rateLimit.retryAfter, rateLimit);
}

async function persistActionMutePreference(
  userId: string,
  actionId: string,
  muted: boolean,
): Promise<void> {
  const supabase = getSupabaseServerClient(true);
  const result = muted
    ? await supabase.from("notification_information_mutes").upsert(
        { user_id: userId, action_id: actionId },
        { onConflict: "user_id,action_id" },
      )
    : await supabase
        .from("notification_information_mutes")
        .delete()
        .eq("user_id", userId)
        .eq("action_id", actionId);
  if (result.error?.code === "23503") throw new ActionReferenceMissingError();
  if (result.error) throw result.error;
}

export async function GET(request: Request) {
  const rateLimitResponse = await preferenceRateLimitResponse(request, { limit: 30, window: 60 });
  if (rateLimitResponse) return rateLimitResponse;

  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const { userId } = access;

  try {
    // Cache justification: preference data is private to the authenticated user.
    return NextResponse.json(await loadNotificationPreferences(userId), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return handleApiError(error, "GET /api/notifications/preferences");
  }
}

export async function PATCH(request: Request) {
  const rateLimitResponse = await preferenceRateLimitResponse(request, { limit: 20, window: 60 });
  if (rateLimitResponse) return rateLimitResponse;

  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const { userId } = access;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = preferencesPatchSchema.safeParse(body);
  if (!parsed.success) return validationErrorResponse(parsed.error.flatten().fieldErrors);

  try {
    const supabase = getSupabaseServerClient(true);
    if (parsed.data.actionId) await ensureActionReferenceExists(parsed.data.actionId);
    const values = {
      user_id: userId,
      ...(parsed.data.informationalEnabled === undefined
        ? {}
        : { informational_enabled: parsed.data.informationalEnabled }),
      ...(parsed.data.actionRemindersEnabled === undefined
        ? {}
        : { action_reminders_enabled: parsed.data.actionRemindersEnabled }),
    };
    if (Object.keys(values).length > 1) {
      const { error } = await supabase.from("notification_preferences").upsert(values, { onConflict: "user_id" });
      if (error) throw error;
    }
    if (parsed.data.actionId && parsed.data.muted !== undefined) {
      await persistActionMutePreference(userId, parsed.data.actionId, parsed.data.muted);
    }
    // Cache justification: preference mutations must never be cached or shared.
    return NextResponse.json(await loadNotificationPreferences(userId), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof ActionReferenceMissingError) {
      return NextResponse.json(
        { error: "Action introuvable." },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return handleApiError(error, "PATCH /api/notifications/preferences");
  }
}
