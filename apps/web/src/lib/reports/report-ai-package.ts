import { strToU8, zipSync } from "fflate";
import type { ReportGenerationHistoryInput } from "@/lib/reports/report-generation-history-contract";
import type { ReportAiOwnerContext } from "@/lib/reports/report-ai-owner-context";
import {
  buildAiMarkdownExport,
  MAX_AI_MARKDOWN_EXPORT_BYTES,
  type ReportAiPackageSummary,
} from "@/lib/reports/ai-markdown-export";
import { resolveReportAiPresentation, type ReportAiPresentation } from "@/lib/reports/report-ai-presentation";

export const REPORT_AI_PACKAGE_MANIFEST_VERSION = 1 as const;
export const MAX_REPORT_AI_PACKAGE_BYTES = 1024 * 1024;
export const MAX_REPORT_AI_PACKAGE_FILES = 16;
export const MAX_REPORT_AI_PACKAGE_ROWS = 100;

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

export function isSafeReportPackagePath(path: string): boolean {
  if (!path || path !== path.normalize("NFC") || path.includes("\\") || path.includes("\0") || /%(?:2f|5c|2e)/i.test(path)) return false;
  if (path.startsWith("/") || path.startsWith("//") || /^[a-zA-Z]:/.test(path) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path)) return false;
  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || /[<>:"|?*\x00-\x1f]/.test(segment))) return false;
  if (segments.some((segment) => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment))) return false;
  return true;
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
      value: projection.wasteCategories.coveragePercent, unit: "percent", status: "DERIVED",
      coverageKnown: null, coverageTotal: null, provenance: ["public.actions.waste_breakdown"],
    });
  }
  return rows;
}

function renderCsv(rows: CsvRow[]): string {
  const columns: Array<keyof CsvRow> = ["role", "id", "label", "value", "unit", "status", "coverageKnown", "coverageTotal", "provenance"];
  const header = ["role", "id", "label", "value", "unit", "status", "coverage_known", "coverage_total", "provenance"].join(",");
  return [header, ...rows.map((row) => columns.map((column) => csvCell(column === "provenance" ? row.provenance.join("|") : row[column] as string | number | null)).join(","))].join("\n") + "\n";
}

function resolveOmissions(input: ReportGenerationHistoryInput, mode: "default" | "one_page"): PackageOmission[] {
  const chapters = new Set((input.payload.data.chapters ?? []).flatMap((chapter) => typeof chapter?.id === "string" ? [chapter.id] : []));
  const omissions: PackageOmission[] = [];
  if (mode === "default" && input.modules.dataAndCartography && (chapters.has("cartographie-impact") || chapters.has("details-spatiaux"))) {
    omissions.push({ role: "map", status: "OMITTED", reason: "geometry-or-basemap-rights-unverified" });
  }
  if (mode === "default" && input.modules.dataAndCartography && input.payload.snapshotMetadata?.filters?.photographicEvidence === "with") {
    omissions.push({ role: "photos", status: "OMITTED", reason: "reuse-rights-and-source-provenance-unverified" });
  }
  return omissions;
}

function markdownFilename(input: ReportGenerationHistoryInput): string {
  return input.scopeKind === "single_action"
    ? "cleanmymap-rapport-ia-action.md"
    : "cleanmymap-multi-action-rapport-ia.md";
}

function checkPaths(paths: string[]): void {
  if (paths.length > MAX_REPORT_AI_PACKAGE_FILES || paths.some((path) => !isSafeReportPackagePath(path))) {
    throw new ReportAiPackageLimitError("Le paquet contient trop de fichiers ou un chemin non sûr.");
  }
  const normalized = paths.map((path) => path.normalize("NFC").toLocaleLowerCase("en-US"));
  if (new Set(normalized).size !== normalized.length) throw new ReportAiPackageLimitError("Le paquet contient des chemins en collision.");
}

