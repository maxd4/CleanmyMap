import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { parseCollectionDistribution, CollectionDistributionError } from "./collection-distribution-snapshot";

export function checkCollectionDistributionError(error: { code?: string } | null) {
  if (error) throw new CollectionDistributionError(error.code === "42501" ? 403 : error.code === "PT409" ? 409 : error.code === "P0002" ? 404 : 400);
}

export async function readCollectionDistribution(actionId: string, actor: string, organizationId: string | null = null, summary = false) {
  const { data, error } = await getSupabaseServerClient(true).rpc("read_collection_distribution", {
    p_action: actionId, p_actor: actor, p_org: organizationId, p_summary: summary,
  });
  checkCollectionDistributionError(error);
  return parseCollectionDistribution(data, actionId);
}
