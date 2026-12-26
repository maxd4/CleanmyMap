import { NextResponse } from "next/server";
import { projectAttendanceAccountDemographics } from "@/lib/actions/participation/attendance-demographic-projection";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export function privateJson(body: unknown, status = 200) {
  // Justification no-store: attendance entries and account links are private, mutable action data.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function privateRegistryJson(supabase: Awaited<ReturnType<typeof getSupabaseServerClient>>, actionId: string, body: unknown) {
  return privateJson(await projectAttendanceAccountDemographics(supabase, actionId, body));
}
