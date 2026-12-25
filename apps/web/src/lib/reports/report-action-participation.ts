import type { SupabaseClient } from "@supabase/supabase-js";

const ACTION_ID_BATCH_SIZE = 100;
const PARTICIPATION_PAGE_SIZE = 1000;
const MAX_PARTICIPATION_ROWS = 10_000;

export async function loadConfirmedReportActionIds(
  supabase: SupabaseClient,
  params: { userId: string; eligibleActionIds: readonly string[] },
): Promise<Set<string>> {
  const userId = params.userId.trim();
  if (!userId) throw new Error("An authenticated report reader is required.");
  const eligibleActionIds = [...new Set(params.eligibleActionIds.filter(Boolean))];
  const result = new Set<string>();

  for (let batchStart = 0; batchStart < eligibleActionIds.length; batchStart += ACTION_ID_BATCH_SIZE) {
    const actionIds = eligibleActionIds.slice(batchStart, batchStart + ACTION_ID_BATCH_SIZE);
    for (let offset = 0; ; offset += PARTICIPATION_PAGE_SIZE) {
      const page = await supabase
        .from("action_participants")
        .select("action_id")
        .eq("user_id", userId)
        .eq("participation_status", "confirmed")
        .in("action_id", actionIds)
        .order("action_id", { ascending: true })
        .range(offset, offset + PARTICIPATION_PAGE_SIZE - 1);
      if (page.error) throw new Error("Confirmed report participation is unavailable.");
      const rows = (page.data ?? []) as Array<{ action_id?: unknown }>;
      if (offset + rows.length > MAX_PARTICIPATION_ROWS) {
        throw new Error("Confirmed report participation exceeds its bounded read.");
      }
      for (const row of rows) {
        if (typeof row.action_id === "string" && actionIds.includes(row.action_id)) {
          result.add(row.action_id);
        }
      }
      if (rows.length < PARTICIPATION_PAGE_SIZE) break;
      if (offset + rows.length >= MAX_PARTICIPATION_ROWS) {
        throw new Error("Confirmed report participation may be incomplete.");
      }
    }
  }

  return result;
}
