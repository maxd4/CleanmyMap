import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationReportScope } from "@/lib/organizations/contracts";
import { buildOrganizationLongitudinalSeries } from "@/lib/organizations/longitudinal-series";

const { readOrganization, loadOrganizationReport, syncGoalBalance } = vi.hoisted(() => ({
  readOrganization: vi.fn(),
  loadOrganizationReport: vi.fn(),
  syncGoalBalance: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/organizations/service", () => ({ OrganizationServiceError: class OrganizationServiceError extends Error { constructor(public status: number) { super(); } }, readOrganization }));
vi.mock("@/lib/organizations/report", () => ({ loadOrganizationReport }));
vi.mock("@/lib/environmental-impact-estimator/environmental-goals.server", () => ({ syncGoalBalance }));

import { buildOrganizationReportGenerationInput } from "./organization-report-generation";
import { buildReportScientificCsv } from "./report-scientific-csv";
import { buildPdfReportLines } from "@/lib/pdf-export/simple-pdf";
import { AI_GOAL_CONTRACT_VERSION } from "@/lib/environmental-impact-estimator/ai-environmental-goal-contract";

const organizationId = "00000000-0000-4000-8000-000000000001";
const siteId = "00000000-0000-4000-8000-000000000002";
const campaignId = "00000000-0000-4000-8000-000000000003";
const otherSiteId = "00000000-0000-4000-8000-000000000004";
const scope: OrganizationReportScope = { organizationId, siteId, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
const modules = { dataAndCartography: true, transparencyAndMethods: true, rawData: true, detailedFiles: true };
const owner = { id: organizationId, name: "Entreprise", role: "owner", site_id: null, sites: [{ id: siteId, name: "Nord", archived_at: null }], campaigns: [] };

beforeEach(() => {
  vi.clearAllMocks();
  syncGoalBalance.mockReset().mockResolvedValue({ goals: [] });
  readOrganization.mockResolvedValue(owner);
  loadOrganizationReport.mockResolvedValue([
    { date: "2026-02-01", massKg: 2, massCalculatedKg: null, butts: 10, participations: 4, durationMinutes: 60, collectorsCount: null, collectorsCountProvenance: "historical_unknown", wasteCategories: ["plastique"], placeType: "parc", individualHours: null },
  ]);
});

describe("organization report generation projection", () => {
  it.each([1000, 1002, "malformed"] as const)("keeps physical exports aligned for %s sources", async count => {
    const sources = count === "malformed" ? [{ metric: "wasteKg", quantity: -1, state: "active" }]
      : [...Array.from({ length: count - 2 }, () => ({ metric: "wasteKg", quantity: 999_000_000, state: "ineligible", actor: "private-person" })),
        { metric: "wasteKg", quantity: 90_000_000, state: "active" },
        { metric: "butts", quantity: null, state: "active" }];
    syncGoalBalance.mockResolvedValue({ sources, goals: [{ progress: { wasteKg: 20_000_000 },
      targets: { contract: "legacy" }, evidence: "private-proof" }] });
    const input = await buildOrganizationReportGenerationInput({ actorUserId: "actor",
      scope: { ...scope, siteId: null }, detailLevel: "default", modules, includeEngagements: true,
      generationId: "00000000-0000-4000-8000-000000000009", now: new Date("2026-11-28T12:00:00Z") });
    expect(input.longitudinalSeries).toEqual(buildOrganizationLongitudinalSeries(await loadOrganizationReport("actor", { ...scope, siteId: null })));
    const csv = buildReportScientificCsv({ id: "generation", filename: "report.pdf",
      generatedAt: "2026-11-28T12:00:00Z", scopeKind: input.scopeKind, scopeValue: input.scopeValue,
      scopeLabel: input.scopeLabel, detailLevel: input.detailLevel, snapshot: input.payload });
    const pdf = buildPdfReportLines(input.payload).join("\n");
    const chapter = input.payload.data.chapters?.find(c => c.id === "organization-engagements");
    expect(chapter?.rows).toEqual(expect.arrayContaining([expect.objectContaining({ metric: "Attribué", unit: "kg",
      value: count === "malformed" ? null : 90 })]));
    for (const output of [csv, pdf]) {
      expect(output).toContain(count === "malformed" ? "Projection physique indisponible" : "Couverture : 1 connue(s), 0 inconnue(s)");
      expect(output).not.toMatch(/private-person|private-proof|999000000/);
    }
  });

  it("freezes the authorized goal projection into both PDF and CSV without private evidence", async () => {
    syncGoalBalance.mockResolvedValue({ goals: [{
      title: "Plan", version: 1, effective: true, actor: "private-person", evidence: "private-proof",
      targets: { contract: AI_GOAL_CONTRACT_VERSION, scope: "operational" },
      methodology: { periodStart: "2026-01-01", periodEnd: "2026-12-31" },
      footprintProjectionStatus: "available", footprintProgress: {
        carbon: { target: 100, collection: 10, funding: 20, remaining: 70, surplus: 0 },
        water: null, budgets: [{ id: "project", currency: "EUR", amount: 7 }],
      },
    }] });
    const input = await buildOrganizationReportGenerationInput({ actorUserId: "actor",
      scope: { ...scope, siteId: null }, detailLevel: "default", modules, includeEngagements: true,
      generationId: "00000000-0000-4000-8000-000000000009", now: new Date("2026-11-28T12:00:00Z") });
    const csv = buildReportScientificCsv({ id: "generation", filename: "report.pdf",
      generatedAt: "2026-11-28T12:00:00Z", scopeKind: input.scopeKind, scopeValue: input.scopeValue,
      scopeLabel: input.scopeLabel, detailLevel: input.detailLevel, snapshot: input.payload });
    const pdf = buildPdfReportLines(input.payload).join("\n");
    for (const output of [csv, pdf]) {
      expect(output).toContain("Équivalence conventionnelle");
      expect(output).toContain("Budget indicatif");
      expect(output).not.toMatch(/private-person|private-proof/);
    }
  });
  it("includes only organization-wide commitments and never fetches them for a site or campaign", async () => {
    const params = { actorUserId: "actor", detailLevel: "default" as const, modules,
      generationId: "00000000-0000-4000-8000-000000000009", now: new Date() };
    const full = await buildOrganizationReportGenerationInput({ ...params, scope: { ...scope, siteId: null }, includeEngagements: true });
    expect(syncGoalBalance).toHaveBeenCalledWith({ kind: "organization", id: organizationId }, "actor");
    expect(full.payload.data.chapters).toEqual(expect.arrayContaining([expect.objectContaining({ id: "organization-engagements" })]));
    syncGoalBalance.mockClear();
    const local = await buildOrganizationReportGenerationInput({ ...params, scope, includeEngagements: true });
    expect(syncGoalBalance).not.toHaveBeenCalled();
    expect(local.payload.data.chapters?.some(c => c.id === "organization-engagements")).toBe(false);
    syncGoalBalance.mockClear();
    const defaultReport = await buildOrganizationReportGenerationInput({ ...params, scope: { ...scope, siteId: null } });
    expect(syncGoalBalance).not.toHaveBeenCalled();
    expect(defaultReport.payload.data.chapters?.some(c => c.id === "organization-engagements")).toBe(false);
  });

  it("keeps the report available with an explicit unavailable chapter if the projection fails", async () => {
    syncGoalBalance.mockRejectedValueOnce(Error("private failure"));
    const input = await buildOrganizationReportGenerationInput({ actorUserId: "actor",
      scope: { ...scope, siteId: null }, detailLevel: "default", modules, includeEngagements: true,
      generationId: "00000000-0000-4000-8000-000000000009", now: new Date() });
    const chapter = input.payload.data.chapters?.find(c => c.id === "organization-engagements");
    expect(chapter?.lines?.join(" ")).toContain("indisponible");
    expect(JSON.stringify(chapter)).not.toContain("private failure");
  });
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
