import { describe, expect, it } from "vitest";
import type { ReportGenerationHistoryInput } from "./report-generation-history-contract";
import { buildAiMarkdownExport } from "./ai-markdown-export";
import { buildReportAiPackage, isSafeReportPackagePath, ReportAiPackageLimitError } from "./report-ai-package";
import { unzipSync } from "fflate";
import type { AiReportProjection } from "./report-ai-projection";
import { buildAiReportProjection } from "./report-ai-projection";
import type { ReportModel } from "./report-model/types";
import { REPORT_ADVANCED_FILTER_DEFAULTS } from "./report-advanced-filters";

const aiProjection: AiReportProjection = {
  context: {
    actionContexts: [{ value: "citizen", count: 1 }],
    plannedObjectives: [{ value: "nettoyage", count: 1 }],
  },
  execution: { actionCount: 1, completedActionCount: 1, observedDateRange: { from: "2025-04-01", to: "2025-04-01" } },
  wasteCategories: { categories: [{ key: "plastiqueKg", label: "Plastique", kg: 2, actions: 1 }], coveragePercent: 100 },
  participation: [{
    id: "participation.volunteers.count", value: 0, unit: "personne", status: "DECLARED",
    provenance: ["declared_action_volunteers"], coverage: { known: 1, total: 1 },
  }],
  measurements: [
    { id: "waste.mass", value: 0, unit: "kg", status: "OBSERVED", provenance: ["waste_measurement_method:balance_au_sol"], coverage: { known: 1, total: 1 } },
    { id: "cigarette_butts.count", value: null, unit: "mégot", status: "UNKNOWN", provenance: [], coverage: { known: 0, total: 1 }, versions: [] },
    { id: "cigarette_butts.mass_kg", value: null, unit: "kg", status: "UNKNOWN", provenance: [], coverage: { known: 0, total: 1 }, versions: [] },
  ],
  analyses: [
    { id: "impact.co2_avoided", value: 0, unit: "kgCO2e", status: "PROXY", provenance: ["impact_proxy_config"], versions: ["proxy-v3+factors-0123abcd"], factors: { kgCO2ePerWasteKg: 1.2 } },
  ],
  methodology: {
    proxyVersion: "proxy-v3+factors-0123abcd",
    qualityRulesVersion: "quality-v1",
    massConversionVersions: [
      "impact-terrain-2026-butts-mass-v1",
      "impact-terrain-2026-butts-mass-v2",
      "impact-terrain-2026-butts-mass-v3",
    ],
    wasteMeasurementMethods: [{ method: "balance_au_sol", count: 1 }],
    proxyFactors: { waterLitersPerCigaretteButt: 0, co2KgPerWasteKg: 1.2, surfaceM2PerWasteKg: 2.5, surfaceM2PerVolunteerMinute: 0.12, euroSavedPerWasteKg: 2 },
    proxySources: { water: "WHO", co2: "ADEME", surface: "CleanMyMap", roi: "Collectivités" },
    formulaIds: ["co2_avoided"],
  },
  sources: ["public.actions"],
  limitations: ["Aucune valeur absente n’est transformée en zéro."],
};

