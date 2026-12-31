import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { readActionTemplatePrefill } from "@/lib/organizations/action-templates";
import { actionTemplateFailure, actionTemplateJson } from "../../../../action-template-http";

export const runtime = "nodejs";
// Justification: each request evaluates the current authenticated session and organization scope.
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ organizationId: string; templateId: string }> };
const paramsSchema = z.strictObject({ organizationId: z.uuid(), templateId: z.uuid() });

export async function GET(request: Request, context: Context) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return actionTemplateJson({ error: "Connexion requise." }, 401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 30, window: 60 });
// Justification: keep this private response out of shared cache.
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return actionTemplateJson({ error: "Paramètres invalides." }, 400);
  try {
    return actionTemplateJson({ prefill: await readActionTemplatePrefill(access.userId, params.data.organizationId, params.data.templateId) });
  } catch (error) { return actionTemplateFailure(error, false); }
}
