import { NextResponse } from "next/server";
import { ActionTemplateServiceError } from "@/lib/organizations/action-templates";

export function actionTemplateJson(body: unknown, status = 200) {
  // Justification: template responses are scoped to the authenticated session and must never be cached.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function actionTemplateFailure(error: unknown, includeConflict = true) {
  const status = error instanceof ActionTemplateServiceError ? error.status : 503;
  const message = status === 403 ? "Accès refusé." : status === 404 ? "Modèle introuvable."
    : includeConflict && status === 409 ? "Modèle invalide ou état modifié." : "Service temporairement indisponible.";
  return actionTemplateJson({ error: message }, status);
}

export async function readActionTemplateRequestBody(request: Request) {
  try {
    return { ok: true as const, body: await request.json() as unknown };
  } catch {
    return { ok: false as const };
  }
}