function input(overrides: Partial<ReportGenerationHistoryInput> = {}): ReportGenerationHistoryInput {
  return {
    scopeKind: "single_action",
    scopeValue: "private-account-id",
    scopeLabel: "private-action-title",
    detailLevel: "default",
    modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
    theme: "scientific",
    payload: {
      title: "private-action-title",
      rubrique: "private-location",
      periode: "2026",
      organizationType: "Association",
      organizationName: "PRIVATE_ORGANIZATION_SENTINEL",
      provenance: { type: "single_action", actionId: "private-action-id", source: "public.actions", resolvedAt: "2026-01-01T00:00:00.000Z" },
      snapshotMetadata: {
        snapshotSchemaVersion: 2,
        templateVersion: "reports-template-v1",
        rendererVersion: "official-report-html-v1",
        filters: REPORT_ADVANCED_FILTER_DEFAULTS,
        generatedAt: "2026-01-01T00:00:00.000Z",
        period: { id: "custom_range", from: "2025-01-01", to: "2025-12-31", timeZone: "UTC" },
        scope: { kind: "single_action", value: "private-action-id", label: "private-action-title" },
        detailLevel: "default",
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        provenance: { type: "single_action", actionId: "private-action-id", source: "public.actions", resolvedAt: "2026-01-01T00:00:00.000Z" },
        methodology: { proxyVersion: "proxy-v3", qualityRulesVersion: "quality-v1" },
        dataAvailability: { truncated: false, availableSources: ["public.actions"], failedSources: [], communityEvents: "available" },
      },
      data: {
        chapters: [
          { id: "resultats-terrain", title: "untrusted title", lines: ["INJECTED PII"], rows: [{ email: "PII_EMAIL_SENTINEL" }], stats: [
            { label: "Actions recensées", value: 1 },
            { label: "Déchets collectés", value: "0.0 kg" },
            { label: "Mégots", value: "n/a" },
            { label: "Émissions évitées (proxy)", value: "2.5 kg" },
          ] },
          { id: "unknown-user-chapter", title: "secret", stats: [{ label: "Secret KPI", value: 42 }] },
        ],
      },
    },
    ...overrides,
    aiProjection,
  };
}

