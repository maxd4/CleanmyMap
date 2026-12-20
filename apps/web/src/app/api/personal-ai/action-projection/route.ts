import { requireAuthenticatedAccess } from "@/lib/authz";
import { getOwnedPersonalAiActionProjection } from "@/lib/environmental-impact-estimator/personal-ai-action-projection.server";
import { personalAiJson } from "../declarations/route.shared";

export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  try {
    const projection = await getOwnedPersonalAiActionProjection(access.userId, new URL(request.url).searchParams.get("id") ?? "");
    return projection ? personalAiJson({ projection: projection.projection }) : personalAiJson({ error: "Bilan introuvable" }, 404);
  } catch { return personalAiJson({ error: "Lecture indisponible" }, 503); }
}
