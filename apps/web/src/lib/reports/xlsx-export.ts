import { zipSync } from "fflate";

type XlsxCell = string | number | null;
export type XlsxSheet = { name: string; rows: XlsxCell[][] };

// Keep generated workbooks bounded before building worksheet XML or ZIP buffers.
const MAX_XLSX_SHEETS = 20;
const MAX_XLSX_ROWS_PER_SHEET = 100_000;
const MAX_XLSX_COLUMNS = 128;
const MAX_XLSX_TOTAL_CELLS = 250_000;
const MAX_XLSX_XML_BYTES = 25 * 1024 * 1024;

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function safeString(value: string): string {
  return /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function columnName(index: number): string {
  let value = index + 1;
  let result = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function cellXml(value: XlsxCell, reference: string, header: boolean): string {
  const style = header ? ' s="1"' : "";
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${reference}"${style} t="n"><v>${value}</v></c>`;
  if (value === null || value === "") return `<c r="${reference}"${style}/>`;
  return `<c r="${reference}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(safeString(String(value)))}</t></is></c>`;
}

function sheetXml(rows: XlsxCell[][]): string {
  const rowXml = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => cellXml(value, `${columnName(columnIndex)}${rowIndex + 1}`, rowIndex === 0)).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
}

export function buildXlsxWorkbook(sheets: XlsxSheet[]): Uint8Array {
  if (sheets.length < 1) throw new Error("An XLSX workbook needs one sheet.");
  if (sheets.length > MAX_XLSX_SHEETS) throw new Error("XLSX workbook exceeds the sheet limit.");
  let totalCells = 0;
  let estimatedXmlBytes = 0;
  for (const sheet of sheets) {
    if (sheet.rows.length > MAX_XLSX_ROWS_PER_SHEET) throw new Error("XLSX worksheet exceeds the row limit.");
    for (const row of sheet.rows) {
      if (row.length > MAX_XLSX_COLUMNS) throw new Error("XLSX worksheet exceeds the column limit.");
      totalCells += row.length;
      if (totalCells > MAX_XLSX_TOTAL_CELLS) throw new Error("XLSX workbook exceeds the cell limit.");
      for (const value of row) estimatedXmlBytes += typeof value === "string" ? value.length * 6 + 96 : 96;
      if (estimatedXmlBytes > MAX_XLSX_XML_BYTES) throw new Error("XLSX workbook exceeds the generated XML size limit.");
    }
  }
  const safeSheets = sheets.map((sheet, index) => ({ ...sheet, name: sheet.name.slice(0, 31) || `Feuille ${index + 1}` }));
  const workbookSheets = safeSheets.map((sheet, index) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("");
  const relationships = safeSheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("");
  const overrides = safeSheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides}</Types>`),
    "_rels/.rels": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Aptos"/></font><font><b/><sz val="11"/><name val="Aptos"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="0"/></cellXfs></styleSheet>`),
  };
  safeSheets.forEach((sheet, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = new TextEncoder().encode(sheetXml(sheet.rows)); });
  return zipSync(files, { level: 6 });
}

export function safeXlsxFilename(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-");

  let start = 0;
  while (start < normalized.length && normalized[start] === "-") start += 1;

  let end = normalized.length;
  while (end > start && normalized[end - 1] === "-") end -= 1;

  const filenamePart = normalized.slice(start, Math.min(end, start + 80));
  return `${filenamePart || "spogomi-evenement"}.xlsx`;
}