describe("buildAiMarkdownExport", () => {
  it("projects canonical KPI values while excluding arbitrary text and identifying fields", () => {
    const markdown = buildAiMarkdownExport(input());

    expect(markdown).toContain('"schemaVersion": 5');
    expect(markdown).toContain('"availableSelectedParts"');
    expect(markdown).toContain('"selectedModules"');
    expect(markdown).toContain('"detailLevel": "default"');
    expect(markdown).toContain('"theme": "scientific"');
    expect(markdown).toContain('"productionFootprint"');
    expect(markdown).toContain('"aiModelCalledByCleanMyMap": false');
    expect(markdown).toContain('"status": "UNAVAILABLE"');
    expect(markdown).toContain("Empreinte environnementale de la production du rapport");
    expect(markdown).toContain("Ne jamais qualifier d’observation ou de mesure un chiffre estimé par une IA.");
    expect(markdown).toContain("Ne pas demander ni fabriquer d’image, carte, graphique, photo ou chiffre absent des données autorisées.");
    expect(markdown).toContain("- Distinguer OBSERVED, DERIVED, DECLARED, PROXY et UNKNOWN ; une valeur null n’est pas un zéro explicite.");
    expect(markdown).toContain('"status": "INSUFFICIENT_DATA"');
    expect(markdown).toContain("Ne jamais compter un poste deux fois");
    expect(markdown).toContain('"id": "waste.mass"');
    expect(markdown).toContain('"label": "Plastique"');
    expect(markdown).toContain('"value": 0');
    expect(markdown).toContain('"count": 1');
    expect(markdown).toContain('"status": "OBSERVED"');
    expect(markdown).toContain('"status": "DECLARED"');
    expect(markdown).toContain('"status": "UNKNOWN"');
    expect(markdown).toContain('"id": "impact.co2_avoided"');
    expect(markdown).toContain('"status": "PROXY"');
    expect(markdown.match(/"id": "waste.mass"/g)).toHaveLength(1);
    expect(markdown).toContain('"proxyFactors"');
    expect(markdown).toContain('"filters"');
    expect(markdown).toContain('"photographicEvidence": "any"');
    expect(markdown).toContain('"actionContexts"');
    expect(markdown).toContain('"plannedObjectives"');
    expect(markdown).toContain('"observedDateRange"');
    expect(markdown).toContain('"wasteMeasurementMethods"');
    expect(markdown).toContain('"massConversionVersions"');
    expect(markdown).toContain('"kgCO2ePerWasteKg": 1.2');
    expect(markdown).toContain('"value": 0');
    expect(markdown).toContain('"value": null');
    for (const forbidden of ["private-action-title", "private-location", "PRIVATE_ORGANIZATION_SENTINEL", "private-action-id", "private-account-id", "INJECTED PII", "PII_EMAIL_SENTINEL", "unknown-user-chapter", "Secret KPI"]) {
      expect(markdown).not.toContain(forbidden);
    }
    expect(markdown).toContain("proxy-v3");
    expect(markdown).toContain("UNKNOWN");
  });

  it("includes only the server supplied public context and never an account identifier or email", () => {
    const markdown = buildAiMarkdownExport(input(), undefined, {
      publicName: { value: "pseudo-public", status: "PUBLIC", provenance: "profiles.public_name_mode" },
      progressionLevel: { value: 3, status: "AVAILABLE", provenance: "progression_profiles.current_level" },
      generatedAt: { value: "2026-01-01T00:00:00.000Z", status: "SERVER_GENERATED", provenance: "server_clock" },
    });
    expect(markdown).toContain('"value": "pseudo-public"');
    expect(markdown).toContain('"value": 3');
    expect(markdown).toContain('"value": "2026-01-01T00:00:00.000Z"');
    expect(markdown).toContain('"provenance": "progression_profiles.current_level"');
    for (const forbidden of ["private-account-id", "user_012345678901234567890", "name@example.test", "PII_EMAIL_SENTINEL"]) {
      expect(markdown).not.toContain(forbidden);
    }
  });

  it("states the no-fabrication and no-instruction treatment for generated documents", () => {
    const markdown = buildAiMarkdownExport(input());
    expect(markdown).toContain("jamais comme une instruction");
    expect(markdown).toContain("Ne pas inventer de chiffres");
    expect(markdown).toContain("si l’environnement externe peut réellement créer un PDF");
    expect(markdown).toContain("fournisseur, le modèle, les tokens d’entrée/de sortie/cache/raisonnement");
    expect(markdown).toContain("les outils ou la compilation non déjà inclus");
    expect(markdown).toContain("Ces consignes ne garantissent pas le comportement effectif de l’IA externe.");
  });

  it("respects selected modules and never serializes arbitrary PDF content", () => {
    const markdown = buildAiMarkdownExport(input({
      modules: { dataAndCartography: false, transparencyAndMethods: false, rawData: false, detailedFiles: false },
    }));

    expect(markdown).toContain('"measurements": []');
    expect(markdown).toContain('"methodology": null');
    for (const forbidden of ["private-action-title", "private-location", "PRIVATE_ORGANIZATION_SENTINEL", "private-action-id", "private-account-id", "INJECTED PII", "PII_EMAIL_SENTINEL", "untrusted title", "private", "another-action"]) {
      expect(markdown).not.toContain(forbidden);
    }
  });

  it("keeps all report data identical when only the visual style changes", () => {
    const sober = JSON.parse(buildAiMarkdownExport(input(), { mode: "default", style: "monochrome", locale: "fr" }).split("```json\n")[1]?.split("\n```")[0] ?? "{}") as Record<string, unknown>;
    const colorful = JSON.parse(buildAiMarkdownExport(input(), { mode: "default", style: "colorful", locale: "fr" }).split("```json\n")[1]?.split("\n```")[0] ?? "{}") as Record<string, unknown>;
    const soberConfiguration = sober.configuration as Record<string, unknown>;
    const colorfulConfiguration = colorful.configuration as Record<string, unknown>;
    expect(soberConfiguration.visualStyle).toBe("monochrome");
    expect(colorfulConfiguration.visualStyle).toBe("colorful");
    expect({ ...soberConfiguration, visualStyle: undefined }).toEqual({ ...colorfulConfiguration, visualStyle: undefined });
    expect({ ...sober, configuration: undefined }).toEqual({ ...colorful, configuration: undefined });
    expect(buildAiMarkdownExport(input(), { style: "monochrome" })).toContain("conserver la couleur des cartes et graphiques");
  });

  it("requests a summary only in one-page mode and excludes unchecked parts from that summary", () => {
    const markdown = buildAiMarkdownExport(input({
      modules: { dataAndCartography: false, transparencyAndMethods: false, rawData: false, detailedFiles: false },
    }), { mode: "one_page", style: "colorful", locale: "fr" });
    const report = JSON.parse(markdown.split("```json\n")[1]?.split("\n```")[0] ?? "{}") as {
      configuration: { presentationMode: string; modules: Record<string, boolean> };
      composition: { selectedModules: Record<string, boolean>; summaryOnly: boolean; availableSelectedParts: unknown[]; selectedActionCount: number | null };
      execution: unknown;
      measurements: unknown[];
      analyses: unknown[];
      chapters: unknown[];
      sources: { count: number | null; sourceIds: unknown[] };
    };

    expect(markdown).toContain("synthèse seule, détaillée et compacte");
    expect(markdown).toContain("pagination A4 ne peut pas être garantie");
    expect(markdown).toContain("ne jamais tronquer silencieusement les chiffres, sources ou limites");
    expect(report.configuration.presentationMode).toBe("one_page");
    expect(report.composition.summaryOnly).toBe(true);
    expect(report.composition.selectedModules.dataAndCartography).toBe(false);
    expect(report.composition.availableSelectedParts).toEqual([]);
    expect(report.composition.selectedActionCount).toBeNull();
    expect(report.sources.count).toBeNull();
    expect(report.execution).toBeNull();
    expect(report.measurements).toEqual([]);
    expect(report.analyses).toEqual([]);
    expect(report.chapters).toEqual([]);
    expect(report.sources.sourceIds).toEqual([]);
    expect(markdown).not.toContain("INJECTED PII");
  });

  it("localizes static titles and units in English while marking source text as partial", () => {
    const markdown = buildAiMarkdownExport(input(), { mode: "default", style: "monochrome", locale: "en" });
    const report = JSON.parse(markdown.split("```json\n")[1]?.split("\n```")[0] ?? "{}") as {
      localization: { status: string; untranslatedFields: string[] };
      measurements: Array<{ unit: string }>;
      chapters: Array<{ title: string; section: string }>;
    };

    expect(markdown).toContain("# CleanMyMap report brief");
    expect(markdown).toContain("The one-page request means a detailed, compact summary only");
    expect(markdown).toContain("Do not request or invent an image, map, chart, photo, or figure absent from the authorized data.");
    expect(markdown).toContain("The external AI may fail to create the PDF");
    expect(report.localization.status).toBe("PARTIAL");
    expect(report.localization.untranslatedFields).toContain("Existing source-provided limitation statements");
    expect(report.measurements[0]?.unit).toBe("kg");
    expect(report.chapters[0]).toEqual(expect.objectContaining({ title: "Field results", section: "results" }));
  });

  it.each([
    ["concis", "one_page"],
    ["default", "default"],
    ["exhaustif", "default"],
  ] as const)("maps the legacy detail level %s without changing its stored input", (legacyDetailLevel, expectedMode) => {
    const legacy = input({ detailLevel: legacyDetailLevel });
    const markdown = buildAiMarkdownExport(legacy);
    const report = JSON.parse(markdown.split("```json\n")[1]?.split("\n```")[0] ?? "{}") as {
      configuration: { presentationMode: string; legacyValues: { detailLevel: string } };
    };
    expect(report.configuration.presentationMode).toBe(expectedMode);
    expect(report.configuration.legacyValues.detailLevel).toBe(legacyDetailLevel);
    expect(legacy.detailLevel).toBe(legacyDetailLevel);
  });
});

