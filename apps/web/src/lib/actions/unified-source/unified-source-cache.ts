import { unstable_cache } from "next/cache";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { fetchUnifiedActionContracts } from "./fetch";
import type { UnifiedSourceHealth } from "./contracts";
import {
  buildUnifiedActionContractsCacheKey,
  type CachedUnifiedActionContractsParams,
} from "./cache-key";
import {
  UNIFIED_ACTION_CONTRACTS_CACHE_TAG,
} from "./cache-contract";

export type { CachedUnifiedActionContractsParams } from "./cache-key";

export type UnifiedActionContractsCacheOptions = {
  revalidateSeconds?: number;
};

const UNIFIED_ACTION_CONTRACTS_CACHE_REVALIDATE_SECONDS = 600;


class StrictPublicActionsUnavailableError extends Error {
  constructor(
    public readonly result: {
      items: Awaited<ReturnType<typeof fetchUnifiedActionContracts>>["items"];
      isTruncated: boolean;
      sourceHealth: UnifiedSourceHealth;
    },
  ) {
    super("Strict public completed actions corpus unavailable");
  }
}

export async function fetchCachedUnifiedActionContracts(
  params: CachedUnifiedActionContractsParams,
  options: UnifiedActionContractsCacheOptions = {},
): Promise<{
  items: Awaited<ReturnType<typeof fetchUnifiedActionContracts>>["items"];
  isTruncated: boolean;
  sourceHealth: UnifiedSourceHealth;
}> {
  const cached = unstable_cache(
    async () => {
      const supabase = getSupabaseServerClient(true);
      const result = await fetchUnifiedActionContracts(supabase, params);
      if (
        params.requirePublicCompletedActions &&
        result.sourceHealth.failedSources.includes("actions")
      ) {
        throw new StrictPublicActionsUnavailableError(result);
      }
      return result;
    },
    ["unified-action-contracts", buildUnifiedActionContractsCacheKey(params)],
    {
      revalidate:
        options.revalidateSeconds ?? UNIFIED_ACTION_CONTRACTS_CACHE_REVALIDATE_SECONDS,
      tags: [UNIFIED_ACTION_CONTRACTS_CACHE_TAG],
    },
  );

  try {
    return await cached();
  } catch (error) {
    if (error instanceof StrictPublicActionsUnavailableError) {
      return error.result;
    }
    throw error;
  }
}
