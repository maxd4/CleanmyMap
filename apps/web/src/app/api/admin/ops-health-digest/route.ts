import { NextResponse } from "next/server";
import { getCurrentUserIdentity, requireAdminAccess } from "@/lib/authz";
import { env } from "@/lib/env";
import { isImuOwnerIdentity } from "@/lib/auth/role-resolution";
import { buildOpsHealthDigest } from "@/lib/admin/ops-health-digest";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";

export const runtime = "nodejs";

// Justification Vercel: this privileged owner-only digest contains operational and integrity aggregates that must not enter shared caches.
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

export async function GET(request: Request) {
  let rateLimitResponse: Response | null;
  try {
    rateLimitResponse = await enforceServerRateLimit(request, { limit: 30, window: 60 });
  } catch {
    return jsonResponse({ error: "Operations health is temporarily unavailable." }, 503);
  }
  if (rateLimitResponse) {
    rateLimitResponse.headers.set("Cache-Control", PRIVATE_HEADERS["Cache-Control"]);
    rateLimitResponse.headers.set("X-Content-Type-Options", PRIVATE_HEADERS["X-Content-Type-Options"]);
    return rateLimitResponse;
  }

  try {
    const access = await requireAdminAccess();
    if (!access.ok) return jsonResponse({ error: access.status === 401 ? "Unauthorized" : "Forbidden" }, access.status);
    const identity = await getCurrentUserIdentity();
    if (!isImuOwnerIdentity(identity, env.CLERK_IMU_OWNER_USER_ID)) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }
  } catch {
    return jsonResponse({ error: "Operations health authorization is unavailable." }, 503);
  }

  try {
    return jsonResponse(await buildOpsHealthDigest());
  } catch {
    return jsonResponse({ error: "Operations health is temporarily unavailable." }, 503);
  }
}
