import * as XLSX from "xlsx";
import { strFromU8, Unzip, UnzipInflate, UnzipPassThrough, type UnzipFile } from "fflate";
import type { SpogomiImportFormat } from "../types";

const MAX_ROWS = 10_000;
const MAX_HEADER_SCAN_ROWS = 60;
const MAX_EXPANDED_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_WORKBOOK_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_ARCHIVE_EXPANSION_RATIO = 100;
const MAX_WORKBOOK_SHEETS = 20;
const MAX_WORKBOOK_COLUMNS = 64;
const MAX_WORKBOOK_CELLS = (MAX_ROWS + MAX_HEADER_SCAN_ROWS + 2) * MAX_WORKBOOK_COLUMNS;

export function normalizeValue(value: unknown): string {
  const withoutNullCharacters = Array.from(String(value ?? ""))
    .filter((character) => character.codePointAt(0) !== 0)
    .join("");
  return withoutNullCharacters.trim().replace(/\s+/g, " ");
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function readLittleEndian16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readLittleEndian32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function assertArchiveMetadataSafe(bytes: Uint8Array): void {
  const minimumEndOfCentralDirectoryLength = 22;
  const maximumCommentLength = 0xffff;
  const searchStart = Math.max(0, bytes.length - minimumEndOfCentralDirectoryLength - maximumCommentLength);
  let endOfCentralDirectory = -1;
  for (let offset = bytes.length - minimumEndOfCentralDirectoryLength; offset >= searchStart; offset -= 1) {
    if (readLittleEndian32(bytes, offset) === 0x06054b50) {
      endOfCentralDirectory = offset;
      break;
    }
  }
  if (endOfCentralDirectory < 0) throw new Error("Classeur invalide ou archive corrompue.");
  const entryCount = readLittleEndian16(bytes, endOfCentralDirectory + 10);
  const centralDirectorySize = readLittleEndian32(bytes, endOfCentralDirectory + 12);
  const centralDirectoryOffset = readLittleEndian32(bytes, endOfCentralDirectory + 16);
  if (entryCount > 100 || centralDirectorySize > bytes.length || centralDirectoryOffset > bytes.length || centralDirectoryOffset + centralDirectorySize > bytes.length) {
    throw new Error("Classeur refusé : archive trop volumineuse ou structure ZIP non supportée.");
  }
  let cursor = centralDirectoryOffset;
  let expandedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > bytes.length || readLittleEndian32(bytes, cursor) !== 0x02014b50) throw new Error("Classeur invalide ou archive corrompue.");
    const compressedSize = readLittleEndian32(bytes, cursor + 20);
    const uncompressedSize = readLittleEndian32(bytes, cursor + 24);
    const nameLength = readLittleEndian16(bytes, cursor + 28);
    const extraLength = readLittleEndian16(bytes, cursor + 30);
    const commentLength = readLittleEndian16(bytes, cursor + 32);
    if (uncompressedSize > MAX_EXPANDED_ARCHIVE_BYTES || compressedSize > bytes.length) throw new Error("Classeur refusé : archive trop volumineuse après décompression.");
    expandedBytes += uncompressedSize;
    if (expandedBytes > MAX_EXPANDED_ARCHIVE_BYTES) throw new Error("Classeur refusé : archive trop volumineuse après décompression.");
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor > centralDirectoryOffset + centralDirectorySize) throw new Error("Classeur invalide ou archive corrompue.");
}

type ArchiveScanState = {
  entries: number;
  expandedBytes: number;
  workbookSheets: number;
  worksheetCells: number;
  error: Error | null;
};

