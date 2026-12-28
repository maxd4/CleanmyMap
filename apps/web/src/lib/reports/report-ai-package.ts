import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import type { ReportGenerationHistoryInput } from "@/lib/reports/report-generation-history-contract";
import type { ReportAiOwnerContext } from "@/lib/reports/report-ai-owner-context";
import {
  buildAiMarkdownExport,
  REPORT_AI_BRIEF_SCHEMA_VERSION,
  MAX_AI_MARKDOWN_EXPORT_BYTES,
  type ReportAiPackageSummary,
} from "@/lib/reports/ai-markdown-export";
import { resolveReportAiPresentation, type ReportAiPresentation } from "@/lib/reports/report-ai-presentation";
import { selectReportCompositionParts } from "@/lib/reports/report-composition-contract";

const REPORT_AI_PACKAGE_MANIFEST_VERSION = 1 as const;
const REPORT_AI_TEMPLATE_VERSION = "template-v1" as const;
const MAX_REPORT_AI_PACKAGE_BYTES = 1024 * 1024;
const MAX_REPORT_AI_PACKAGE_WORKING_BYTES = 5 * 1024 * 1024;
const MAX_REPORT_AI_CSV_BYTES = 256 * 1024;
const MAX_REPORT_AI_TEMPLATE_ASSET_BYTES = 256 * 1024;
const MAX_REPORT_AI_PACKAGE_FILES = 16;
const MAX_REPORT_AI_PACKAGE_ROWS = 100;

export class ReportAiPackageLimitError extends Error {
  constructor(message = "Le paquet de rapport IA dépasse une limite de ressources.") {
    super(message);
    this.name = "ReportAiPackageLimitError";
  }
}

export type ReportAiPackageResult =
  | { kind: "markdown"; filename: string; mediaType: "text/markdown; charset=utf-8"; bytes: Uint8Array }
  | { kind: "zip"; filename: "cleanmymap-rapport-ia.zip"; mediaType: "application/zip"; bytes: Uint8Array };

type CsvRow = {
  role: "metric" | "waste-category";
  id: string;
  label: string;
  value: number | null;
  unit: string;
  status: string;
  coverageKnown: number | null;
  coverageTotal: number | null;
  provenance: string[];
};

type PackageOmission = ReportAiPackageSummary["omissions"][number];
type TemplateStructure = "single-action" | "multi-action" | "one-page-summary";
type TemplateAsset = { path: string; sourcePath: string; role: string; mediaType: string; bytes: Uint8Array; provenance: string[]; limitations: string[] };

export class ReportAiPackageAssetUnavailableError extends Error {
  constructor() {
    super("Le gabarit de référence sélectionné n’est pas disponible intégralement.");
    this.name = "ReportAiPackageAssetUnavailableError";
  }
}

