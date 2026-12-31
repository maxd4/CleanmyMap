import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { actionTemplateFailure, actionTemplateJson, readActionTemplateRequestBody } from "../../action-template-http";
import {
  createActionTemplateFromAction,
  createBlankActionTemplate,
  listActionTemplates,
} from "@/lib/organizations/action-templates";

export const runtime = "nodejs";
// Justification: each request evaluates the current authenticated session and organization scope.
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ organizationId: string }> };
const organizationIdSchema = z.uuid();
const createSchema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("blank"), name: z.string().trim().min(1).max(120), configuration: z.unknown().optional() }),
  z.strictObject({ source: z.literal("action"), name: z.string().trim().min(1).max(120), actionId: z.uuid() }),
]);

export async function GET(request: Request, context: Context) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return actionTemplateJson({ error: "Connexion requise." }, 401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 30, window: 60 });
// Justification: keep this private response out of shared cache.
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const params = organizationIdSchema.safeParse((await context.params).organizationId);
  if (!params.success) return actionTemplateJson({ error: "Organisation invalide." }, 400);
  try { return actionTemplateJson({ templates: await listActionTemplates(access.userId, params.data) }); }
  catch (error) { return actionTemplateFailure(error); }
}

export async function POST(request: Request, context: Context) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return actionTemplateJson({ error: "Connexion requise." }, 401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 10, window: 60 });
// Justification: keep this private response out of shared cache.
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const body = await readActionTemplateRequestBody(request);
  const parsed = createSchema.safeParse(body.ok ? body.body : null);
  if (!parsed.success) return actionTemplateJson({ error: "Paramètres invalides." }, 400);
  const params = organizationIdSchema.safeParse((await context.params).organizationId);
  if (!params.success) return actionTemplateJson({ error: "Organisation invalide." }, 400);
  try {
    const template = parsed.data.source === "blank"
      ? await createBlankActionTemplate(access.userId, params.data, parsed.data.name, parsed.data.configuration ?? {})
      : await createActionTemplateFromAction(access.userId, params.data, parsed.data.name, parsed.data.actionId);
    return actionTemplateJson({ template }, 201);
  } catch (error) { return actionTemplateFailure(error); }
}
