import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { resolveAiCollectionProjection } from "./ai-collection-projection";
import { COLLECTION_SCIENCE_VERSION } from "./ai-cleanwalk-goal-solver-v2";
import type { PersonalAiFootprintEstimate } from "./personal-ai-estimator";

export async function getOwnedPersonalAiActionProjection(actor: string, id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data, error } = await getSupabaseAdminClient().from("personal_ai_declarations")
    .select("id, snapshot, methodology_version, factor_version, status")
    .eq("id", id).eq("owner_clerk_id", actor).eq("status", "ACTIVE").maybeSingle();
  if (error) throw new Error("Bilan indisponible.");
  if (!data) return null;
  const snapshot = data.snapshot as PersonalAiFootprintEstimate;
  const position = resolveAiCollectionProjection(snapshot.physicalTotals.operationalKgCo2e);
  const projection = {
    version: "personal-ai-cleanwalk-link-v1",
    declarationId: id,
    method: data.methodology_version as string,
    factorVersion: data.factor_version as string,
    collectionMethod: COLLECTION_SCIENCE_VERSION,
    qualification: "HYPOTHETICAL_LOCAL_AVAILABILITY_UNVERIFIED",
    status: position?.status ?? "UNKNOWN",
    goals: {
      buttsCount: position?.buttsCount ?? null,
      wasteKg: position?.wasteKg ?? null,
      personHours: position?.requiredPersonHours ?? null,
    },
  };
  // The revision is only sent to the atomic write RPC. It never belongs to the public projection.
  return { projection, revision: { snapshot: data.snapshot, method: data.methodology_version, factor: data.factor_version } };
}
