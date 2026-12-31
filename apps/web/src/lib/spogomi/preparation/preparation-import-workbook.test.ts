import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { assertArchiveSafe } from "./preparation-import-workbook";
import { parseDelimited } from "./preparation-import-delimited";

describe("bounded hostile workbook and delimited imports", () => {
  it("rejects ZIP metadata that declares an oversized expansion", () => {
    const bytes = zipSync({ "xl/workbook.xml": new TextEncoder().encode("<workbook />") });
    const signature = [0x50, 0x4b, 0x01, 0x02];
    const offset = bytes.findIndex((_, index) => signature.every((part, partIndex) => bytes[index + partIndex] === part));
    expect(offset).toBeGreaterThanOrEqual(0);
    bytes[offset + 24] = 1;
    bytes[offset + 25] = 0;
    bytes[offset + 26] = 0;
    bytes[offset + 27] = 2;
    expect(() => assertArchiveSafe(bytes)).toThrow(/volumineuse/i);
  });

  it("stops on actual streamed ZIP output even when local and central sizes lie", () => {
    const expanded = new Uint8Array(25 * 1024 * 1024 + 1);
    const bytes = zipSync({ "xl/worksheets/sheet1.xml": expanded }, { level: 9 });
    const localSignature = [0x50, 0x4b, 0x03, 0x04];
    const localOffset = bytes.findIndex((_, index) => localSignature.every((part, partIndex) => bytes[index + partIndex] === part));
    const centralSignature = [0x50, 0x4b, 0x01, 0x02];
    const centralOffset = bytes.findIndex((_, index) => centralSignature.every((part, partIndex) => bytes[index + partIndex] === part));
    for (const [offset, sizeOffset] of [[localOffset, 22], [centralOffset, 24]]) {
      bytes[offset + sizeOffset] = 1;
      bytes[offset + sizeOffset + 1] = 0;
      bytes[offset + sizeOffset + 2] = 0;
      bytes[offset + sizeOffset + 3] = 0;
    }
    expect(() => assertArchiveSafe(bytes)).toThrow(/volumineuse/i);
  });

  it.each(["<!doctype html><html/>", "<!ENTITY x 'bad'>"])("rejects forbidden XML declarations: %s", (xml) => {
    const bytes = zipSync({ "xl/workbook.xml": new TextEncoder().encode(xml) });
    expect(() => assertArchiveSafe(bytes)).toThrow(/déclaration XML interdite/i);
  });

  it("rejects excessive workbook sheets and worksheet columns while streaming XML", () => {
    const manySheets = zipSync({ "xl/workbook.xml": new TextEncoder().encode(`<workbook><sheets>${"<sheet name=\"x\"/>".repeat(21)}</sheets></workbook>`) });
    const wideWorksheet = zipSync({ "xl/worksheets/sheet1.xml": new TextEncoder().encode('<worksheet><sheetData><row r="1"><c r="BM1"/></row></sheetData></worksheet>') });
    const oversizedDimension = zipSync({ "xl/worksheets/sheet1.xml": new TextEncoder().encode('<worksheet><dimension ref="A1:XFD1048576"/><sheetData/></worksheet>') });
    expect(() => assertArchiveSafe(manySheets)).toThrow(/trop de feuilles/i);
    expect(() => assertArchiveSafe(wideWorksheet)).toThrow(/dimensions|cellules/i);
    expect(() => assertArchiveSafe(oversizedDimension)).toThrow(/dimensions|cellules/i);
  });

  it("rejects delimited input with too many columns before retaining the row", () => {
    expect(() => parseDelimited(Array.from({ length: 65 }, () => "x").join(","), ",")).toThrow(/trop de colonnes/i);
  });
});
