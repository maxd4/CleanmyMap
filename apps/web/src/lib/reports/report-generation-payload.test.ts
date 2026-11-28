import { describe, expect, it } from "vitest";
import {
  InvalidReportGenerationSnapshotError,
  isReportGenerationPayload,
  parseCurrentReportGenerationPayload,
  parseReportGenerationPayload,
} from "./report-generation-payload";

const payload = {
  title: "Rapport d'impact historique",
  rubrique: "reporting",
  periode: "six_months",
  organizationType: "Global",
  organizationName: "CleanMyMap",
  data: {
    generatedAt: "2026-08-27T10:30:00.000Z",
    summary: ["Résumé immuable"],
    chapters: [
      {
        id: "executive-summary",
        title: "Synthèse exécutive",
        stats: [{ label: "Émissions évitées", value: 12.4, detail: "proxy" }],
      },
    ],
  },
};

describe("report generation payload contract", () => {
  it("accepts the stored PDF payload without changing its content", () => {
    expect(parseReportGenerationPayload(payload)).toEqual(payload);
    expect(isReportGenerationPayload(payload)).toBe(true);
  });

  it("accepts an explicitly missing indicator value without turning it into zero", () => {
    const withMissingIndicator = {
      ...payload,
      data: {
        ...payload.data,
        stats: [{ label: "Masse collectée", value: null }],
      },
    };

    expect(parseReportGenerationPayload(withMissingIndicator)).toEqual(withMissingIndicator);
    expect(isReportGenerationPayload(withMissingIndicator)).toBe(true);
  });

  it("requires an exact private organization scope in current snapshots", () => {
    const organizationScope = { organizationId: "11111111-1111-4111-8111-111111111111", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    const current = {
      ...payload,
      snapshotSchemaVersion: 2 as const,
      snapshotMetadata: {
        snapshotSchemaVersion: 2 as const,
        templateVersion: "reports-template-v1",
        rendererVersion: "official-report-html-v1",
        generatedAt: payload.data.generatedAt,
        period: { id: "custom_range" as const, from: organizationScope.from, to: organizationScope.to, timeZone: "UTC" as const },
        scope: { kind: "organization" as const, value: organizationScope.organizationId, label: "Entreprise" },
        organizationScope,
        detailLevel: "default" as const,
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "organization" as const, source: "organization_report_action_ids" as const, resolvedAt: payload.data.generatedAt, actionCount: 0 },
        methodology: { proxyVersion: "not_used", qualityRulesVersion: "organization-report-projection-v1" },
        dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "unavailable" as const },
      },
    };
    expect(parseReportGenerationPayload(current).snapshotMetadata?.organizationScope).toEqual(organizationScope);
    expect(isReportGenerationPayload({ ...current, snapshotMetadata: { ...current.snapshotMetadata, scope: { ...current.snapshotMetadata.scope, value: "22222222-2222-4222-8222-222222222222" } } })).toBe(false);
    expect(isReportGenerationPayload({ ...current, snapshotMetadata: { ...current.snapshotMetadata, organizationScope: undefined } })).toBe(false);
  });

  it("rejects an incompatible historical snapshot explicitly", () => {
    const invalid = {
      ...payload,
      data: { ...payload.data, generatedAt: "not-a-date" },
    };

    expect(isReportGenerationPayload(invalid)).toBe(false);
    expect(() => parseReportGenerationPayload(invalid)).toThrow(
      InvalidReportGenerationSnapshotError,
    );
  });

  it("rejects a snapshot from another rubrique or period contract", () => {
    expect(
      isReportGenerationPayload({ ...payload, rubrique: "mapping" }),
    ).toBe(false);
    expect(
      isReportGenerationPayload({ ...payload, periode: "rolling_90_days" }),
    ).toBe(false);
  });

  it("accepts immutable single-action provenance while preserving historical payloads", () => {
    const singleActionPayload = {
      ...payload,
      organizationType: "single_action",
      snapshotSchemaVersion: 1 as const,
      provenance: {
        type: "single_action",
        actionId: "11111111-1111-4111-8111-111111111111",
        source: "public.actions",
        resolvedAt: payload.data.generatedAt,
      },
    };

    expect(parseReportGenerationPayload(singleActionPayload)).toEqual(singleActionPayload);
    expect(singleActionPayload.snapshotSchemaVersion).toBe(1);
    expect(parseReportGenerationPayload(payload)).toEqual(payload);
  });

  it("accepts a custom civil period in a server-generated snapshot", () => {
    const custom = {
      ...payload,
      periode: "custom_range",
      data: {
        ...payload.data,
        periodRange: { from: "2026-08-01", to: "2026-08-31", timeZone: "UTC" as const },
      },
    };

    expect(parseReportGenerationPayload(custom)).toEqual(custom);
  });

  it("accepts a complete current snapshot and preserves its replay metadata", () => {
    const current = {
      ...payload,
      snapshotSchemaVersion: 2 as const,
      snapshotMetadata: {
        snapshotSchemaVersion: 2 as const,
        templateVersion: "reports-template-v1" as const,
        rendererVersion: "official-report-html-v1" as const,
        generationId: "11111111-1111-4111-8111-111111111111",
        sourceGenerationId: null,
        filtersVersion: "reports-filters-v1",
        generatedAt: payload.data.generatedAt,
        period: { id: "six_months" as const, from: "2026-02-27", to: "2026-08-27", timeZone: "UTC" as const },
        scope: { kind: "global" as const, value: "", label: "Global" },
        detailLevel: "default" as const,
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "multi_action" as const, source: "public.actions" as const, resolvedAt: payload.data.generatedAt, actionCount: 3 },
        methodology: { proxyVersion: "impact-proxy-v1", qualityRulesVersion: "quality-v1" },
        dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "available" as const },
      },
    };

    expect(parseReportGenerationPayload(current)).toEqual(current);
    expect(isReportGenerationPayload(current)).toBe(true);
  });

  it("rejects an unknown or incomplete current snapshot version", () => {
    expect(isReportGenerationPayload({ ...payload, snapshotSchemaVersion: 99 })).toBe(false);
    expect(isReportGenerationPayload({ ...payload, snapshotSchemaVersion: 2 })).toBe(false);
    expect(isReportGenerationPayload({
      ...payload,
      snapshotSchemaVersion: 2,
      snapshotMetadata: {
        snapshotSchemaVersion: 2,
        templateVersion: "reports-template-v1",
        rendererVersion: "official-report-html-v1",
        generatedAt: "2026-08-27T11:30:00.000Z",
      },
    })).toBe(false);
  });

  it("rejects current metadata whose timestamp is not identical to report data", () => {
    const current = {
      ...payload,
      snapshotSchemaVersion: 2 as const,
      snapshotMetadata: {
        snapshotSchemaVersion: 2 as const,
        templateVersion: "reports-template-v1",
        rendererVersion: "official-report-html-v1",
        generatedAt: "2026-08-27T11:30:00.000Z",
        period: { id: "six_months" as const, from: "2026-02-27", to: "2026-08-27", timeZone: "UTC" as const },
        scope: { kind: "global" as const, value: "", label: "Global" },
        detailLevel: "default" as const,
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "multi_action" as const, source: "public.actions" as const, resolvedAt: payload.data.generatedAt, actionCount: 1 },
        methodology: { proxyVersion: "impact-proxy-v1", qualityRulesVersion: "quality-v1" },
        dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "available" as const },
      },
    };

    expect(isReportGenerationPayload(current)).toBe(false);
    expect(() => parseReportGenerationPayload(current)).toThrow(InvalidReportGenerationSnapshotError);
  });

  it("rejects metadata attached to a legacy payload", () => {
    const legacyWithMetadata = {
      ...payload,
      snapshotMetadata: {
        snapshotSchemaVersion: 2 as const,
        templateVersion: "reports-template-v1",
        rendererVersion: "official-report-html-v1",
        generatedAt: payload.data.generatedAt,
        period: { id: "six_months" as const, from: "2026-02-27", to: "2026-08-27", timeZone: "UTC" as const },
        scope: { kind: "global" as const, value: "", label: "Global" },
        detailLevel: "default" as const,
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "multi_action" as const, source: "public.actions" as const, resolvedAt: payload.data.generatedAt, actionCount: 1 },
        methodology: { proxyVersion: "impact-proxy-v1", qualityRulesVersion: "quality-v1" },
        dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "available" as const },
      },
    };

    expect(isReportGenerationPayload(legacyWithMetadata)).toBe(false);
  });

  it("keeps old v2 rows readable but refuses them as new-generation inputs", () => {
    const oldV2 = {
      ...payload,
      snapshotSchemaVersion: 2 as const,
      snapshotMetadata: {
        snapshotSchemaVersion: 2 as const,
        templateVersion: "reports-template-v1",
        rendererVersion: "official-report-html-v1",
        generatedAt: payload.data.generatedAt,
        period: { id: "six_months" as const, from: "2026-02-27", to: "2026-08-27", timeZone: "UTC" as const },
        scope: { kind: "global" as const, value: "", label: "Global" },
        detailLevel: "default" as const,
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "multi_action" as const, source: "public.actions" as const, resolvedAt: payload.data.generatedAt, actionCount: 1 },
        methodology: { proxyVersion: "impact-proxy-v1", qualityRulesVersion: "quality-v1" },
        dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "available" as const },
      },
    };

    expect(isReportGenerationPayload(oldV2)).toBe(true);
    expect(() => parseCurrentReportGenerationPayload(oldV2)).toThrow(InvalidReportGenerationSnapshotError);
  });

  it("accepts a recorded incompatible renderer for historical reading so the renderer can refuse explicitly", () => {
    const incompatible = {
      ...payload,
      snapshotSchemaVersion: 2 as const,
      snapshotMetadata: {
        snapshotSchemaVersion: 2 as const,
        templateVersion: "reports-template-v9",
        rendererVersion: "official-report-html-v9",
        generatedAt: payload.data.generatedAt,
        period: { id: "six_months" as const, from: "2026-02-27", to: "2026-08-27", timeZone: "UTC" as const },
        scope: { kind: "global" as const, value: "", label: "Global" },
        detailLevel: "default" as const,
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "multi_action" as const, source: "public.actions" as const, resolvedAt: payload.data.generatedAt, actionCount: 1 },
        methodology: { proxyVersion: "impact-proxy-v1", qualityRulesVersion: "quality-v1" },
        dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "available" as const },
      },
    };

    expect(isReportGenerationPayload(incompatible)).toBe(true);
    expect(() => parseCurrentReportGenerationPayload(incompatible)).toThrow(InvalidReportGenerationSnapshotError);
  });
});