const TEMPLATE_SOURCE_DIRECTORY = "documentation/features/reports/reference-templates/source";
const TEMPLATE_PDF_DIRECTORY = "documentation/features/reports/reference-templates/pdf";
export function isSafeReportPackagePath(path: string): boolean {
  if (!path || path !== path.normalize("NFC") || path.includes("\\") || path.includes("\0") || /%(?:2f|5c|2e)/i.test(path)) return false;
  if (path.startsWith("/") || path.startsWith("//") || /^[a-zA-Z]:/.test(path) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path)) return false;
  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || /[<>:"|?*\x00-\x1f]/.test(segment))) return false;
  if (segments.some((segment) => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment))) return false;
  return true;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const rawText = String(value);
  let formulaPrefix = false;
  if (typeof value === "string") {
    for (const character of rawText) {
      if ("=+-@\t\r".includes(character)) {
        formulaPrefix = true;
        break;
      }
      if (!/\s/u.test(character)) break;
    }
  }
  const text = formulaPrefix ? `'${rawText}` : rawText;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function buildCsvRows(input: ReportGenerationHistoryInput): CsvRow[] {
  const projection = input.aiProjection;
  if (!projection) return [];
  const selectedParts = new Set((input.payload.data.chapters ?? []).flatMap((chapter) => typeof chapter?.id === "string" ? [chapter.id] : []));
  const hasResultsPart = selectedParts.has("resultats-terrain");
  const hasParticipationPart = input.modules.rawData && selectedParts.has("communaute-mobilisation");
  const hasImpactPart = selectedParts.has("indicateurs-environnementaux") || selectedParts.has("gouvernance-transparence");
  const rows: CsvRow[] = [];
  const actionCount = projection.execution.actionCount;
  const allowedMetrics = [
    ...(input.modules.dataAndCartography && (hasResultsPart || hasParticipationPart)
      ? [...(hasParticipationPart ? projection.participation : []), ...(hasResultsPart ? projection.measurements : [])]
      : []),
    ...(input.modules.transparencyAndMethods && hasImpactPart ? projection.analyses : []),
  ].filter((metric) => /^(participation\.|cigarette_butts\.|waste\.mass$|impact\.|quality\.readiness$)/.test(metric.id));

  if (input.modules.dataAndCartography && (hasResultsPart || hasParticipationPart || selectedParts.has("synthese-executive"))) {
    rows.push({
      role: "metric", id: "actions.validated.count", label: "Validated actions", value: actionCount,
      unit: "actions", status: "OBSERVED", coverageKnown: actionCount, coverageTotal: actionCount,
      provenance: ["public.actions"],
    });
  }
  for (const metric of allowedMetrics) {
    rows.push({
      role: "metric", id: metric.id, label: metric.id, value: metric.value, unit: metric.unit,
      status: metric.status, coverageKnown: metric.coverage?.known ?? null,
      coverageTotal: metric.coverage?.total ?? null,
      provenance: metric.provenance.filter((source) => /^[a-zA-Z0-9_.:-]{1,120}$/.test(source)),
    });
  }
  if (input.modules.dataAndCartography && hasResultsPart) {
    for (const category of projection.wasteCategories.categories) {
      rows.push({
        role: "waste-category", id: category.key, label: category.label, value: category.kg, unit: "kg",
        status: "DERIVED", coverageKnown: category.actions, coverageTotal: actionCount,
        provenance: ["public.actions.waste_breakdown"],
      });
    }
    rows.push({
      role: "metric", id: "waste.categories.coverage", label: "Waste category coverage",
      value: projection.wasteCategories.coveragePercent, unit: "percent",
      status: projection.wasteCategories.coveragePercent === null ? "UNKNOWN" : "DERIVED",
      coverageKnown: null, coverageTotal: null, provenance: ["public.actions.waste_breakdown"],
    });
  }
  return rows;
}

function estimatedCsvBytes(rows: CsvRow[]): number {
  const columns: Array<keyof CsvRow> = ["role", "id", "label", "value", "unit", "status", "coverageKnown", "coverageTotal", "provenance"];
  return rows.reduce((total, row) => total + columns.reduce((rowTotal, column) => {
    const value = column === "provenance" ? row.provenance.join("|") : row[column];
    const text = value === null ? "" : String(value);
    return rowTotal + text.length * 3 + 4;
  }, 0), 256);
}

function renderCsv(rows: CsvRow[]): string {
  const columns: Array<keyof CsvRow> = ["role", "id", "label", "value", "unit", "status", "coverageKnown", "coverageTotal", "provenance"];
  const header = ["role", "id", "label", "value", "unit", "status", "coverage_known", "coverage_total", "provenance"].join(",");
  return [header, ...rows.map((row) => columns.map((column) => csvCell(column === "provenance" ? row.provenance.join("|") : row[column] as string | number | null)).join(","))].join("\n") + "\n";
}

function resolveTemplate(input: ReportGenerationHistoryInput, mode: "default" | "one_page", style: "monochrome" | "colorful"): { id: string; structure: TemplateStructure; requiredPageCount: 1 | 2; pdf: string; html: string; styleCss: string } {
  const structure: TemplateStructure = mode === "one_page"
    ? "one-page-summary"
    : input.scopeKind === "single_action" ? "single-action" : "multi-action";
  const suffix = style === "monochrome" ? "monochrome" : "colorful";
  const basename = structure === "one-page-summary" ? "one-page-summary" : structure;
  return {
    id: structure === "one-page-summary"
      ? `report-template.${structure}.${style}.v1`
      : `report-template.${structure}.default.${style}.v1`,
    structure,
    requiredPageCount: structure === "one-page-summary" ? 1 : 2,
    pdf: `${basename}-${suffix}.v1.pdf`,
    html: `${basename}.html`,
    styleCss: `style-${suffix}.css`,
  };
}

