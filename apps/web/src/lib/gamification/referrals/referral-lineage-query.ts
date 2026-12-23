import type { SupabaseClient } from "@supabase/supabase-js";
import { buildReferralLineageView, type ReferralLineageProfileRow, type ReferralLineageView } from "./referral-lineage-model";

export async function loadReferralLineageView(
  supabase: SupabaseClient,
  focusProfileId: string,
): Promise<ReferralLineageView | null> {
  const rpcResult = await supabase.rpc("load_referral_lineage_profiles", {
    focus_profile_id: focusProfileId,
  });

  if (rpcResult.error) {
    throw new Error(rpcResult.error.message);
  }

  if (!Array.isArray(rpcResult.data) || rpcResult.data.length === 0) {
    return null;
  }

  return buildReferralLineageView(
    focusProfileId,
    rpcResult.data as ReferralLineageProfileRow[],
  );
}
