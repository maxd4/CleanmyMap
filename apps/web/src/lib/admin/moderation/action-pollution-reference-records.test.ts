import { describe, expect, it, vi } from "vitest";
import { loadActionPollutionReferenceRecords } from "./action-pollution-reference-records";

const record = (actionId: string) => ({
  action_id: actionId,
  action_updated_at: "2027-01-05T12:00:00.000Z",
  action_date: "2026-12-01",
  waste_kg: "12.5",
  cigarette_butts: 24,
  volunteers_count: 2,
  waste_per_volunteer: "6.25",
  butts_per_volunteer: "12",
  region_country_code: "FR",
  region_code: "94",
  region_name: "Corse",
  data_provenance: "unknown",
  publication_kind: "legacy_approved_unpublished",
  published_at: null,
  version_number: 4,
  global_waste_maximum: true,
  global_butts_maximum: false,
  regional_waste_maximum: true,
  regional_butts_maximum: false,
});

describe("action pollution reference record audit", () => {
  it("loads a bounded page in one RPC and preserves historical provenance and max flags", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [record("00000000-0000-4000-8000-000000000001"), record("00000000-0000-4000-8000-000000000002")], error: null });
    const page = await loadActionPollutionReferenceRecords({ rpc }, { afterActionId: null, limit: 1 });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("admin_action_pollution_reference_records_v1", { p_after_action_id: null, p_limit: 2 });
    expect(page).toMatchObject({ hasMore: true, nextCursor: "00000000-0000-4000-8000-000000000001", items: [{ dataProvenance: "unknown", publicationKind: "legacy_approved_unpublished", publishedAt: null, wastePerVolunteer: 6.25, regionalWasteMaximum: true }] });
  });

  it("fails closed on malformed records and database errors", async () => {
    const invalidRpc = vi.fn().mockResolvedValue({ data: [{ action_id: "missing-required-fields" }], error: null });
    await expect(loadActionPollutionReferenceRecords({ rpc: invalidRpc }, { afterActionId: null, limit: 50 })).rejects.toThrow("invalid row");
    const failedRpc = vi.fn().mockResolvedValue({ data: null, error: { message: "private database detail" } });
    await expect(loadActionPollutionReferenceRecords({ rpc: failedRpc }, { afterActionId: null, limit: 50 })).rejects.toThrow("read failed");
  });
});