async function loadTemplateAssets(template: ReturnType<typeof resolveTemplate>): Promise<TemplateAsset[]> {
  const sourceFiles = [
    { path: "template/reference.pdf", sourcePath: `${TEMPLATE_PDF_DIRECTORY}/${template.pdf}`, role: "reference-pdf", mediaType: "application/pdf" },
    { path: "template/source/structure.html", sourcePath: `${TEMPLATE_SOURCE_DIRECTORY}/${template.html}`, role: "editable-template-html", mediaType: "text/html; charset=utf-8" },
    { path: "template/source/common.css", sourcePath: `${TEMPLATE_SOURCE_DIRECTORY}/common.css`, role: "editable-template-common-css", mediaType: "text/css; charset=utf-8" },
    { path: "template/source/style.css", sourcePath: `${TEMPLATE_SOURCE_DIRECTORY}/${template.styleCss}`, role: "editable-template-style-css", mediaType: "text/css; charset=utf-8" },
    { path: "template/source/fictional-fixture.json", sourcePath: `${TEMPLATE_SOURCE_DIRECTORY}/fictional-fixture.json`, role: "fictional-template-data-fixture", mediaType: "application/json; charset=utf-8" },
  ];
  try {
    return await Promise.all(sourceFiles.map(async (file) => {
      const bytes = new Uint8Array(await readFile(resolve(process.cwd(), "public/report-reference-templates", file.sourcePath.slice("documentation/features/reports/reference-templates/".length))));
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_REPORT_AI_TEMPLATE_ASSET_BYTES) throw new ReportAiPackageAssetUnavailableError();
      return {
        ...file,
        bytes,
        provenance: [file.sourcePath, REPORT_AI_TEMPLATE_VERSION],
        limitations: file.role === "fictional-template-data-fixture"
          ? ["Données entièrement fictives; ne pas citer comme résultat réel."]
          : file.role === "reference-pdf"
            ? ["Référence de composition fictive, distincte du rapport final généré."]
            : [],
      };
    }));
  } catch (error) {
    if (error instanceof ReportAiPackageAssetUnavailableError) throw error;
    throw new ReportAiPackageAssetUnavailableError();
  }
}

function resolveOmissions(input: ReportGenerationHistoryInput): PackageOmission[] {
  const chapters = new Set((input.payload.data.chapters ?? []).flatMap((chapter) => typeof chapter?.id === "string" ? [chapter.id] : []));
  const omissions: PackageOmission[] = [];
  if (input.modules.dataAndCartography && (chapters.has("cartographie-impact") || chapters.has("details-spatiaux"))) {
    omissions.push({ role: "map", status: "OMITTED", reason: "geometry-or-basemap-rights-unverified" });
  }
  if (input.modules.dataAndCartography && input.payload.snapshotMetadata?.filters?.photographicEvidence === "with") {
    omissions.push({ role: "photos", status: "OMITTED", reason: "reuse-rights-and-source-provenance-unverified" });
  }
  return omissions;
}

function checkPaths(paths: string[]): void {
  if (paths.length > MAX_REPORT_AI_PACKAGE_FILES || paths.some((path) => !isSafeReportPackagePath(path))) {
    throw new ReportAiPackageLimitError("Le paquet contient trop de fichiers ou un chemin non sûr.");
  }
  const normalized = paths.map((path) => path.normalize("NFC").toLocaleLowerCase("en-US"));
  if (new Set(normalized).size !== normalized.length) throw new ReportAiPackageLimitError("Le paquet contient des chemins en collision.");
}

type ReportAiPackageAsset = {
  path: string;
  role: string;
  version: number;
  mediaType: string;
  bytes: Uint8Array;
  provenance: string[];
  limitations: string[];
};

type ReportPackageTemplate = NonNullable<ReportAiPackageSummary["template"]>;

