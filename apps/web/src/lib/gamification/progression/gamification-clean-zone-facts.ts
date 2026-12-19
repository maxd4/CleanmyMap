import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCompleteGamificationRows } from "./gamification-evidence-pagination";
import { collectEligibleCleanZoneSources, type CleanZoneCanonicalRow } from "./clean-zones";
import { sourceFact } from "./gamification-fact-builders";
import { occurredOnFrom } from "./gamification-fact-timestamps";
import type { GamificationSourceFact } from "./gamification-reconstruction";

export async function loadCleanZoneFacts(
  supabase: SupabaseClient,
  userId: string,
): Promise<GamificationSourceFact[]> {
  const cleanPlaces = await loadCleanZoneRowsForUser(supabase, userId);
  const cleanPlacesById = new Map(cleanPlaces.map((row) => [row.id, row]));
  return collectEligibleCleanZoneSources({ cleanPlaces, progressionEvents: [] }).map((source) =>
    sourceFact({
      mechanicId: "clean_zones",
      eventType: "clean_zone_task",
      sourceTable: source.progressionSourceTable,
      sourceId: source.progressionSourceId,
      occurredOn: occurredOnFrom(
        cleanPlacesById.get(source.sourceId)?.validated_at ??
          cleanPlacesById.get(source.sourceId)?.cleaned_at,
      ),
      xpAwarded: 1,
      metadata: { canonicalPlaceKey: source.canonicalPlaceKey, provenance: source.provenance },
    }),
  );
}

async function loadCleanZoneRowsForUser(supabase: SupabaseClient, userId: string): Promise<CleanZoneCanonicalRow[]> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return loadCompleteGamificationRows<CleanZoneCanonicalRow>("clean places", (from, to) => supabase
    .from("trash_spotter_spots")
    .select("id, status, latitude, longitude, notes, validated_at, cleaned_at", { count: "exact" })
    .eq("user_id", userId)
    .eq("spot_type", "clean_place")
    .in("status", ["validated", "cleaned"])
    .not("latitude", "is", null)
    .not("longitude", "is", null)
    .not("notes", "is", null)
    .or(`validated_at.lte.${cutoff},cleaned_at.lte.${cutoff}`)
    .order("id", { ascending: true })
    .range(from, to));
}
