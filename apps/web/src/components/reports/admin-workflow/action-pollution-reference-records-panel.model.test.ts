import { beforeEach, describe, expect, it, vi } from "vitest";

const postModeration = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin/moderation/moderation-client", () => ({ postAdminModeration: postModeration }));

import { submitReferenceRecordCorrection } from "./action-pollution-reference-records-panel.model";

const selected = {
  actionId: "00000000-0000-4000-8000-000000000001",
  actionUpdatedAt: "2027-01-05T12:00:00.000Z",
  actionDate: "2026-12-01",
  wasteKg: 12,
  cigaretteButts: 24,
  volunteersCount: 2,
  wastePerVolunteer: 6,
  buttsPerVolunteer: 12,
  regionCountryCode: "FR",
  regionCode: "94",
  regionName: "Val-de-Marne",
  dataProvenance: "unknown",
  publicationKind: "legacy_approved_unpublished" as const,
  publishedAt: null,
  versionNumber: 4,
  globalWasteMaximum: true,
  globalButtsMaximum: false,
  regionalWasteMaximum: true,
  regionalButtsMaximum: false,
};

describe("pollution reference correction contract", () => {
  beforeEach(() => vi.clearAllMocks());

  it("submits only changed values with the selected revision and mandatory reason", async () => {
    postModeration.mockResolvedValue({ status: "ok" });
    await submitReferenceRecordCorrection({ selected, wasteText: "20", buttsText: "24", volunteersText: "2", reason: "Correction source vérifiée", fr: true });
    expect(postModeration).toHaveBeenCalledWith(expect.objectContaining({
      expectedUpdatedAt: selected.actionUpdatedAt,
      reason: "Correction source vérifiée",
      edits: { wasteKg: 20 },
    }));
  });

  it("rejects missing participants and empty reasons before writing", async () => {
    await expect(submitReferenceRecordCorrection({ selected, wasteText: "20", buttsText: "24", volunteersText: "", reason: "Correctif", fr: true })).rejects.toThrow("effectif");
    await expect(submitReferenceRecordCorrection({ selected, wasteText: "20", buttsText: "24", volunteersText: "2", reason: "no", fr: true })).rejects.toThrow("motif");
    expect(postModeration).not.toHaveBeenCalled();
  });
});