function buildCompositionPlan(selectedParts: string[], template: ReportPackageTemplate, modules: ReportGenerationHistoryInput["modules"]) {
  return {
    selectedParts,
    modules: { ...modules },
    requiredPages: Array.from({ length: template.requiredPageCount }, (_, index) => {
      const page = index + 1;
      const pageParts = page === 1
        ? ["synthese-executive", "perimetre-rapport", "resultats-terrain", "communaute-mobilisation"]
        : ["cartographie-impact", "contexte-local", "indicateurs-environnementaux", "methodologie-fiabilite", "gouvernance-transparence", "sources-et-limites", "details-spatiaux", "tendance-mensuelle-detaillee", "actions-mises-en-avant", "glossaire-simplifie", "annexes"];
      return {
        page,
        status: "REQUIRED",
        role: page === 1 ? "opening-and-selected-summary" : "selected-details-and-methods",
        includedPartIds: selectedParts.filter((partId) => pageParts.includes(partId)),
        modules: { ...modules },
      };
    }),
    estimatedAdditionalPages: null,
    estimatedAdditionalPagesStatus: "NOT_ESTIMATED_EXTERNAL_COMPOSITION",
    limitation: "The external AI may add pages; no exact final pagination is guaranteed.",
  };
}

function buildManifest(params: {
  input: ReportGenerationHistoryInput;
  presentation: ReportAiPresentation;
  selectedParts: string[];
  template: ReportPackageTemplate;
  omissions: PackageOmission[];
  assets: ReportAiPackageAsset[];
  generatedAt: string | null;
}) {
  const { input, presentation, selectedParts, template, omissions, assets, generatedAt } = params;
  return {
    schema: "cleanmymap.report-package-manifest",
    manifestVersion: REPORT_AI_PACKAGE_MANIFEST_VERSION,
    packageStatus: omissions.length > 0 ? "PARTIAL" : "READY",
    generatedAt,
    briefSchemaVersion: REPORT_AI_BRIEF_SCHEMA_VERSION,
    template,
    compositionPlan: buildCompositionPlan(selectedParts, template, input.modules),
    selection: {
      scopeKind: input.scopeKind,
      modules: { ...input.modules },
      detailLevel: input.detailLevel,
      presentationMode: presentation.mode,
      language: presentation.locale,
      visualStyle: presentation.style,
      period: input.payload.snapshotMetadata?.period ?? null,
      filters: input.payload.snapshotMetadata?.filters ?? null,
    },
    files: [
      { path: "manifest.json", role: "package-manifest", version: REPORT_AI_PACKAGE_MANIFEST_VERSION, mediaType: "application/json; charset=utf-8", sizeBytes: 0, sha256: null, status: "AVAILABLE", provenance: ["server.report_generation"], limitations: ["Self-digest omitted to avoid a recursive hash."] },
      ...assets.map((asset) => ({ path: asset.path, role: asset.role, version: asset.version, mediaType: asset.mediaType, sizeBytes: asset.bytes.byteLength, sha256: sha256(asset.bytes), status: "AVAILABLE", provenance: asset.provenance, limitations: asset.limitations })),
    ],
    omissions,
    limits: {
      maxPackageBytes: MAX_REPORT_AI_PACKAGE_BYTES,
      maxUncompressedBytes: MAX_REPORT_AI_PACKAGE_BYTES,
      maxWorkingBytes: MAX_REPORT_AI_PACKAGE_WORKING_BYTES,
      maxTemplateAssetBytes: MAX_REPORT_AI_TEMPLATE_ASSET_BYTES,
      maxCsvBytes: MAX_REPORT_AI_CSV_BYTES,
      maxFileCount: MAX_REPORT_AI_PACKAGE_FILES,
      maxCsvRows: MAX_REPORT_AI_PACKAGE_ROWS,
      compression: "lossless-deflate",
    },
  };
}

function serializeManifest(manifest: ReturnType<typeof buildManifest>): Uint8Array {
  const manifestFile = manifest.files[0];
  if (!manifestFile) throw new ReportAiPackageLimitError("Le manifeste ne contient pas son entrée obligatoire.");
  let manifestText = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    const measuredSize = strToU8(manifestText).byteLength;
    if (manifestFile.sizeBytes === measuredSize) break;
    manifestFile.sizeBytes = measuredSize;
  }
  manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestBytes = strToU8(manifestText);
  if (manifestFile.sizeBytes !== manifestBytes.byteLength) throw new ReportAiPackageLimitError("La taille du manifeste n'est pas stable.");
  return manifestBytes;
}