export function buildReportAiPackage(
  input: ReportGenerationHistoryInput,
  requestedPresentation?: Partial<ReportAiPresentation>,
  ownerContext?: ReportAiOwnerContext,
): ReportAiPackageResult {
  const presentation = resolveReportAiPresentation({
    requested: requestedPresentation,
    legacyDetailLevel: input.detailLevel,
    legacyTheme: input.theme,
  });
  const omissions = resolveOmissions(input, presentation.mode);
  const csvRows = input.modules.detailedFiles && presentation.mode !== "one_page" ? buildCsvRows(input) : [];
  if (input.modules.detailedFiles && presentation.mode === "one_page") {
    omissions.push({ role: "csv", status: "OMITTED", reason: "one-page-summary-only" });
  } else if (input.modules.detailedFiles && csvRows.length === 0) {
    omissions.push({ role: "csv", status: "OMITTED", reason: "authorized-chart-data-unavailable" });
  }
  if (csvRows.length > MAX_REPORT_AI_PACKAGE_ROWS) throw new ReportAiPackageLimitError("Le CSV dépasse 100 lignes de données.");

  const hasCsv = csvRows.length > 0;
  const summary: ReportAiPackageSummary = {
    container: hasCsv ? "zip" : "markdown",
    manifestVersion: hasCsv ? REPORT_AI_PACKAGE_MANIFEST_VERSION : null,
    attachments: hasCsv ? [{ path: "pieces/donnees-agregees.csv", role: "authorized-chart-table-data", version: 1, status: "AVAILABLE" }] : [],
    omissions,
  };
  const markdown = buildAiMarkdownExport(input, requestedPresentation, ownerContext, summary);
  const markdownBytes = strToU8(markdown);
  if (markdownBytes.byteLength > MAX_AI_MARKDOWN_EXPORT_BYTES) throw new ReportAiPackageLimitError("Le Markdown dépasse 1 Mio.");
  if (!hasCsv) return { kind: "markdown", filename: markdownFilename(input), mediaType: "text/markdown; charset=utf-8", bytes: markdownBytes };

  const csv = renderCsv(csvRows);
  const csvBytes = strToU8(csv);
  const generatedAt = ownerContext?.generatedAt.value ?? input.payload.data.generatedAt;
  const generatedAtSafe = typeof generatedAt === "string" && Number.isFinite(Date.parse(generatedAt)) ? generatedAt : null;
  const manifest = {
    schema: "cleanmymap.report-package-manifest",
    manifestVersion: REPORT_AI_PACKAGE_MANIFEST_VERSION,
    packageStatus: omissions.length > 0 ? "PARTIAL" : "READY",
    generatedAt: generatedAtSafe,
    briefSchemaVersion: 5,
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
      { path: "manifest.json", role: "package-manifest", version: REPORT_AI_PACKAGE_MANIFEST_VERSION, mediaType: "application/json; charset=utf-8", sizeBytes: 0, status: "AVAILABLE", provenance: ["server.report_generation"], limitations: ["Taille UTF-8 calculée sur le manifeste final."] },
      { path: "brief.md", role: "ai-writing-brief", version: 5, mediaType: "text/markdown; charset=utf-8", sizeBytes: markdownBytes.byteLength, status: "AVAILABLE", provenance: ["server.report_generation", "report.ai_projection"], limitations: [] },
      { path: "pieces/donnees-agregees.csv", role: "authorized-chart-table-data", version: 1, mediaType: "text/csv; charset=utf-8", sizeBytes: csvBytes.byteLength, status: "AVAILABLE", provenance: ["server.report_generation", "report.ai_projection"], limitations: ["Agrégats uniquement; lignes et identifiants d’action exclus.", "Les statuts et couvertures sont conservés; valeur vide = inconnue, zéro explicite reste 0."] },
    ],
    omissions,
    limits: { maxPackageBytes: MAX_REPORT_AI_PACKAGE_BYTES, maxFileCount: MAX_REPORT_AI_PACKAGE_FILES, maxCsvRows: MAX_REPORT_AI_PACKAGE_ROWS, compression: "lossless-deflate" },
  };
  let manifestText = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    const measuredSize = strToU8(manifestText).byteLength;
    if (manifest.files[0]!.sizeBytes === measuredSize) break;
    manifest.files[0]!.sizeBytes = measuredSize;
  }
  manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestBytes = strToU8(manifestText);
  if (manifest.files[0]!.sizeBytes !== manifestBytes.byteLength) throw new ReportAiPackageLimitError("La taille du manifeste n'est pas stable.");
  const files = ["manifest.json", "brief.md", "pieces/donnees-agregees.csv"];
  checkPaths(files);
  const uncompressedSize = manifestBytes.byteLength + markdownBytes.byteLength + csvBytes.byteLength;
  if (uncompressedSize > MAX_REPORT_AI_PACKAGE_BYTES) throw new ReportAiPackageLimitError("Le contenu non compressé dépasse 1 Mio.");
  const archive = zipSync({
    "manifest.json": manifestBytes,
    "brief.md": markdownBytes,
    "pieces/donnees-agregees.csv": csvBytes,
  }, { level: 6 });
  if (archive.byteLength > MAX_REPORT_AI_PACKAGE_BYTES) throw new ReportAiPackageLimitError("Le ZIP dépasse 1 Mio.");
  return { kind: "zip", filename: "cleanmymap-rapport-ia.zip", mediaType: "application/zip", bytes: archive };
}
