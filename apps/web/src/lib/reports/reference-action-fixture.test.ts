import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { unzipSync } from "fflate";
import { buildPdfReportLines, buildSimplePdf } from "@/lib/pdf-export/simple-pdf";
import { buildAiMarkdownExport } from "./ai-markdown-export";
import { buildReportAiPackage } from "./report-ai-package";
import { buildSingleActionReportGenerationResult } from "./single-action-report-builder";
import {
  buildReferenceActionFixture,
  REFERENCE_ACTION_DATE,
  REFERENCE_ACTION_ORGANIZERS,
  REFERENCE_ACTION_TEAMS,
  REFERENCE_ACTION_TOTALS,
} from "@/__tests__/support/reference-action-fixture";

describe("fictional reference action report fixture", () => {
  it("keeps team totals, the parsed timestamped GPX and synthetic reusable assets reproducible", async () => {
    const fixture = await buildReferenceActionFixture();
    const repeated = await buildReferenceActionFixture();
    expect(REFERENCE_ACTION_TOTALS).toEqual({ participants: 24, cigaretteButts: 5000, wasteKg: 95 });
    expect(REFERENCE_ACTION_TEAMS.map((team) => team.participants)).toEqual([14, 10]);
    expect(REFERENCE_ACTION_TEAMS.map((team) => team.cigaretteButts)).toEqual([3250, 1750]);
    expect(REFERENCE_ACTION_TEAMS.every((team) =>
      team.householdWasteKg === team.householdWasteDetailKg.reduce((sum, kg) => sum + kg, 0),
    )).toBe(true);
    expect(REFERENCE_ACTION_ORGANIZERS).toHaveLength(2);
    expect(REFERENCE_ACTION_ORGANIZERS.every((organizer) => organizer.fictional)).toBe(true);
    expect(fixture.payload.actionDate).toBe(REFERENCE_ACTION_DATE);
    expect(repeated.payload).toEqual(fixture.payload);
    expect(repeated.gpx.metadata).toEqual(fixture.gpx.metadata);
    expect(fixture.payload.wasteKg).toBe(95);
    expect(fixture.payload.wasteBreakdown?.recyclablesKg).toBe(24);
    expect(fixture.payload.wasteBreakdown?.characterizationKg?.plastic).toBeUndefined();
    expect(fixture.payload.cigaretteButts).toBe(5000);
    expect(fixture.payload.volunteersCount).toBe(24);
    expect(fixture.payload.preparationData?.organizationalRelations?.expectedTeamCount).toBe(2);
    expect(fixture.payload.preparationData?.organizationalRelations?.partners?.[0]?.name)
      .toContain("structure fictive de test");
    expect(fixture.gpx.metadata.observedDistanceKm).toBe(3.076);
    expect(fixture.gpx.segments[0]?.every((point) => point.length === 2)).toBe(true);
    expect(fixture.gpx.metadata.pointCount).toBeGreaterThanOrEqual(9);
    expect(fixture.gpx.segments[0]?.every(([lat, lon]) => lat >= 48.88 && lat <= 48.89 && lon >= 2.36 && lon <= 2.40)).toBe(true);
    expect(fixture.gpxText).toContain("2026-12-19T08:30:00Z");
    expect(fixture.gpxText).toContain("2026-12-19T11:30:00Z");
    expect(fixture.photos.map((photo) => photo.id)).toEqual([
      "reference-cover-2026", "reference-cleanup-2026", "reference-sorted-waste-2026",
    ]);
    expect(fixture.photos.every((photo) => photo.dataUrl.startsWith("data:image/png;base64,"))).toBe(true);
    expect(fixture.photos.every((photo) => photo.size < 5 * 1024 * 1024)).toBe(true);
    expect(fixture.photos.every((photo) => photo.width && photo.height)).toBe(true);
    expect(fixture.contract.metadata.preparationData?.gpxImport?.observedDistanceKm)
      .toBe(fixture.gpx.metadata.observedDistanceKm);
  });

  it("feeds the canonical action contract to the PDF, Markdown and ZIP report builders", async () => {
    const fixture = await buildReferenceActionFixture();
    const report = buildSingleActionReportGenerationResult({
      contract: fixture.contract,
      actionId: "reference-action-2026",
      scopeLabel: "[TEST] Opération Paris Propre 2026 · fictif",
      detailLevel: "exhaustif",
      modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: true, detailedFiles: true },
      now: new Date("2026-12-27T12:00:00.000Z"),
      generationId: "reference-generation-2026",
    });
    const pdfText = buildPdfReportLines(report.payload).join("\n");
    const pdfBytes = buildSimplePdf(buildPdfReportLines(report.payload));
    const markdown = buildAiMarkdownExport(report);
    const packageResult = await buildReportAiPackage(report);
    const repeatedPackageResult = await buildReportAiPackage(report);

    expect(pdfText).toContain("Opération Paris Propre 2026");
    expect(pdfText).toContain("95");
    expect(new TextDecoder().decode(pdfBytes.slice(0, 8))).toBe("%PDF-1.4");
    expect(markdown).toContain('"id": "waste.mass"');
    expect(markdown).toContain('"id": "cigarette_butts.count"');
    expect(markdown).toContain('"id": "participation.volunteers.count"');
    expect(packageResult.kind).toBe("zip");
    expect(repeatedPackageResult.kind).toBe(packageResult.kind);
    if (packageResult.kind === "zip" && repeatedPackageResult.kind === "zip") {
      expect(repeatedPackageResult.bytes).toEqual(packageResult.bytes);
    }
    if (packageResult.kind !== "zip") return;
    const files = unzipSync(packageResult.bytes);
    expect(files["brief.md"]?.byteLength ?? 0).toBeGreaterThan(0);
    expect(files["template/reference.pdf"]?.byteLength ?? 0).toBeGreaterThan(0);
    // The current package contract does not include action media, so it must not
    // invent references to fixture assets or claim that they were attached.
    expect(Object.keys(files).some((path) => path.endsWith(".png"))).toBe(false);
    expect(new TextDecoder().decode(files["manifest.json"])).toContain('"reason": "geometry-or-basemap-rights-unverified"');
  });
});
