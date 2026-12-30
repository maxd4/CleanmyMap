import {
  getCurrentUserActiveRole,
  requireAuthenticatedAccess,
} from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { resolveTerritorialScopeAccess } from "@/lib/authz/territorial-scope";
import { parseElusDossierRequest } from "./route-scope";
import { executeDossierExport } from "./route-execution";

export const runtime = "nodejs";

function deniedTerritorialResponse(status: 403 | 503): Response {
  return new Response(JSON.stringify({ error: "Territorial access denied." }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // Justification no-store: a denied territorial dossier response is private to this access check.
      "Cache-Control": "private, no-store",
    },
  });
}

function applyTerritorialCache(response: Response, isTerritoriallyScoped: boolean) {
  if (isTerritoriallyScoped) {
    // Justification no-store: scoped dossier exports must not be shared or reused across territorial access contexts.
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

async function executeOrRateLimitDossier(
  request: Request,
  userId: string,
  params: ReturnType<typeof parseElusDossierRequest>,
) {
  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(request, userId, { limit: 5, window: 60 });
  if (rateLimitResponse) return rateLimitResponse;
  return executeDossierExport(params);
}

export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const params = parseElusDossierRequest(new URL(request.url));
  const territorialAccess = await resolveTerritorialScopeAccess({
    clerkUserId: access.userId, activeRole: await getCurrentUserActiveRole(), requestedScope: params.scope,
  });
  if (!territorialAccess.ok) return deniedTerritorialResponse(territorialAccess.status);
  params.scope = territorialAccess.scope;
  return applyTerritorialCache(
    await executeOrRateLimitDossier(request, access.userId, params),
    territorialAccess.privateResponse,
  );
}