function verifyArchive(archive: Uint8Array, allFiles: Array<{ path: string; bytes: Uint8Array }>): void {
  let verifiedArchive: Record<string, Uint8Array>;
  try {
    verifiedArchive = unzipSync(archive);
  } catch {
    throw new ReportAiPackageLimitError("L’archive ZIP générée n’est pas lisible.");
  }
  const verifiedPaths = Object.keys(verifiedArchive);
  checkPaths(verifiedPaths);
  const hasInvalidFile = verifiedPaths.some((path) => {
    const expected = allFiles.find((file) => file.path === path);
    const actual = verifiedArchive[path];
    return !expected || !actual || expected.bytes.byteLength !== actual.byteLength || sha256(expected.bytes) !== sha256(actual);
  });
  if (verifiedPaths.length !== allFiles.length || hasInvalidFile) {
    throw new ReportAiPackageLimitError("L’intégrité ou le contenu du ZIP généré ne correspond pas au manifeste.");
  }
}

function serializeVerifiedArchive(manifest: ReturnType<typeof buildManifest>, assets: ReportAiPackageAsset[]): Uint8Array {
  const manifestBytes = serializeManifest(manifest);
  const allFiles = [{ path: "manifest.json", bytes: manifestBytes }, ...assets.map((asset) => ({ path: asset.path, bytes: asset.bytes }))];
  const uncompressedSize = allFiles.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (uncompressedSize > MAX_REPORT_AI_PACKAGE_BYTES) throw new ReportAiPackageLimitError("Le contenu non compressé dépasse 1 Mio.");
  const estimatedWorkingBytes = uncompressedSize * 4 + allFiles.length * 1024;
  if (estimatedWorkingBytes > MAX_REPORT_AI_PACKAGE_WORKING_BYTES) throw new ReportAiPackageLimitError("La mémoire estimée du paquet dépasse 5 Mio.");
  const archive = zipSync(Object.fromEntries(allFiles.map((file) => [file.path, file.bytes])), { level: 6 });
  if (archive.byteLength > MAX_REPORT_AI_PACKAGE_BYTES) throw new ReportAiPackageLimitError("Le ZIP dépasse 1 Mio.");
  verifyArchive(archive, allFiles);
  return archive;
}

function buildMarkdownOnlyResult(
  input: ReportGenerationHistoryInput,
  requestedPresentation: Partial<ReportAiPresentation> | undefined,
  ownerContext: ReportAiOwnerContext | undefined,
  omissions: PackageOmission[],
): ReportAiPackageResult {
  const markdown = buildAiMarkdownExport(input, requestedPresentation, ownerContext, {
    container: "markdown", manifestVersion: null, attachments: [], omissions,
  });
  const markdownBytes = strToU8(markdown);
  if (markdownBytes.byteLength > MAX_AI_MARKDOWN_EXPORT_BYTES) throw new ReportAiPackageLimitError("Le Markdown dépasse 1 Mio.");
  return {
    kind: "markdown",
    filename: input.scopeKind === "single_action" ? "cleanmymap-rapport-ia-action.md" : "cleanmymap-multi-action-rapport-ia.md",
    mediaType: "text/markdown; charset=utf-8",
    bytes: markdownBytes,
  };
}

function prepareReportPackage(
  input: ReportGenerationHistoryInput,
  requestedPresentation?: Partial<ReportAiPresentation>,
) {
  const presentation = resolveReportAiPresentation({
    requested: requestedPresentation,
    legacyDetailLevel: input.detailLevel,
    legacyTheme: input.theme,
  });
  const omissions = resolveOmissions(input);
  const csvRows = input.modules.detailedFiles && presentation.mode !== "one_page" ? buildCsvRows(input) : [];
  if (input.modules.detailedFiles && presentation.mode === "one_page") {
    omissions.push({ role: "csv", status: "OMITTED", reason: "one-page-summary-only" });
  } else if (input.modules.detailedFiles && csvRows.length === 0) {
    omissions.push({ role: "csv", status: "OMITTED", reason: "authorized-chart-data-unavailable" });
  }
  if (csvRows.length > MAX_REPORT_AI_PACKAGE_ROWS) throw new ReportAiPackageLimitError("Le CSV dépasse 100 lignes de données.");
  if (estimatedCsvBytes(csvRows) > MAX_REPORT_AI_CSV_BYTES) throw new ReportAiPackageLimitError("Le CSV dépasse 256 Kio.");

  const selectedParts = presentation.mode === "one_page"
    ? []
    : [...new Set(selectReportCompositionParts(input.payload.data.chapters ?? [], input.modules)
      .flatMap((chapter) => typeof chapter.id === "string" ? [chapter.id] : []))];
  return {
    presentation,
    omissions,
    csvRows,
    selectedParts,
    templateNeeded: selectedParts.length > 0 || (presentation.mode === "one_page" && Object.values(input.modules).some(Boolean)),
  };
}

