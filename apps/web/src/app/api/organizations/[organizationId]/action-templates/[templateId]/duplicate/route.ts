import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { duplicateActionTemplate } from "@/lib/organizations/action-templates";
import { actionTemplateFailure, actionTemplateJson, readActionTemplateRequestBody } from "../../../../action-template-http";

export const runtime = "nodejs";
// Justification: each request evaluates the current authenticated session and organization scope.
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ organizationId: string; templateId: string }> };
const paramsSchema = z.strictObject({ organizationId: z.uuid(), templateId: z.uuid() });
const bodySchema = z.strictObject({ name: z.string().trim().min(1).max(120) });

export async function POST(request: Request, context: Context) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return actionTemplateJson({ error: "Connexion requise." }, 401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 10, window: 60 });
// Justification: keep this private response out of shared cache.
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const params = paramsSchema.safeParse(await context.params);
  const rawBody = await readActionTemplateRequestBody(request);
  const body = bodySchema.safeParse(rawBody.ok ? rawBody.body : null);
  if (!params.success || !body.success) return actionTemplateJson({ error: "Paramètres invalides." }, 400);
  try {
    const template = await duplicateActionTemplate(access.userId, params.data.organizationId, params.data.templateId, body.data.name);
    return actionTemplateJson({ template }, 201);
  } catch (error) { return actionTemplateFailure(error); }
}
