import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionMapItem, ActionMapViewportQuery } from "../types";

const INITIAL_POLLUTION_PAGE_SIZE = 500;
const CANONICAL_SPOT_SELECT =
  "id, created_at, label, spot_type, latitude, longitude, status, notes";

type CanonicalSpotRow = {
  id: string;
  created_at: string;
  label: string;
  spot_type: string | null;
  latitude: number | null;
  longitude: number | null;
  status: "new" | "validated" | "cleaned";
  notes: string | null;
};

export async function loadAllInitialPollutionPages<T>(
  fetchPage: (offset: number, pageSize: number) => Promise<T[]>,
  pageSize = INITIAL_POLLUTION_PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  let offset = 0;

  while (true) {
    const page = await fetchPage(offset, pageSize);
    rows.push(...page);
    if (page.length < pageSize) {
      return rows;
    }
    offset += pageSize;
  }
}

function buildMapItem(
  row: CanonicalSpotRow,
  recordType: "other" | "clean_place",
): ActionMapItem {
  return {
    id: row.id,
    action_date: row.created_at.slice(0, 10),
    location_label: row.label,
    latitude: row.latitude,
    longitude: row.longitude,
    waste_kg: 0,
    cigarette_butts: 0,
    status: "approved",
    record_type: recordType,
    source: "trash_spotter_spots",
    source_status: row.status,
    notes_plain: row.notes,
  };
}

async function loadCanonicalSpotRows(
  supabase: SupabaseClient,
  bounds: ActionMapViewportQuery,
): Promise<CanonicalSpotRow[]> {
  const longitudeRanges = bounds.west <= bounds.east
    ? [[bounds.west, bounds.east] as const]
    : [[bounds.west, 180] as const, [-180, bounds.east] as const];
  const pages = await Promise.all(longitudeRanges.map(([west, east]) =>
    loadAllInitialPollutionPages(async (offset, pageSize) => {
      const result = await supabase
        .from("trash_spotter_spots")
        .select(CANONICAL_SPOT_SELECT)
        .eq("status", "validated")
        .not("latitude", "is", null)
        .not("longitude", "is", null)
        .gte("latitude", bounds.south)
        .lte("latitude", bounds.north)
        .gte("longitude", west)
        .lte("longitude", east)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (result.error) throw result.error;
      return (result.data ?? []) as CanonicalSpotRow[];
    }),
  ));
  const unique = new Map(pages.flat().map((row) => [row.id, row]));
  return [...unique.values()];
}

export async function loadInitialPollutionItems(
  supabase: SupabaseClient,
  bounds: ActionMapViewportQuery,
): Promise<ActionMapItem[]> {
  const canonicalRows = await loadCanonicalSpotRows(supabase, bounds);
  return canonicalRows.map((row) =>
    buildMapItem(row, row.spot_type === "spot" ? "other" : "clean_place"),
  );
}
