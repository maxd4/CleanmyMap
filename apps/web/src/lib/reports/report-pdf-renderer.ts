import chromium from "@sparticuz/chromium";
import puppeteer, { type Browser } from "puppeteer-core";
import { buildOfficialReportHtml } from "@/lib/pdf-export/official-report-html";
import type { PdfReportPayload } from "@/lib/pdf-export/simple-pdf";
import type { ReportPdfArtifactTheme } from "./report-generation-pdf-artifact-store";

let browserPromise: Promise<Browser> | null = null;

const PDF_RENDER_TIMEOUT_MS = 15_000;
const MAX_DATA_IMAGE_URL_LENGTH = 256 * 1024;

function isAllowedDataImageUrl(url: string): boolean {
  if (url.length > MAX_DATA_IMAGE_URL_LENGTH) return false;
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(url);
}

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.executablePath().then((executablePath) =>
      puppeteer.launch({
        args: chromium.args,
        executablePath,
        headless: true,
      }),
    ).catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
}

export async function renderOfficialReportPdf(params: {
  payload: PdfReportPayload;
  theme: ReportPdfArtifactTheme;
}): Promise<Buffer> {
  const browser = await getBrowser();
  const context = await browser.createBrowserContext();
  let page: Awaited<ReturnType<typeof context.newPage>> | null = null;
  try {
    page = await context.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const requestPromise = isAllowedDataImageUrl(request.url())
        ? request.continue()
        : request.abort("blockedbyclient");
      void requestPromise.catch(() => undefined);
    });
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
    const html = buildOfficialReportHtml(params.payload, { theme: params.theme });
    await page.setContent(html, { waitUntil: "load", timeout: PDF_RENDER_TIMEOUT_MS });
    await page.emulateMediaType("print");
    const bytes = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      timeout: PDF_RENDER_TIMEOUT_MS,
    });
    return Buffer.from(bytes);
  } finally {
    try {
      await page?.close();
    } finally {
      await context.close();
    }
  }
}
