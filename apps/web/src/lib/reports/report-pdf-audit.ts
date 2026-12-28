import { strFromU8, Unzip, UnzipInflate, UnzipPassThrough, type UnzipFile } from "fflate";

export const REPORT_PDF_AUDIT_LIMITS = {
  pdfBytes: 10 * 1024 * 1024,
  sourceBytes: 1024 * 1024,
  pages: 200,
  extractedTextCharacters: 2 * 1024 * 1024,
  zipEntries: 16,
  zipExpandedBytes: 1024 * 1024,
} as const;

const ZIP_DECOMPRESSION_INPUT_CHUNK_BYTES = 256;

export type ReportPdfAuditStatus = "CONFORME" | "NON_CONFORME" | "NON_VERIFIABLE" | "NON_APPLICABLE";
export type ReportPdfAuditCheck = {
  id: string;
  label: string;
  status: ReportPdfAuditStatus;
  kind: "DETERMINISTE" | "HEURISTIQUE";
  severity: "critique" | "majeure" | "mineure" | null;
  expected: string | null;
  extracted: string | null;
};

export type ReportPdfAuditResult = {
  pageCount: number | null;
  checks: ReportPdfAuditCheck[];
  complete: false;
  warning: string;
};

function assertSize(file: File, maxBytes: number, label: string): void {
  if (file.size === 0 || file.size > maxBytes) throw new Error(`${label} vide ou au-delà de la limite autorisée.`);
}

function locateZipDirectory(view: DataView, bytesLength: number): { count: number; centralSize: number; centralOffset: number } {
  let eocd = -1;
  const floor = Math.max(0, bytesLength - 65_557);
  for (let offset = bytesLength - 22; offset >= floor; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0 || view.getUint16(eocd + 4, true) !== 0 || view.getUint16(eocd + 6, true) !== 0) {
    throw new Error("Archive ZIP malformée ou multi-disque non prise en charge.");
  }
  const count = view.getUint16(eocd + 10, true);
  const countOnDisk = view.getUint16(eocd + 8, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const commentLength = view.getUint16(eocd + 20, true);
  if (eocd + 22 + commentLength !== bytesLength || count < 1 || countOnDisk !== count || count > REPORT_PDF_AUDIT_LIMITS.zipEntries || centralOffset + centralSize !== eocd) {
    throw new Error("Inventaire ZIP au-delà des limites ou invalide.");
  }
  return { count, centralSize, centralOffset };
}

function readZipEntry(bytes: Uint8Array, view: DataView, offset: number): { name: string; expandedBytes: number; nextOffset: number } {
  if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) throw new Error("Entrée ZIP invalide.");
  const flags = view.getUint16(offset + 8, true);
  const method = view.getUint16(offset + 10, true);
  const compressedBytes = view.getUint32(offset + 20, true);
  const uncompressedBytes = view.getUint32(offset + 24, true);
  const nameLength = view.getUint16(offset + 28, true);
  const extraLength = view.getUint16(offset + 30, true);
  const commentLength = view.getUint16(offset + 32, true);
  const nameEnd = offset + 46 + nameLength;
  const nextOffset = nameEnd + extraLength + commentLength;
  if (nextOffset > bytes.byteLength || flags & 1 || (method !== 0 && method !== 8)) throw new Error("Chiffrement, compression ou structure ZIP non prise en charge.");
  const name = strFromU8(bytes.subarray(offset + 46, nameEnd));
  if (!/^(?!\.{1,2}(?:\/|$))(?!\/)(?!.*\/\.{1,2}(?:\/|$))(?!.*\/$)[A-Za-z0-9._/-]{1,240}$/.test(name)) throw new Error("Chemin de fichier ZIP non sûr.");
  if (compressedBytes > bytes.byteLength || uncompressedBytes > REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes) throw new Error("Entrée ZIP au-delà de la limite.");
  return { name, expandedBytes: uncompressedBytes, nextOffset };
}

function safeZipInventory(bytes: Uint8Array): { names: string[]; expandedBytes: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const directory = locateZipDirectory(view, bytes.byteLength);
  const names: string[] = [];
  let expandedBytes = 0;
  let offset = directory.centralOffset;
  for (let index = 0; index < directory.count; index += 1) {
    const entry = readZipEntry(bytes, view, offset);
    expandedBytes += entry.expandedBytes;
    if (expandedBytes > REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes) throw new Error("Archive ZIP décompressée au-delà de 1 Mio.");
    names.push(entry.name);
    offset = entry.nextOffset;
  }
  if (offset !== directory.centralOffset + directory.centralSize || new Set(names).size !== names.length) throw new Error("Inventaire ZIP incohérent ou chemins dupliqués.");
  return { names, expandedBytes };
}

