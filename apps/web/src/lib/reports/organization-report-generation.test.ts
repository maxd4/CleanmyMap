import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationReportScope } from "@/lib/organizations/contracts";

const { readOrganization, loadOrganizationReport } = vi.hoisted(() => ({
  readOrganization: vi.fn(),
  loadOrganizationReport: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/organizations/service", () => ({ OrganizationServiceError: class OrganizationServiceError extends Error { constructor(public status: number) { super(); } }, readOrganization }));
vi.mock("@/lib/organizations/report", () => ({ loadOrganizationReport }));

import { buildOrganizationReportGenerationInput } from "./organization-report-generation";

const organizationId = "00000000-0000-4000-8000-000000000001";
const siteId = "00000000-0000-4000-8000-000000000002";
const campaignId = "00000000-0000-4000-8000-000000000003";
const otherSiteId = "00000000-0000-4000-8000-000000000004";
const scope: OrganizationReportScope = { organizationId, siteId, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
const modules = { dataAndCartography: true, transparencyAndMethods: true, rawData: true, detailedFiles: true };
const owner = { id: organizationId, name: "Entreprise", role: "owner", site_id: null, sites: [{ id: siteId, name: "Nord", archived_at: null }], campaigns: [] };

beforeEach(() => {
  vi.clearAllMocks();
  readOrganization.mockResolvedValue(owner);
  loadOrganizationReport.mockResolvedValue([
    { date: "2026-02-01", massKg: 2, massCalculatedKg: null, butts: 10, participations: 4, durationMinutes: 60, collectorsCount: null, collectorsCountProvenance: "historical_unknown", wasteCategories: ["plastique"], placeType: "parc", individualHours: null },
  ]);
});

describe("organization report generation projection", () => {
  it("builds a private official-renderer snapshot without inventing calculated mass, unique people or individual hours", async () => {
    const input = await buildOrganizationReportGenerationInput({ actorUserId: "actor", scope, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date("2026-11-28T12:00:00.000Z") });
    expect(input.scopeKind).toBe("organization");
    expect(input.payload.data.stats).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Masse calculée distincte (kg)", value: null }),
      expect.objectContaining({ label: "Personnes uniques", value: null }),
      expect.objectContaining({ label: "Heures individuelles démontrées", value: null }),
    ]));
    expect(input.payload.snapshotMetadata?.organizationScope).toEqual(scope);
    expect(input.payload.data.rows?.[0]).toMatchObject({ massDeclaredKg: 2, cigaretteButts: 10, participations: 4, collectorsReported: null });
  });

  it("rejects members and site managers requesting another site or a campaign", async () => {
    readOrganization.mockResolvedValueOnce({ ...owner, role: "member" });
    await expect(buildOrganizationReportGenerationInput({ actorUserId: "actor", scope, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() })).rejects.toMatchObject({ status: 403 });
    readOrganization.mockResolvedValue({ ...owner, role: "site_manager", site_id: siteId });
    await expect(buildOrganizationReportGenerationInput({ actorUserId: "actor", scope: { ...scope, siteId: otherSiteId }, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() })).rejects.toMatchObject({ status: 403 });
    await expect(buildOrganizationReportGenerationInput({ actorUserId: "actor", scope: { ...scope, campaignId }, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() })).rejects.toMatchObject({ status: 403 });
    expect(loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("aborts if role or assigned site changes while the snapshot is being built", async () => {
    readOrganization.mockResolvedValueOnce(owner).mockResolvedValueOnce({ ...owner, role: "manager" });
    await expect(buildOrganizationReportGenerationInput({ actorUserId: "actor", scope, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() })).rejects.toMatchObject({ status: 409 });
  });

  it("rejects a stale site reference returned by the authorized workspace", async () => {
    readOrganization.mockResolvedValue({ ...owner, sites: [] });
    await expect(buildOrganizationReportGenerationInput({ actorUserId: "actor", scope, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() })).rejects.toMatchObject({ status: 403 });
    expect(loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("normalizes an omitted local site to the manager's exact site and preserves a valid campaign", async () => {
    readOrganization.mockResolvedValue({ ...owner, role: "site_manager", site_id: siteId });
    const localInput = await buildOrganizationReportGenerationInput({ actorUserId: "local", scope: { ...scope, siteId: null }, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() });
    expect(localInput.payload.snapshotMetadata?.organizationScope?.siteId).toBe(siteId);

    readOrganization.mockResolvedValue({ ...owner, campaigns: [{ id: campaignId, title: "Printemps" }] });
    const campaignInput = await buildOrganizationReportGenerationInput({ actorUserId: "owner", scope: { ...scope, campaignId }, detailLevel: "default", modules, generationId: "00000000-0000-4000-8000-000000000009", now: new Date() });
    expect(campaignInput.scopeLabel).toContain("Printemps");
  });
});
