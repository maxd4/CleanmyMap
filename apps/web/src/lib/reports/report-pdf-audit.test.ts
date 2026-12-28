import { beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

const pdfMocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: "" },
}));
vi.mock("pdfjs-dist", () => pdfMocks);

import { auditReportPdf, REPORT_PDF_AUDIT_LIMITS } from "./report-pdf-audit";

const reference = {
  schema: "cleanmymap.ai-report-input",
  configuration: { scopeKind: "single_action", language: "fr", period: "2026-12-19" },
  measurements: [
    { id: "waste.mass", value: 12.5, unit: "kg", status: "OBSERVED" },
    { id: "waste.unknown", value: null, unit: "kg", status: "UNKNOWN" },
  ],
};
const markdown = `# Brief\n\n\`\`\`json\n${JSON.stringify(reference)}\n\`\`\``;
const pdf = () => new File(["%PDF-1.7 fake bytes"], "result.pdf", { type: "application/pdf" });
const source = (content = markdown, name = "brief.md") => new File([content], name, { type: "text/markdown" });
const arrayBufferOf = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

beforeEach(() => {
  pdfMocks.getDocument.mockReset();
  pdfMocks.getDocument.mockReturnValue({ promise: Promise.resolve({
    numPages: 2,
    getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "single_action fr 2026-12-19 12,5 kg" }] }) }),
  }), destroy: vi.fn(async () => undefined) });
});

describe("auditReportPdf", () => {
  it("compares a local PDF with the selected source data without claiming complete compliance", async () => {
    const result = await auditReportPdf(pdf(), source());
    expect(result.complete).toBe(false);
    expect(result.pageCount).toBe(2);
    expect(result.checks.find((check) => check.id === "metric.waste.mass")).toMatchObject({ status: "CONFORME", kind: "DETERMINISTE" });
    expect(result.checks.find((check) => check.id === "pdf.graphics")?.status).toBe("NON_VERIFIABLE");
  });

  it("accepts a bounded original ZIP and verifies the brief hash before comparison", async () => {
    const brief = strToU8(markdown);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", arrayBufferOf(brief)));
    const sha256 = [...digest].map((part) => part.toString(16).padStart(2, "0")).join("");
    const manifest = strToU8(JSON.stringify({ files: [{ path: "brief.md", sha256 }] }));
    const bytes = zipSync({ "brief.md": brief, "manifest.json": manifest, "data.csv": strToU8("metric,value\n") });
    const archive = new File([arrayBufferOf(bytes)], "original.zip", { type: "application/zip" });
    expect((await auditReportPdf(pdf(), archive)).checks.find((check) => check.id === "metric.waste.mass")?.status).toBe("CONFORME");
  });

  it("rejects malformed, oversized, and unsafe ZIP inputs before document comparison", async () => {
    const malformed = new File([new Uint8Array([0, 1, 2])], "broken.zip", { type: "application/zip" });
    await expect(auditReportPdf(pdf(), malformed)).rejects.toThrow(/malformée|inventaire/i);
    expect(REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes).toBe(1024 * 1024);
    const traversal = new File([arrayBufferOf(zipSync({ "../brief.md": strToU8(markdown) }))], "unsafe.zip", { type: "application/zip" });
    await expect(auditReportPdf(pdf(), traversal)).rejects.toThrow(/Chemin.*non sûr/);
  });

  it("rejects a PDF with an invalid header and a reference brief without the canonical JSON block", async () => {
    await expect(auditReportPdf(new File(["not a pdf"], "wrong.pdf"), source())).rejects.toThrow(/en-tête PDF/);
    await expect(auditReportPdf(pdf(), source("no data"))).rejects.toThrow(/bloc JSON/);
  });

  it("reports non-extractable content as non-verifiable instead of absent", async () => {
    pdfMocks.getDocument.mockReturnValue({ promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({ getTextContent: async () => ({ items: [] }) }),
    }), destroy: vi.fn(async () => undefined) });
    const result = await auditReportPdf(pdf(), source());
    expect(result.checks.find((check) => check.id === "metric.waste.mass")?.status).toBe("NON_VERIFIABLE");
    expect(result.checks.find((check) => check.id === "pdf.text")?.status).toBe("NON_VERIFIABLE");
  });

  it("flags an extractable value mismatch without claiming anything about scientific meaning", async () => {
    pdfMocks.getDocument.mockReturnValue({ promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "112.5 kg" }] }) }),
    }), destroy: vi.fn(async () => undefined) });
    const result = await auditReportPdf(pdf(), source());
    expect(result.checks.find((check) => check.id === "metric.waste.mass")).toMatchObject({ status: "NON_CONFORME", expected: "12.5 kg" });
  });

  it("requires a metric value and unit to appear next to each other", async () => {
    pdfMocks.getDocument.mockReturnValue({ promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "12,5 bénévoles et 99 kg de déchets" }] }) }),
    }), destroy: vi.fn(async () => undefined) });
    const result = await auditReportPdf(pdf(), source());
    expect(result.checks.find((check) => check.id === "metric.waste.mass")).toMatchObject({
      status: "NON_CONFORME",
      kind: "DETERMINISTE",
      expected: "12.5 kg",
      extracted: null,
    });
  });

  it("rejects ZIP declared expansion beyond the limit before decompression", async () => {
    const oversizedBrief = strToU8("x".repeat(REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes + 1));
    const archive = new File([arrayBufferOf(zipSync({ "brief.md": oversizedBrief }))], "oversized.zip", { type: "application/zip" });
    await expect(auditReportPdf(pdf(), archive)).rejects.toThrow(/au-delà de la limite/);
  });

  it("stops streaming ZIP decompression when actual output exceeds the limit despite forged size headers", async () => {
    const oversizedBrief = strToU8("x".repeat(REPORT_PDF_AUDIT_LIMITS.zipExpandedBytes * 8));
    const bytes = zipSync({ "brief.md": oversizedBrief }, { level: 9 });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(22, 1, true);
    let centralEntry = -1;
    for (let offset = 0; offset <= bytes.byteLength - 4; offset += 1) {
      if (view.getUint32(offset, true) === 0x02014b50) {
        centralEntry = offset;
        break;
      }
    }
    expect(centralEntry).toBeGreaterThanOrEqual(0);
    view.setUint32(centralEntry + 24, 1, true);
    const archive = new File([arrayBufferOf(bytes)], "forged-size.zip", { type: "application/zip" });
    await expect(auditReportPdf(pdf(), archive)).rejects.toThrow(/décompressée au-delà de 1 Mio/);
  });

  it("surfaces encrypted or malformed PDFs as errors and releases the parser", async () => {
    const destroy = vi.fn(async () => undefined);
    pdfMocks.getDocument.mockReturnValue({ promise: Promise.reject(new Error("encrypted")), destroy });
    await expect(auditReportPdf(pdf(), source())).rejects.toThrow("encrypted");
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("enforces file-size and page-count limits", async () => {
    const oversized = new File([new Uint8Array(REPORT_PDF_AUDIT_LIMITS.pdfBytes + 1)], "large.pdf");
    await expect(auditReportPdf(oversized, source())).rejects.toThrow(/au-delà de la limite/);
    pdfMocks.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: REPORT_PDF_AUDIT_LIMITS.pages + 1 }), destroy: vi.fn(async () => undefined) });
    await expect(auditReportPdf(pdf(), source())).rejects.toThrow(/200 pages/);
  });
});