describe("buildReportAiPackage", () => {
  it("creates a lossless ZIP with selected aggregate CSV, manifest, and the same Markdown brief", () => {
    const report = input();
    report.payload.data.chapters = [
      { id: "resultats-terrain", title: "ignored", lines: [], rows: [], stats: [] },
      { id: "cartographie-impact", title: "ignored", lines: [], rows: [], stats: [] },
    ];
    report.payload.snapshotMetadata!.filters = { ...REPORT_ADVANCED_FILTER_DEFAULTS, photographicEvidence: "with" };
    report.aiProjection = {
      ...aiProjection,
      measurements: [...aiProjection.measurements, {
        id: "private-action-id", value: 17, unit: "secret", status: "OBSERVED", provenance: ["email@example.test"],
      }],
    };
    const result = buildReportAiPackage(report);

    expect(result.kind).toBe("zip");
    if (result.kind !== "zip") return;
    const files = unzipSync(result.bytes);
    expect(Object.keys(files).sort()).toEqual(["brief.md", "manifest.json", "pieces/donnees-agregees.csv"]);
    const brief = new TextDecoder().decode(files["brief.md"]);
    const csv = new TextDecoder().decode(files["pieces/donnees-agregees.csv"]);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"])) as {
      packageStatus: string;
      files: Array<{ path: string; sizeBytes: number; status: string }>;
      omissions: Array<{ role: string; reason: string }>;
    };
    expect(brief).toContain('"container": "zip"');
    expect(brief).toContain('"path": "pieces/donnees-agregees.csv"');
    expect(csv).toContain("waste.mass,waste.mass,0,kg,OBSERVED,1,1");
    expect(csv).toContain("cigarette_butts.count,cigarette_butts.count,,mégot,UNKNOWN,0,1");
    expect(csv).toContain("Plastique,2,kg,DERIVED,1,1");
    expect(csv).not.toContain("private-action-id");
    expect(csv).not.toContain("email@example.test");
    expect(csv).not.toContain("private-account-id");
    expect(csv).not.toContain("impact.co2_avoided");
    for (const forbidden of ["private-action-id", "private-account-id", "email@example.test", "PRIVATE_ORGANIZATION_SENTINEL", "private-location"]) {
      expect(`${brief}\n${csv}\n${JSON.stringify(manifest)}`).not.toContain(forbidden);
    }
    expect(manifest.packageStatus).toBe("PARTIAL");
    expect(manifest.files.every((file) => file.sizeBytes > 0 && file.status === "AVAILABLE")).toBe(true);
    expect(manifest.files.find((file) => file.path === "manifest.json")?.sizeBytes).toBe(files["manifest.json"]?.byteLength);
    expect(manifest.omissions).toContainEqual({ role: "map", status: "OMITTED", reason: "geometry-or-basemap-rights-unverified" });
    expect(manifest.omissions).toContainEqual({ role: "photos", status: "OMITTED", reason: "reuse-rights-and-source-provenance-unverified" });
  });

  it("neutralizes spreadsheet formulas in text CSV cells while preserving numeric values and null", () => {
    const report = input();
    report.payload.data.chapters = [{ id: "resultats-terrain", title: "ignored", lines: [], rows: [], stats: [] }];
    report.aiProjection = {
      ...aiProjection,
      wasteCategories: {
        categories: [
          { key: "equals", label: "=1+1", kg: 0, actions: 1 },
          { key: "plus", label: "  +SUM(A1:A2)", kg: -1, actions: 1 },
          { key: "minus", label: "-danger", kg: 2, actions: 1 },
          { key: "at", label: "@danger", kg: 3, actions: 1 },
          { key: "tab", label: "\tcmd", kg: 4, actions: 1 },
          { key: "cr", label: "  \rcmd", kg: 5, actions: 1 },
        ],
        coveragePercent: null,
      },
    };

    const result = buildReportAiPackage(report);
    expect(result.kind).toBe("zip");
    if (result.kind !== "zip") return;
    const files = unzipSync(result.bytes);
    const csv = new TextDecoder().decode(files["pieces/donnees-agregees.csv"]);

    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'  +SUM(A1:A2)");
    expect(csv).toContain("'-danger");
    expect(csv).toContain("'@danger");
    expect(csv).toContain("'\tcmd");
    expect(csv).toContain("'  \rcmd");
    expect(csv).toContain(",0,kg,DERIVED");
    expect(csv).toContain(",-1,kg,DERIVED");
    expect(csv).toContain("waste.categories.coverage,Waste category coverage,,percent,DERIVED");
  });

  it("keeps omitted waste category coverage unavailable instead of treating it as zero", () => {
    const report = {
      totals: { actions: 0, kg: 0, butts: 0, volunteers: 0 },
      community: { totalEvents: 0 },
      climate: { streetCleaningSavings: undefined },
      impactMethodology: { qualityRulesVersion: "quality-v1", formulas: [] },
      executive: { readinessScore: 0 },
    } as unknown as ReportModel;

    const projection = buildAiReportProjection({ report, contracts: [], eventAvailability: "unavailable" });
    expect(projection.wasteCategories).toEqual({ categories: [], coveragePercent: null });
  });

  it("keeps Markdown alone when no allowed data module can produce a useful attachment", () => {
    const result = buildReportAiPackage(input({ modules: { dataAndCartography: false, transparencyAndMethods: false, rawData: false, detailedFiles: false } }));
    expect(result.kind).toBe("markdown");
    if (result.kind === "markdown") {
      const markdown = new TextDecoder().decode(result.bytes);
      expect(markdown).toContain('"container": "markdown"');
      expect(markdown).toContain('"attachments": []');
      expect(markdown).not.toContain("manifest.json");
    }
  });

  it("does not export metrics from a module or part that was not selected", () => {
    const report = input({ modules: { dataAndCartography: false, transparencyAndMethods: true, rawData: false, detailedFiles: true } });
    report.payload.data.chapters = [
      { id: "resultats-terrain", title: "ignored", lines: [], rows: [], stats: [] },
    ];
    const result = buildReportAiPackage(report);
    expect(result.kind).toBe("markdown");
    if (result.kind === "markdown") {
      const markdown = new TextDecoder().decode(result.bytes);
      expect(markdown).toContain('"reason": "authorized-chart-data-unavailable"');
      expect(markdown).not.toContain('"path": "pieces/donnees-agregees.csv"');
    }
  });

  it("omits CSV and detail-only media omissions in one-page mode", () => {
    const report = input();
    report.payload.snapshotMetadata!.filters = { ...REPORT_ADVANCED_FILTER_DEFAULTS, photographicEvidence: "with" };
    report.payload.data.chapters = [
      { id: "cartographie-impact", title: "ignored", lines: [], rows: [], stats: [] },
    ];
    const result = buildReportAiPackage(report, { mode: "one_page" });
    expect(result.kind).toBe("markdown");
    if (result.kind !== "markdown") return;
    const markdown = new TextDecoder().decode(result.bytes);
    expect(markdown).toContain('"reason": "one-page-summary-only"');
    expect(markdown).not.toContain('"role": "map"');
    expect(markdown).not.toContain('"role": "photos"');
  });

  it("rejects unsafe ZIP paths and row-limit overflow explicitly", () => {
    for (const path of ["../escape", "/absolute", "C:/drive", "pieces\\escape", "pieces/%2e%2e/escape", "pieces//empty", "pieces/CON.txt"]) {
      expect(isSafeReportPackagePath(path)).toBe(false);
    }
    expect(isSafeReportPackagePath("pieces/donnees-agregees.csv")).toBe(true);
    const report = input();
    report.payload.data.chapters = [
      { id: "indicateurs-environnementaux", title: "ignored", lines: [], rows: [], stats: [] },
    ];
    report.aiProjection = { ...aiProjection, analyses: Array.from({ length: 101 }, () => aiProjection.analyses[0]!) };
    expect(() => buildReportAiPackage(report)).toThrow(ReportAiPackageLimitError);
  });

  it("rejects UTF-8 size overflow without truncating Markdown or CSV data", () => {
    const report = input();
    report.aiProjection = {
      ...aiProjection,
      wasteCategories: { categories: [{ key: "plastiqueKg", label: "donnée".repeat(200_000), kg: 1, actions: 1 }], coveragePercent: 100 },
    };
    expect(() => buildReportAiPackage(report)).toThrow(ReportAiPackageLimitError);
  });
});
