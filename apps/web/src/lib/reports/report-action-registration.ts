import type { SupabaseClient } from "@supabase/supabase-js";

const ACTION_ID_BATCH_SIZE = 100;
const PAGE_SIZE = 1000;
const MAX_ROWS = 10_000;

/** Returns only the authenticated reader's currently confirmed registrations. */
export async function loadConfirmedReportRegistrationActionIds(
  supabase: SupabaseClient,
  params: { userId: string; eligibleActionIds: readonly string[] },
): Promise<Set<string>> {
  const userId = params.userId.trim();
  if (!userId) throw new Error("An authenticated report reader is required.");
  const eligibleActionIds = [...new Set(params.eligibleActionIds.filter(Boolean))];
  const result = new Set<string>();

  for (let start = 0; start < eligibleActionIds.length; start += ACTION_ID_BATCH_SIZE) {
    const actionIds = eligibleActionIds.slice(start, start + ACTION_ID_BATCH_SIZE);
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await supabase
        .from("action_registrations")
        .select("action_id")
        .eq("user_id", userId)
        .eq("registration_status", "confirmed")
        .in("action_id", actionIds)
        .order("action_id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (page.error) throw new Error("Confirmed report registrations are unavailable.");
      const rows = (page.data ?? []) as Array<{ action_id?: unknown }>;
      if (offset + rows.length > MAX_ROWS) {
        throw new Error("Confirmed report registrations exceed their bounded read.");
      }
      for (const row of rows) {
        if (typeof row.action_id === "string" && actionIds.includes(row.action_id)) {
          result.add(row.action_id);
        }
      }
      if (rows.length < PAGE_SIZE) break;
      if (offset + rows.length >= MAX_ROWS) {
        throw new Error("Confirmed report registrations may be incomplete.");
      }
    }
  }

  return result;
}