function verifyZipFileMap(files: Record<string, Uint8Array>, names: string[]): void {
  if (Object.keys(files).length !== names.length || Object.entries(files).some(([name, content]) => !names.includes(name) || content.byteLength > REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes)) {
    throw new Error("Contenu ZIP décompressé incohérent ou au-delà des limites.");
  }
}

function joinChunks(chunks: readonly Uint8Array[], byteLength: number): Uint8Array {
  const result = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

type BoundedZipDecodeState = {
  expectedNames: Set<string>;
  seenNames: Set<string>;
  completedNames: Set<string>;
  files: Record<string, Uint8Array>;
  expandedBytes: number;
  failure: Error | null;
};

function captureZipFile(file: UnzipFile, state: BoundedZipDecodeState): void {
  if (state.failure) return;
  if (!state.expectedNames.has(file.name) || state.seenNames.has(file.name)) {
    state.failure = new Error("Noms de fichiers ZIP incohérents avec l’inventaire.");
    file.terminate();
    return;
  }
  state.seenNames.add(file.name);
  const chunks: Uint8Array[] = [];
  let fileByteLength = 0;
  file.ondata = (error, chunk, final) => {
    if (error) {
      state.failure = new Error(typeof error === "string" ? error : "Décompression ZIP impossible.");
      file.terminate();
      return;
    }
    state.expandedBytes += chunk.byteLength;
    if (state.expandedBytes > REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes) {
      state.failure = new Error("Archive ZIP décompressée au-delà de 1 Mio.");
      file.terminate();
      return;
    }
    if (chunk.byteLength > 0) {
      chunks.push(chunk);
      fileByteLength += chunk.byteLength;
    }
    if (final) {
      state.completedNames.add(file.name);
      state.files[file.name] = joinChunks(chunks, fileByteLength);
    }
  };
  try {
    file.start();
  } catch (error) {
    state.failure = error instanceof Error ? error : new Error("Décompression ZIP impossible.");
    file.terminate();
  }
}

function decodeZipFilesBounded(bytes: Uint8Array, names: string[]): Record<string, Uint8Array> {
  const state: BoundedZipDecodeState = {
    expectedNames: new Set(names),
    seenNames: new Set(),
    completedNames: new Set(),
    files: {},
    expandedBytes: 0,
    failure: null,
  };
  const unzipper = new Unzip((file) => captureZipFile(file, state));
  unzipper.register(UnzipPassThrough);
  unzipper.register(UnzipInflate);
  try {
    for (let offset = 0; offset < bytes.byteLength && !state.failure; offset += ZIP_DECOMPRESSION_INPUT_CHUNK_BYTES) {
      const end = Math.min(offset + ZIP_DECOMPRESSION_INPUT_CHUNK_BYTES, bytes.byteLength);
      unzipper.push(bytes.subarray(offset, end), end === bytes.byteLength);
    }
  } catch (error) {
    throw error instanceof Error ? error : new Error("Décompression ZIP impossible.");
  }
  if (state.failure) throw state.failure;
  if (state.seenNames.size !== state.expectedNames.size || state.completedNames.size !== state.expectedNames.size) {
    throw new Error("Décompression ZIP incomplète ou incohérente avec l’inventaire.");
  }
  return state.files;
}

async function verifyBriefHash(brief: Uint8Array, manifestBytes: Uint8Array): Promise<string> {
  const manifest: unknown = JSON.parse(strFromU8(manifestBytes));
  const inventoryRows = manifest && typeof manifest === "object" && "files" in manifest && Array.isArray(manifest.files) ? manifest.files : [];
  const briefRecord = inventoryRows.find((entry) => entry && typeof entry === "object" && "path" in entry && entry.path === "brief.md");
  if (!briefRecord || typeof briefRecord !== "object" || !("sha256" in briefRecord) || typeof briefRecord.sha256 !== "string") {
    throw new Error("Le manifeste ZIP ne permet pas de vérifier brief.md.");
  }
  const digestInput = new Uint8Array(brief.byteLength);
  digestInput.set(brief);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", digestInput.buffer));
  const actualHash = [...digest].map((part) => part.toString(16).padStart(2, "0")).join("");
  if (actualHash !== briefRecord.sha256) throw new Error("L’intégrité de brief.md ne correspond pas au manifeste ZIP.");
  return strFromU8(brief);
}

async function decodeZipPackage(file: File): Promise<string> {
  assertSize(file, REPORT_PDF_AUDIT_LIMITS.sourceBytes, "ZIP source");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const inventory = safeZipInventory(bytes);
  const files = decodeZipFilesBounded(bytes, inventory.names);
  verifyZipFileMap(files, inventory.names);
  const brief = files["brief.md"];
  const manifest = files["manifest.json"];
  if (!brief || !manifest) throw new Error("Paquet ZIP sans brief.md ou manifest.json.");
  return verifyBriefHash(brief, manifest);
}

async function decodePackage(file: File): Promise<string> {
  if (file.name.toLowerCase().endsWith(".zip") || file.type === "application/zip") return decodeZipPackage(file);
  assertSize(file, REPORT_PDF_AUDIT_LIMITS.sourceBytes, "Donnée de référence");
  return file.text();
}

function extractReferenceData(markdown: string): Record<string, unknown> {
  const match = /```json\s*([\s\S]*?)\s*```/i.exec(markdown);
  if (!match) throw new Error("Le brief ne contient pas de bloc JSON de référence pris en charge.");
  const value: unknown = JSON.parse(match[1]);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("La racine JSON de référence est invalide.");
  if ((value as Record<string, unknown>).schema !== "cleanmymap.ai-report-input") throw new Error("Schéma JSON de rapport non pris en charge.");
  return value as Record<string, unknown>;
}

function cleanText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function hasAdjacentValueUnit(text: string, value: string, unit: string): boolean {
  const escape = (token: string) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const valuePattern = escape(value).replace(/\s+/g, "[\\s\\u00a0\\u202f]+");
  const unitPattern = escape(unit).replace(/\s+/g, "[\\s\\u00a0\\u202f]+");
  return new RegExp(`(?<![\\p{L}\\d.,])${valuePattern}[\\s\\u00a0\\u202f]+${unitPattern}(?![\\p{L}\\d.,])`, "u").test(text);
}

function configurationFieldChecks(configuration: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck[] {
  return ["scopeKind", "language"].flatMap((key) => {
    const expected = configuration[key];
    if (typeof expected !== "string" || expected.length === 0) return [];
    const present = text.includes(cleanText(expected));
    return [{ id: `configuration.${key}`, label: `Périmètre / ${key}`, status: !hasText ? "NON_VERIFIABLE" : present ? "CONFORME" : "NON_VERIFIABLE", kind: "HEURISTIQUE", severity: null, expected, extracted: present ? expected : null } satisfies ReportPdfAuditCheck];
  });
}

function periodCheck(configuration: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck {
  const dates = collectIsoDates(configuration.period);
  if (dates.length === 0) return { id: "configuration.period", label: "Période", status: "NON_VERIFIABLE", kind: "HEURISTIQUE", severity: null, expected: null, extracted: null };
  const missing = dates.filter((date) => !text.includes(cleanText(date)));
  return { id: "configuration.period", label: "Période", status: !hasText ? "NON_VERIFIABLE" : missing.length === 0 ? "CONFORME" : "NON_CONFORME", kind: "HEURISTIQUE", severity: missing.length === 0 ? null : "majeure", expected: dates.join(" – "), extracted: missing.length === 0 ? dates.join(" – ") : null };
}

function configurationChecks(reference: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck[] {
  const configuration = reference.configuration && typeof reference.configuration === "object" ? reference.configuration as Record<string, unknown> : null;
  if (!configuration) return [];
  return [...configurationFieldChecks(configuration, text, hasText), periodCheck(configuration, text, hasText)];
}

function isAuditableMetric(item: unknown): item is Record<string, unknown> {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const metric = item as Record<string, unknown>;
  return typeof metric.id === "string" && typeof metric.value === "number" && Number.isFinite(metric.value)
    && typeof metric.unit === "string" && metric.status !== "UNKNOWN" && metric.status !== "NOT_APPLICABLE";
}

function metricCheck(metric: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck {
  const expected = `${metric.value} ${metric.unit}`;
  const numericCandidates = [
    String(metric.value),
    new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 8 }).format(metric.value as number),
    new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 }).format(metric.value as number),
  ].map(cleanText);
  const unit = cleanText(metric.unit as string);
  const present = numericCandidates.some((candidate) => hasAdjacentValueUnit(text, candidate, unit));
  return { id: `metric.${metric.id}`, label: `Valeur et unité : ${metric.id}`, status: !hasText ? "NON_VERIFIABLE" : present ? "CONFORME" : "NON_CONFORME", kind: "DETERMINISTE", severity: present ? null : "majeure", expected, extracted: present ? expected : null };
}

function metricChecks(reference: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck[] {
  const metrics = ["measurements", "participation", "analyses"].flatMap((key) => Array.isArray(reference[key]) ? reference[key] : []);
  return metrics.filter(isAuditableMetric).map((metric) => metricCheck(metric, text, hasText));
}

function chapterChecks(reference: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck[] {
  const chapters = Array.isArray(reference.chapters) ? reference.chapters : [];
  return chapters.flatMap((chapter) => {
    if (!chapter || typeof chapter !== "object" || Array.isArray(chapter)) return [];
    const title = (chapter as Record<string, unknown>).title;
    if (typeof title !== "string" || title.length === 0) return [];
    const present = text.includes(cleanText(title));
    return [{ id: `part.${title}`, label: `Partie attendue : ${title}`, status: !hasText ? "NON_VERIFIABLE" : present ? "CONFORME" : "NON_CONFORME", kind: "HEURISTIQUE", severity: present ? null : "majeure", expected: title, extracted: present ? title : null } satisfies ReportPdfAuditCheck];
  });
}

function methodologyChecks(reference: Record<string, unknown>, text: string, hasText: boolean): ReportPdfAuditCheck[] {
  const methodology = reference.methodology && typeof reference.methodology === "object" ? reference.methodology as Record<string, unknown> : null;
  return ["proxyVersion", "qualityRulesVersion"].flatMap((key) => {
    const expected = methodology?.[key];
    if (typeof expected !== "string" || expected.length === 0) return [];
    const present = text.includes(cleanText(expected));
    return [{ id: `methodology.${key}`, label: `Mention méthodologique : ${key}`, status: !hasText ? "NON_VERIFIABLE" : present ? "CONFORME" : "NON_CONFORME", kind: "HEURISTIQUE", severity: present ? null : "mineure", expected, extracted: present ? expected : null } satisfies ReportPdfAuditCheck];
  });
}

function sourceChecks(reference: Record<string, unknown>, extractedText: string): ReportPdfAuditCheck[] {
  const text = cleanText(extractedText);
  const hasExtractedText = text.length > 0;
  return [
    ...configurationChecks(reference, text, hasExtractedText),
    ...chapterChecks(reference, text, hasExtractedText),
    ...metricChecks(reference, text, hasExtractedText),
    { id: "report.parties", label: "Parties organisatrices", status: "NON_VERIFIABLE", kind: "HEURISTIQUE", severity: null, expected: null, extracted: null },
    { id: "report.provenance", label: "Sources et provenance", status: "NON_VERIFIABLE", kind: "HEURISTIQUE", severity: null, expected: null, extracted: null },
    { id: "report.statuses", label: "Distinction observé / calculé / proxy", status: "NON_VERIFIABLE", kind: "HEURISTIQUE", severity: null, expected: null, extracted: null },
    ...methodologyChecks(reference, text, hasExtractedText),
  ];
}

function collectIsoDates(value: unknown): string[] {
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}$/.test(value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(collectIsoDates);
  if (value && typeof value === "object") return Object.values(value).flatMap(collectIsoDates);
  return [];
}

async function extractPdfText(file: File): Promise<{ text: string; pageCount: number }> {
  assertSize(file, REPORT_PDF_AUDIT_LIMITS.pdfBytes, "PDF");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Le fichier sélectionné ne porte pas un en-tête PDF valide.");
  let task: (() => Promise<void>) | null = null;
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const loadingTask = pdfjs.getDocument({ data: bytes, useWorkerFetch: false, stopAtErrors: true });
    task = () => loadingTask.destroy();
    const document = await loadingTask.promise;
    if (document.numPages < 1 || document.numPages > REPORT_PDF_AUDIT_LIMITS.pages) throw new Error("PDF au-delà de la limite de 200 pages.");
    const pages: string[] = [];
    let length = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines = content.items.flatMap((item) => item && typeof item === "object" && "str" in item && typeof item.str === "string" ? [item.str] : []);
      length += lines.reduce((sum, line) => sum + line.length + 1, 0);
      if (length > REPORT_PDF_AUDIT_LIMITS.extractedTextCharacters) throw new Error("Texte extrait du PDF au-delà de 2 Mio.");
      pages.push(lines.join(" "));
    }
    return { text: pages.join("\n"), pageCount: document.numPages };
  } finally {
    if (task) await task();
  }
}

export async function auditReportPdf(pdfFile: File, sourceFile: File): Promise<ReportPdfAuditResult> {
  const markdown = await decodePackage(sourceFile);
  const reference = extractReferenceData(markdown);
  const { text, pageCount } = await extractPdfText(pdfFile);
  const checks = sourceChecks(reference, text);
  checks.push({ id: "pdf.pages", label: "Nombre de pages", status: "NON_APPLICABLE", kind: "DETERMINISTE", severity: null, expected: null, extracted: String(pageCount) });
  checks.push({ id: "pdf.graphics", label: "Présence des éléments graphiques", status: "NON_VERIFIABLE", kind: "HEURISTIQUE", severity: null, expected: null, extracted: null });
  if (text.trim().length === 0) checks.push({ id: "pdf.text", label: "Extraction du texte", status: "NON_VERIFIABLE", kind: "DETERMINISTE", severity: null, expected: "Texte extractible", extracted: null });
  return { pageCount, checks, complete: false, warning: "Contrôle partiel : le texte peut être réordonné, masqué ou présent sous forme d’image. Ce résultat n’est ni une certification scientifique ni une garantie d’absence d’hallucinations." };
}