function inspectWorksheetCells(content: string, previousTailLength: number, state: ArchiveScanState): boolean {
  const cells = content.matchAll(/<c\b[^>]*\br=["']([A-Z]+)(\d+)["'][^>]*>/gi);
  for (const match of cells) {
    if ((match.index ?? 0) < previousTailLength) continue;
    state.worksheetCells += 1;
    const column = XLSX.utils.decode_col(match[1].toUpperCase()) + 1;
    const row = Number(match[2]);
    if (column > MAX_WORKBOOK_COLUMNS || row > MAX_ROWS + MAX_HEADER_SCAN_ROWS + 2 || state.worksheetCells > MAX_WORKBOOK_CELLS) return false;
  }
  return true;
}

function inspectWorksheetDimension(content: string): boolean {
  const dimension = /<dimension\b[^>]*\bref=["']([^"']+)["'][^>]*>/i.exec(content);
  if (!dimension) return true;
  try {
    const range = XLSX.utils.decode_range(dimension[1]);
    return range.e.c < MAX_WORKBOOK_COLUMNS && range.e.r < MAX_ROWS + MAX_HEADER_SCAN_ROWS + 2;
  } catch {
    return false;
  }
}

function inspectArchiveXml(name: string, chunk: Uint8Array, tail: string, state: ArchiveScanState): string | null {
  const previousTailLength = tail.length;
  const content = tail + strFromU8(chunk);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(content)) {
    state.error = new Error("Classeur refusé : déclaration XML interdite.");
    return null;
  }
  if (/xl\/workbook\.xml$/i.test(name)) {
    for (const match of content.matchAll(/<sheet\b/gi)) {
      if ((match.index ?? 0) >= previousTailLength) state.workbookSheets += 1;
    }
    if (state.workbookSheets > MAX_WORKBOOK_SHEETS) {
      state.error = new Error("Classeur refusé : trop de feuilles.");
      return null;
    }
  }
  if (/xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
    if (!inspectWorksheetDimension(content) || !inspectWorksheetCells(content, previousTailLength, state)) {
      state.error = new Error("Classeur refusé : dimensions ou nombre de cellules hors limites.");
      return null;
    }
  }
  return content.slice(-512);
}

function streamArchiveFile(file: UnzipFile, bytes: Uint8Array, state: ArchiveScanState): void {
  if (/vbaProject\.bin|\b(activeX|embeddings|macros)\b/i.test(file.name)) throw new Error("Classeur refusé : macros ou contenu actif détecté.");
  let tail = "";
  let actualEntryBytes = 0;
  file.ondata = (error, chunk) => {
    if (error) { state.error = new Error("Classeur invalide ou archive corrompue."); return; }
    actualEntryBytes += chunk.byteLength;
    state.expandedBytes += chunk.byteLength;
    const ratioExceeded = file.size !== undefined && file.size > 0 && actualEntryBytes / file.size > MAX_ARCHIVE_EXPANSION_RATIO;
    if (state.expandedBytes > MAX_EXPANDED_ARCHIVE_BYTES || state.expandedBytes > bytes.byteLength * MAX_ARCHIVE_EXPANSION_RATIO || ratioExceeded) {
      state.error = new Error("Classeur refusé : archive trop volumineuse après décompression.");
      file.terminate();
      return;
    }
    if (/\.(?:xml|rels)$/i.test(file.name) && chunk.byteLength) {
      const nextTail = inspectArchiveXml(file.name, chunk, tail, state);
      if (nextTail === null) {
        state.error ??= new Error("Classeur refusé : contenu de feuille hors limites.");
        file.terminate();
        return;
      }
      tail = nextTail;
    }
  };
  file.start();
}

export function assertArchiveSafe(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_WORKBOOK_INPUT_BYTES) throw new Error("Classeur refusé : fichier source trop volumineux.");
  assertArchiveMetadataSafe(bytes);
  const state: ArchiveScanState = { entries: 0, expandedBytes: 0, workbookSheets: 0, worksheetCells: 0, error: null };
  const archive = new Unzip((file) => {
    state.entries += 1;
    if (state.entries > 100) throw new Error("Classeur refusé : trop d’entrées dans l’archive.");
    streamArchiveFile(file, bytes, state);
  });
  archive.register(UnzipInflate);
  archive.register(UnzipPassThrough);
  try {
    archive.push(bytes, true);
  } catch {
    if (state.error) throw state.error;
    throw new Error("Classeur invalide ou archive corrompue.");
  }
  if (state.error) throw state.error;
}

function assertBinaryWorkbookSafe(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_WORKBOOK_INPUT_BYTES) throw new Error("Classeur refusé : fichier source trop volumineux.");
  const markerText = new TextDecoder("windows-1252").decode(bytes);
  if (/vba[_\s-]?project|visual basic|activex|macro module/i.test(markerText)) throw new Error("Classeur refusé : macros ou contenu actif détecté.");
}

function sheetRows(sheet: XLSX.WorkSheet): string[][] {
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true })
    .map((row) => (Array.isArray(row) ? row.map(normalizeValue) : []));
}

