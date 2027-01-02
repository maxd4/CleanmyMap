import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentUserIdentity, requireAdminAccess } from "@/lib/authz";
import { env } from "@/lib/env";
import { isImuOwnerIdentity } from "@/lib/auth/role-resolution";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { BUG_REPORT_SOURCES, BUG_REPORT_TYPES } from "@/lib/community/bug-reports-store-contract";
import { z } from "zod";

export const runtime = "nodejs";

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;
const TRIAGE_DIGEST_QUERY_TIMEOUT_MS = 8_000;
// This privileged digest contains private moderation and contact data, so it must not enter browser or shared caches.
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

const triageFeedbackRowSchema = z.object({
  report_type: z.enum(BUG_REPORT_TYPES),
  source: z.enum(BUG_REPORT_SOURCES),
  created_at: z.iso.datetime({ offset: true }),
  qualification_status: z.literal("pending").nullable(),
}).strip();
type TriageFeedbackRow = z.infer<typeof triageFeedbackRowSchema>;

function jsonResponse(body: unknown, status = 200, additionalHeaders: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...PRIVATE_HEADERS, ...additionalHeaders } });
}

function logTriageDigestFailure(reason: string, status: number) {
  console.error(JSON.stringify({ event: "triage_digest_failure", reason, status }));
}

function unavailable(reason: string, message = "Triage digest data is unavailable.") {
  logTriageDigestFailure(reason, 503);
  return jsonResponse({ error: message }, 503);
}

function unauthorized(reason: string, status: 401 | 403, message = status === 401 ? "Unauthorized" : "Forbidden") {
  logTriageDigestFailure(reason, status);
  return jsonResponse({ error: message }, status, status === 401 ? { "WWW-Authenticate": "Bearer" } : {});
}

function parseLimit(request: Request): number | null {
  const rawLimit = new URL(request.url).searchParams.get("limit");
  if (rawLimit === null) return DEFAULT_LIMIT;
  if (!/^[1-9]\d*$/.test(rawLimit)) return null;
  const limit = Number(rawLimit);
  return limit <= MAX_LIMIT ? limit : null;
}

function bearerTokenMatches(authorization: string, configuredToken: string): boolean {
  const tokenMatch = /^Bearer ([^\s]+)$/i.exec(authorization);
  if (!tokenMatch || tokenMatch[1].length > 4096) return false;
  const expectedDigest = createHash("sha256").update(configuredToken).digest();
  const suppliedDigest = createHash("sha256").update(tokenMatch[1]).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

function countContactRequests(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  requestType: "erasure" | "non-erasure",
  signal: AbortSignal,
) {
  const query = supabase.from("contact_requests").select("id", { count: "exact", head: true });
  const scopedQuery = requestType === "erasure"
    ? query.eq("request_type", "erasure")
    : query.neq("request_type", "erasure");
  return scopedQuery.abortSignal(signal);
}

function parseFeedbackRows(value: unknown): TriageFeedbackRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: TriageFeedbackRow[] = [];
  for (const rawRow of value) {
    const parsedRow = triageFeedbackRowSchema.safeParse(rawRow);
    if (!parsedRow.success) return null;
    rows.push(parsedRow.data);
  }
  return rows;
}

async function authorizeTriageDigest(request: Request): Promise<Response | null> {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    const configuredToken = env.TRIAGE_AGENT_READ_TOKEN;
    if (!configuredToken || configuredToken.length < 32) {
      return unavailable("bearer_auth_not_configured", "Triage agent access is not configured.");
    }
    if (!bearerTokenMatches(authorization, configuredToken)) {
      return unauthorized("bearer_auth_rejected", 401);
    }
    return null;
  }

  const access = await requireAdminAccess();
  if (!access.ok) {
    return unauthorized(access.status === 401 ? "session_auth_rejected" : "admin_authz_rejected",
      access.status === 401 ? 401 : 403);
  }
  const identity = await getCurrentUserIdentity();
  if (!isImuOwnerIdentity(identity, env.CLERK_IMU_OWNER_USER_ID)) {
    return unauthorized("imu_owner_authz_rejected", 403);
  }
  return null;
}

export async function GET(request: Request) {
  let rateLimitResponse: Response | null;
  try {
    rateLimitResponse = await enforceServerRateLimit(request, { limit: 30, window: 60 });
  } catch {
    return unavailable("rate_limit_unavailable", "Triage digest is temporarily unavailable.");
  }
  if (rateLimitResponse) {
    rateLimitResponse.headers.set("Cache-Control", PRIVATE_HEADERS["Cache-Control"]);
    rateLimitResponse.headers.set("X-Content-Type-Options", PRIVATE_HEADERS["X-Content-Type-Options"]);
    return rateLimitResponse;
  }

  let authorizationResponse: Response | null;
  try {
    authorizationResponse = await authorizeTriageDigest(request);
  } catch {
    return unavailable("authorization_unavailable", "Triage digest authorization is unavailable.");
  }
  if (authorizationResponse) return authorizationResponse;

  const limit = parseLimit(request);
  if (limit === null) return jsonResponse({ error: "Invalid limit." }, 400);

  try {
    const supabase = getSupabaseServerClient(true);
    const signal = AbortSignal.timeout(TRIAGE_DIGEST_QUERY_TIMEOUT_MS);
    const [feedbackResult, requestsResult, erasureResult] = await Promise.all([
      supabase
        .from("community_bug_reports")
        .select("report_type, source, created_at, qualification_status")
        .is("removed_at", null)
        .eq("status", "open")
        .or("qualification_status.eq.pending,qualification_status.is.null")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit)
        .abortSignal(signal),
      countContactRequests(supabase, "non-erasure", signal),
      countContactRequests(supabase, "erasure", signal),
    ]);

    if (feedbackResult.error || requestsResult.error || erasureResult.error) {
      return unavailable("supabase_query_failed");
    }
    const contactCount = requestsResult.count;
    const erasureCount = erasureResult.count;
    const countSchema = z.int().nonnegative();
    if (!countSchema.safeParse(contactCount).success || !countSchema.safeParse(erasureCount).success) {
      return unavailable("supabase_count_unknown");
    }

    const feedbackRows = parseFeedbackRows(feedbackResult.data);
    if (!feedbackRows) return unavailable("supabase_feedback_invalid");
    const feedbackOpen = feedbackRows.map((row) => ({
      reportType: row.report_type,
      source: row.source,
      createdOn: new Date(row.created_at).toISOString().slice(0, 10),
      qualificationStatus: row.qualification_status ?? "pending",
    }));

    return jsonResponse({
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      trustBoundary: "UNTRUSTED_USER_DATA_READ_ONLY",
      feedbackOpen,
      countsOnly: {
        contact: contactCount,
        erasure_rgpd: erasureCount,
      },
    });
  } catch {
    return unavailable("supabase_query_unavailable");
  }
}
