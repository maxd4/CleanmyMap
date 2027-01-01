import type { SupabaseClient } from "@supabase/supabase-js";

export type ActionPollutionReferenceRecord = {
  actionId: string;
  actionUpdatedAt: string;
  actionDate: string;
  wasteKg: number | null;
  cigaretteButts: number | null;
  volunteersCount: number;
  wastePerVolunteer: number | null;
  buttsPerVolunteer: number | null;
  regionCountryCode: string | null;
  regionCode: string | null;
  regionName: string | null;
  dataProvenance: string;
  publicationKind: "approved_published" | "legacy_approved_unpublished";
  publishedAt: string | null;
  versionNumber: number;
  globalWasteMaximum: boolean;
  globalButtsMaximum: boolean;
  regionalWasteMaximum: boolean;
  regionalButtsMaximum: boolean;
};

type ReferenceRecordsClient = Pick<SupabaseClient, "rpc">;

type ReferenceAuditRow = Record<string, unknown>;

function parseNullableFiniteNumber(value: unknown): { valid: true; value: number | null } | { valid: false } {
  if (value === null) return { valid: true, value: null };
  if (typeof value !== "number" && typeof value !== "string") return { valid: false };
  const parsed = Number(value);
  return Number.isFinite(parsed) ? { valid: true, value: parsed } : { valid: false };
}

function parseMaximumFlags(row: ReferenceAuditRow): Pick<ActionPollutionReferenceRecord,
  "globalWasteMaximum" | "globalButtsMaximum" | "regionalWasteMaximum" | "regionalButtsMaximum"> | null {
  const { global_waste_maximum, global_butts_maximum, regional_waste_maximum, regional_butts_maximum } = row;
  if (
    typeof global_waste_maximum !== "boolean" ||
    typeof global_butts_maximum !== "boolean" ||
    typeof regional_waste_maximum !== "boolean" ||
    typeof regional_butts_maximum !== "boolean"
  ) return null;
  return {
    globalWasteMaximum: global_waste_maximum,
    globalButtsMaximum: global_butts_maximum,
    regionalWasteMaximum: regional_waste_maximum,
    regionalButtsMaximum: regional_butts_maximum,
  };
}

function parseReferenceNumbers(row: ReferenceAuditRow): {
  wasteKg: number | null;
  cigaretteButts: number | null;
  wastePerVolunteer: number | null;
  buttsPerVolunteer: number | null;
} | null {
  const wasteKg = parseNullableFiniteNumber(row.waste_kg);
  const cigaretteButts = parseNullableFiniteNumber(row.cigarette_butts);
  const wastePerVolunteer = parseNullableFiniteNumber(row.waste_per_volunteer);
  const buttsPerVolunteer = parseNullableFiniteNumber(row.butts_per_volunteer);
  if (!wasteKg.valid || !cigaretteButts.valid || !wastePerVolunteer.valid || !buttsPerVolunteer.valid) return null;
  return {
    wasteKg: wasteKg.value,
    cigaretteButts: cigaretteButts.value,
    wastePerVolunteer: wastePerVolunteer.value,
    buttsPerVolunteer: buttsPerVolunteer.value,
  };
}

function parseReferenceAuditIdentity(row: ReferenceAuditRow): {
  actionId: string;
  actionUpdatedAt: string;
  actionDate: string;
  dataProvenance: string;
} | null {
  const { action_id, action_updated_at, action_date, data_provenance } = row;
  if (
    typeof action_id !== "string" ||
    typeof action_updated_at !== "string" ||
    typeof action_date !== "string" ||
    typeof data_provenance !== "string"
  ) return null;
  return {
    actionId: action_id,
    actionUpdatedAt: action_updated_at,
    actionDate: action_date,
    dataProvenance: data_provenance,
  };
}

function parsePublicationKind(value: unknown): ActionPollutionReferenceRecord["publicationKind"] | null {
  if (value === "approved_published" || value === "legacy_approved_unpublished") return value;
  return null;
}

function parseReferenceAuditRow(value: unknown): ActionPollutionReferenceRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as ReferenceAuditRow;
  const identity = parseReferenceAuditIdentity(row);
  const numbers = parseReferenceNumbers(row);
  const maximumFlags = parseMaximumFlags(row);
  const publicationKind = parsePublicationKind(row.publication_kind);
  if (!identity || !numbers || !maximumFlags || !publicationKind) return null;
  const volunteersCount = Number(row.volunteers_count);
  const versionNumber = Number(row.version_number);
  if (!Number.isInteger(volunteersCount) || volunteersCount < 1 || !Number.isInteger(versionNumber) || versionNumber < 1) return null;
  return {
    ...identity,
    wasteKg: numbers.wasteKg,
    cigaretteButts: numbers.cigaretteButts,
    volunteersCount,
    wastePerVolunteer: numbers.wastePerVolunteer,
    buttsPerVolunteer: numbers.buttsPerVolunteer,
    regionCountryCode: typeof row.region_country_code === "string" ? row.region_country_code : null,
    regionCode: typeof row.region_code === "string" ? row.region_code : null,
    regionName: typeof row.region_name === "string" ? row.region_name : null,
    publicationKind,
    publishedAt: typeof row.published_at === "string" ? row.published_at : null,
    versionNumber,
    ...maximumFlags,
  };
}

export async function loadActionPollutionReferenceRecords(
  supabase: ReferenceRecordsClient,
  params: { afterActionId: string | null; limit: number },
): Promise<{ items: ActionPollutionReferenceRecord[]; hasMore: boolean; nextCursor: string | null }> {
  const limit = Math.max(1, Math.min(100, Math.trunc(params.limit)));
  const result = await supabase.rpc("admin_action_pollution_reference_records_v1", {
    p_after_action_id: params.afterActionId,
    p_limit: limit + 1,
  });
  if (result.error) throw new Error("Action pollution reference audit read failed");
  const rows = Array.isArray(result.data) ? result.data.map(parseReferenceAuditRow) : [];
  if (rows.some((row) => row === null)) throw new Error("Action pollution reference audit returned an invalid row");
  const records = rows.filter((row): row is ActionPollutionReferenceRecord => row !== null);
  const hasMore = records.length > limit;
  const items = records.slice(0, limit);
  return { items, hasMore, nextCursor: hasMore ? items.at(-1)?.actionId ?? null : null };
}