function isAmbiguousNumericCell(cell: XLSX.CellObject): boolean {
  if (cell.t !== "n" || typeof cell.v !== "number") return false;
  return !Number.isSafeInteger(cell.v) || /e[+-]?\d+/i.test(String(cell.w ?? cell.v));
}

function inspectCell(address: string, cell: unknown, rows: string[][], formulaRows: Set<number>): void {
  if (address.startsWith("!") || !cell || typeof cell !== "object") return;
  const typed = cell as XLSX.CellObject;
  const addressParts = splitCellAddress(address);
  if (!addressParts) return;
  if (typed.f || typed.l) formulaRows.add(addressParts.rowNumber);
  if (!isAmbiguousNumericCell(typed)) return;
  const rowNumber = addressParts.rowNumber;
  if (rowNumber <= 0 || !rows[rowNumber - 1]) return;
  const column = XLSX.utils.decode_col(addressParts.column);
  rows[rowNumber - 1][column] = `__AMBIGUOUS_NUMERIC_ID__${String(typed.w ?? typed.v)}`;
}

function splitCellAddress(address: string): { column: string; rowNumber: number } | null {
  let split = address.length;
  while (split > 0 && address.charCodeAt(split - 1) >= 48 && address.charCodeAt(split - 1) <= 57) split -= 1;
  if (split === address.length || split === 0) return null;
  const rowNumber = Number(address.slice(split));
  return Number.isSafeInteger(rowNumber) ? { column: address.slice(0, split), rowNumber } : null;
}

function inspectSheetCells(sheet: XLSX.WorkSheet, rows: string[][]): number[] {
  const formulaRows = new Set<number>();
  for (const [address, cell] of Object.entries(sheet)) {
    inspectCell(address, cell, rows, formulaRows);
  }
  return [...formulaRows];
}

function workbookSheet(sheet: XLSX.WorkSheet): { rows: string[][]; formulaRows: number[] } {
  const rows = sheetRows(sheet);
  const formulaRows = inspectSheetCells(sheet, rows);
  if (formulaRows.length) throw new Error("Classeur refusé : les formules ou liens actifs doivent être supprimés avant l’import.");
  return { rows, formulaRows };
}

function looksLikeZipArchive(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  return (bytes[2] === 0x03 && bytes[3] === 0x04)
    || (bytes[2] === 0x05 && bytes[3] === 0x06)
    || (bytes[2] === 0x07 && bytes[3] === 0x08);
}

export function workbookRows(bytes: Uint8Array, format: SpogomiImportFormat): { sheets: Array<{ name: string; rows: string[][]; formulaRows: number[] }>; encoding: "binary" } {
  if (bytes.byteLength > MAX_WORKBOOK_INPUT_BYTES) throw new Error("Classeur refusé : fichier source trop volumineux.");
  if (format === "xlsx" || format === "ods" || looksLikeZipArchive(bytes)) assertArchiveSafe(bytes);
  assertBinaryWorkbookSafe(bytes);
  const workbook = XLSX.read(bytes, { type: "array", dense: false, cellText: true, cellNF: true, cellDates: false, bookVBA: false, sheetRows: MAX_ROWS + MAX_HEADER_SCAN_ROWS + 2, WTF: true });
  if (workbook.SheetNames.length > MAX_WORKBOOK_SHEETS) throw new Error("Classeur refusé : trop de feuilles.");
  let totalCells = 0;
  const sheets = workbook.SheetNames.map((name) => {
    const source = workbook.Sheets[name];
    const cells = Object.keys(source).filter((address) => !address.startsWith("!") && /^[A-Z]+[0-9]+$/i.test(address));
    totalCells += cells.length;
    if (totalCells > MAX_WORKBOOK_CELLS) throw new Error("Classeur refusé : trop de cellules.");
    const range = source["!ref"] ? XLSX.utils.decode_range(source["!ref"]) : null;
    if (range && (range.e.c + 1 > MAX_WORKBOOK_COLUMNS || range.e.r + 1 > MAX_ROWS + MAX_HEADER_SCAN_ROWS + 2)) {
      throw new Error("Classeur refusé : dimensions de feuille hors limites.");
    }
    return { ...workbookSheet(source), name };
  });
  return { sheets, encoding: "binary" };
}
