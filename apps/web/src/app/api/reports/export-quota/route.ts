import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { getReportExportQuotaSnapshot } from "@/lib/reports/report-export-quota";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    // Justification no-store: quota data is private to the authenticated user.
    const response = unauthorizedJsonResponse({ hint: access.error });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const identity = await getCurrentUserIdentity({ userId: access.userId, readOnly: true });
  if (!identity || identity.userId !== access.userId) {
    return Response.json({ error: "Rôle serveur temporairement indisponible." }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  try {
    const quota = await getReportExportQuotaSnapshot(access.userId, identity.role);
    return Response.json(quota, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Report export quota snapshot failed", {
      userId: access.userId,
      error: error instanceof Error ? error.message : "unknown_error",
    });
    return Response.json({ error: "Quota des exports temporairement indisponible." }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