export async function buildReportAiPackage(
  input: ReportGenerationHistoryInput,
  requestedPresentation?: Partial<ReportAiPresentation>,
  ownerContext?: ReportAiOwnerContext,
): Promise<ReportAiPackageResult> {
  const { presentation, omissions, csvRows, selectedParts, templateNeeded } = prepareReportPackage(input, requestedPresentation);
  if (!templateNeeded && csvRows.length === 0) {
    return buildMarkdownOnlyResult(input, requestedPresentation, ownerContext, omissions);
  }

  const template = resolveTemplate(input, presentation.mode, presentation.style);
  const templateAssets = templateNeeded ? await loadTemplateAssets(template) : [];

  const csvBytes = csvRows.length > 0 ? strToU8(renderCsv(csvRows)) : null;
  const templatePlan = {
    id: template.id,
    version: REPORT_AI_TEMPLATE_VERSION,
    structure: template.structure,
    requiredPageCount: template.requiredPageCount,
    estimatedAdditionalPageCount: null,
    estimatedAdditionalPageCountStatus: "NOT_ESTIMATED_EXTERNAL_COMPOSITION" as const,
  };
  const attachments: ReportAiPackageSummary["attachments"] = [
    ...templateAssets.map((asset) => ({ path: asset.path, role: asset.role, version: 1, status: "AVAILABLE" as const })),
    ...(csvBytes ? [{ path: "pieces/donnees-agregees.csv", role: "authorized-chart-table-data", version: 1, status: "AVAILABLE" as const }] : []),
  ];
  const summary: ReportAiPackageSummary = {
    container: "zip",
    manifestVersion: REPORT_AI_PACKAGE_MANIFEST_VERSION,
    attachments,
    omissions,
    template: templatePlan,
  };
  const markdown = buildAiMarkdownExport(input, requestedPresentation, ownerContext, summary);
  const markdownBytes = strToU8(markdown);
  if (markdownBytes.byteLength > MAX_AI_MARKDOWN_EXPORT_BYTES) throw new ReportAiPackageLimitError("Le Markdown dépasse 1 Mio.");

  const assets = [
    { path: "brief.md", role: "ai-writing-brief", version: REPORT_AI_BRIEF_SCHEMA_VERSION, mediaType: "text/markdown; charset=utf-8", bytes: markdownBytes, provenance: ["server.report_generation", "report.ai_projection"], limitations: [] as string[] },
    ...templateAssets.map((asset) => ({ ...asset, version: 1 })),
    ...(csvBytes ? [{ path: "pieces/donnees-agregees.csv", role: "authorized-chart-table-data", version: 1, mediaType: "text/csv; charset=utf-8", bytes: csvBytes, provenance: ["server.report_generation", "report.ai_projection"], limitations: ["Agrégats uniquement; lignes et identifiants d’action exclus.", "Les statuts et couvertures sont conservés; valeur vide = inconnue, zéro explicite reste 0."] }] : []),
  ];
  const packagePaths = ["manifest.json", ...assets.map((asset) => asset.path)];
  checkPaths(packagePaths);
  const generatedAt = ownerContext?.generatedAt.value ?? input.payload.data.generatedAt;
  const generatedAtSafe = typeof generatedAt === "string" && Number.isFinite(Date.parse(generatedAt)) ? generatedAt : null;
  const manifest = buildManifest({ input, presentation, selectedParts, template: templatePlan, omissions, assets, generatedAt: generatedAtSafe });
  const archive = serializeVerifiedArchive(manifest, assets);
  return { kind: "zip", filename: "cleanmymap-rapport-ia.zip", mediaType: "application/zip", bytes: archive };
}
