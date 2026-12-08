import type { SupabaseClient } from "@supabase/supabase-js";
import { loadUserProgressionStats } from "../progression-data";
import { type ProgressionStatusPhase } from "../progression/progression-types";
import { reconcileMohsImpactProgression } from "./mohs-impact-reconciliation";
import { persistProgressionProfileRefresh, ProgressionProfileConflictError } from "../progression/progression-profile-refresh";

async function refreshProgressionProfileOnce(
  supabase: SupabaseClient,
  userId: string,
  options: { reconcileLegacyImpact?: boolean; reconciliationId?: string } = {},
): Promise<void> {
  // Reconcile impact badge threshold facts before projecting the profile. The
  // reconciler only writes progression_events; the legacy point ledger remains
  // intentionally untouched by CURRENT gamification.
  if (options.reconcileLegacyImpact === true) {
    // Do not refresh the profile from a partially refreshed impact ledger. The
    // caller may keep the source mutation and retry this idempotent step, but
    // a successful profile write must always observe the converged Mohs set.
    await reconcileMohsImpactProgression(supabase, userId);
  }
  const [eventsResult, stats] = await Promise.all([
    supabase
      .from("progression_events")
      .select("status_phase, xp_awarded")
      .eq("user_id", userId)
      .limit(12000),
    loadUserProgressionStats(supabase, userId),
  ]);

  if (eventsResult.error) {
    throw new Error(eventsResult.error.message);
  }

  const rows =
    (eventsResult.data as Array<{ status_phase: ProgressionStatusPhase; xp_awarded: number }>) ??
    [];

  await persistProgressionProfileRefresh(supabase, userId, rows, stats, {
    reconciliationId: options.reconciliationId,
  });
}

export async function refreshProgressionProfile(
  supabase: SupabaseClient,
  userId: string,
  options: { reconcileLegacyImpact?: boolean; reconciliationId?: string } = {},
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await refreshProgressionProfileOnce(supabase, userId, options);
      return;
    } catch (error) {
      if (!(error instanceof ProgressionProfileConflictError) || attempt === 2) throw error;
    }
  }
}
