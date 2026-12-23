import "server-only";

import { getSupabaseServerClient } from "@/lib/supabase/server";
import { loadReferralLineageView } from "./referral-lineage-query";
import type { ReferralLineageView } from "./referral-lineage-model";

export async function loadCachedReferralLineageView(
  focusProfileId: string,
): Promise<ReferralLineageView | null> {
  const supabase = getSupabaseServerClient(true);
  return loadReferralLineageView(supabase, focusProfileId);
}
