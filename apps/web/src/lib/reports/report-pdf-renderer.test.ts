import { beforeEach, describe, expect, it, vi } from "vitest";

const executablePathMock = vi.hoisted(() => vi.fn());
const launchMock = vi.hoisted(() => vi.fn());

vi.mock("@sparticuz/chromium", () => ({
  default: {
    args: ["--test-flag"],
    executablePath: executablePathMock,
  },
}));

vi.mock("puppeteer-core", () => ({
  default: {
    launch: launchMock,
  },
}));

import type { PdfReportPayload } from "@/lib/pdf-export/simple-pdf";

const payload: PdfReportPayload = {
  title: "Rapport de test",
  rubrique: "reporting",
  periode: "six_months",
  organizationType: "multi_action",
  data: {
    generatedAt: "2026-10-17T12:00:00.000Z",
    summary: ["Contenu canonique"],
  },
};

function page() {
  let requestHandler: ((request: { url: () => string; continue: () => Promise<void>; abort: (reason: string) => Promise<void> }) => void) | undefined;
  return {
    dispatchRequest(url: string) {
      const request = {
        url: () => url,
        continue: vi.fn().mockResolvedValue(undefined),
        abort: vi.fn().mockResolvedValue(undefined),
      };
      requestHandler?.(request);
      return request;
    },
    setJavaScriptEnabled: vi.fn().mockResolvedValue(undefined),
    setRequestInterception: vi.fn().mockResolvedValue(undefined),
    on: vi.fn((event: string, handler: typeof requestHandler) => {
      if (event === "request") requestHandler = handler;
    }),
    setViewport: vi.fn().mockResolvedValue(undefined),
    setContent: vi.fn().mockResolvedValue(undefined),
    emulateMediaType: vi.fn().mockResolvedValue(undefined),
    pdf: vi.fn().mockResolvedValue(Uint8Array.from([37, 80, 68, 70, 45, 49, 46, 55])),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function context(...pages: ReturnType<typeof page>[]) {
  return {
    newPage: vi.fn().mockImplementation(async () => {
      const next = pages.shift();
      if (!next) throw new Error("No fake page available");
      return next;
    }),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function browser(...contexts: ReturnType<typeof context>[]) {
  return {
    createBrowserContext: vi.fn().mockImplementation(async () => {
      const next = contexts.shift();
      if (!next) throw new Error("No fake context available");
      return next;
    }),
  };
}

async function loadRenderer() {
  vi.resetModules();
  return import("./report-pdf-renderer");
}

describe("renderOfficialReportPdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    executablePathMock.mockResolvedValue("C:/chromium/chrome.exe");
  });

  it("renders the requested official theme with the A4 print contract and closes the page", async () => {
    const renderedPage = page();
    const renderedContext = context(renderedPage);
    const renderedBrowser = browser(renderedContext);
    launchMock.mockResolvedValue(renderedBrowser);
    const { renderOfficialReportPdf } = await loadRenderer();

    await expect(renderOfficialReportPdf({ payload, theme: "scientific" })).resolves.toEqual(
      Buffer.from("%PDF-1.7"),
    );

    expect(executablePathMock).toHaveBeenCalledOnce();
    expect(launchMock).toHaveBeenCalledWith({
      args: ["--test-flag"],
      executablePath: "C:/chromium/chrome.exe",
      headless: true,
    });
    expect(renderedPage.setViewport).toHaveBeenCalledWith({
      width: 794,
      height: 1123,
      deviceScaleFactor: 1,
    });
    expect(renderedPage.setJavaScriptEnabled).toHaveBeenCalledWith(false);
    expect(renderedPage.setRequestInterception).toHaveBeenCalledWith(true);
    expect(renderedPage.setContent).toHaveBeenCalledWith(
      expect.stringContaining('data-report-theme="scientific"'),
      { waitUntil: "load", timeout: 15_000 },
    );
    expect(renderedPage.emulateMediaType).toHaveBeenCalledWith("print");
    expect(renderedPage.pdf).toHaveBeenCalledWith({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      timeout: 15_000,
    });
    expect(renderedPage.close).toHaveBeenCalledOnce();
    expect(renderedContext.close).toHaveBeenCalledOnce();
  });

  it("allows only bounded PNG, JPEG, and WebP data images and blocks other requests", async () => {
    const renderedPage = page();
    const renderedBrowser = browser(context(renderedPage));
    launchMock.mockResolvedValue(renderedBrowser);
    const { renderOfficialReportPdf } = await loadRenderer();

    await renderOfficialReportPdf({ payload, theme: "impact" });

    const externalRequest = renderedPage.dispatchRequest("https://attacker.example/pixel");
    const validPng = renderedPage.dispatchRequest("data:image/png;base64,AA==");
    const validJpeg = renderedPage.dispatchRequest("data:image/jpeg;base64,AA==");
    const validWebp = renderedPage.dispatchRequest("data:image/webp;base64,AA==");
    const htmlData = renderedPage.dispatchRequest("data:text/html;base64,PHNjcmlwdD4=");
    const svgData = renderedPage.dispatchRequest("data:image/svg+xml;base64,PHN2Zz4=");
    const fileUrl = renderedPage.dispatchRequest("file:///etc/passwd");
    const oversizedData = renderedPage.dispatchRequest(`data:image/png;base64,${"A".repeat(256 * 1024)}`);
    await Promise.resolve();
    expect(externalRequest.abort).toHaveBeenCalledWith("blockedbyclient");
    expect(externalRequest.continue).not.toHaveBeenCalled();
    for (const request of [validPng, validJpeg, validWebp]) {
      expect(request.continue).toHaveBeenCalledOnce();
      expect(request.abort).not.toHaveBeenCalled();
    }
    for (const request of [htmlData, svgData, fileUrl, oversizedData]) {
      expect(request.abort).toHaveBeenCalledWith("blockedbyclient");
      expect(request.continue).not.toHaveBeenCalled();
    }
  });

  it("keeps hostile report values as text in the generated template", async () => {
    const renderedPage = page();
    launchMock.mockResolvedValue(browser(context(renderedPage)));
    const { renderOfficialReportPdf } = await loadRenderer();
    const hostilePayload: PdfReportPayload = {
      ...payload,
      title: 'Rapport"><img src="https://attacker.example/title" onerror="alert(1)">',
      data: {
        ...payload.data,
        summary: ['</span><script>fetch("https://attacker.example/secret")</script>'],
      },
    };

    await renderOfficialReportPdf({ payload: hostilePayload, theme: "impact" });

    const html = renderedPage.setContent.mock.calls[0]?.[0] as string;
    expect(html).toContain("&lt;img src=&quot;https://attacker.example/title&quot; onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;script&gt;fetch(&quot;https://attacker.example/secret&quot;)&lt;/script&gt;");
    expect(html).not.toContain('<img src="https://attacker.example/title"');
    expect(html).not.toContain("<script>fetch(");
  });

  it("uses and closes a distinct browser context for each concurrent private report", async () => {
    const firstPage = page();
    const secondPage = page();
    const firstContext = context(firstPage);
    const secondContext = context(secondPage);
    const renderedBrowser = browser(firstContext, secondContext);
    launchMock.mockResolvedValue(renderedBrowser);
    const { renderOfficialReportPdf } = await loadRenderer();

    await Promise.all([
      renderOfficialReportPdf({ payload, theme: "impact" }),
      renderOfficialReportPdf({ payload: { ...payload, title: "Privé" }, theme: "scientific" }),
    ]);

    expect(renderedBrowser.createBrowserContext).toHaveBeenCalledTimes(2);
    expect(firstContext.close).toHaveBeenCalledOnce();
    expect(secondContext.close).toHaveBeenCalledOnce();
    expect(firstPage.close).toHaveBeenCalledOnce();
    expect(secondPage.close).toHaveBeenCalledOnce();
  });

  it("retries browser initialization after Chromium launch failure and does not use a fallback renderer", async () => {
    const renderedPage = page();
    const renderedBrowser = browser(context(renderedPage));
    const launchError = new Error("Chromium unavailable");
    launchMock.mockRejectedValueOnce(launchError).mockResolvedValueOnce(renderedBrowser);
    const { renderOfficialReportPdf } = await loadRenderer();

    await expect(renderOfficialReportPdf({ payload, theme: "impact" })).rejects.toThrow(launchError);
    await expect(renderOfficialReportPdf({ payload, theme: "impact" })).resolves.toEqual(
      Buffer.from("%PDF-1.7"),
    );

    expect(launchMock).toHaveBeenCalledTimes(2);
    expect(renderedPage.pdf).toHaveBeenCalledOnce();
  });

  it("always closes the page when Chromium fails while loading or printing", async () => {
    const loadFailurePage = page();
    loadFailurePage.setContent.mockRejectedValueOnce(new Error("HTML load failed"));
    const printFailurePage = page();
    printFailurePage.pdf.mockRejectedValueOnce(new Error("PDF failed"));
    const loadFailureContext = context(loadFailurePage);
    const printFailureContext = context(printFailurePage);
    const renderedBrowser = browser(loadFailureContext, printFailureContext);
    launchMock.mockResolvedValue(renderedBrowser);
    const { renderOfficialReportPdf } = await loadRenderer();

    await expect(renderOfficialReportPdf({ payload, theme: "impact" })).rejects.toThrow("HTML load failed");
    await expect(renderOfficialReportPdf({ payload, theme: "impact" })).rejects.toThrow("PDF failed");

    expect(loadFailurePage.close).toHaveBeenCalledOnce();
    expect(printFailurePage.close).toHaveBeenCalledOnce();
    expect(loadFailureContext.close).toHaveBeenCalledOnce();
    expect(printFailureContext.close).toHaveBeenCalledOnce();
  });

  it("uses bounded Chromium timeouts and closes the isolated context after timeout failures", async () => {
    const loadTimeoutPage = page();
    loadTimeoutPage.setContent.mockRejectedValueOnce(new Error("Navigation timeout"));
    const printTimeoutPage = page();
    printTimeoutPage.pdf.mockRejectedValueOnce(new Error("PDF timeout"));
    const loadTimeoutContext = context(loadTimeoutPage);
    const printTimeoutContext = context(printTimeoutPage);
    launchMock.mockResolvedValue(browser(loadTimeoutContext, printTimeoutContext));
    const { renderOfficialReportPdf } = await loadRenderer();

    await expect(renderOfficialReportPdf({ payload, theme: "impact" })).rejects.toThrow("Navigation timeout");
    await expect(renderOfficialReportPdf({ payload, theme: "impact" })).rejects.toThrow("PDF timeout");

    expect(loadTimeoutPage.setContent).toHaveBeenCalledWith(expect.any(String), {
      waitUntil: "load",
      timeout: 15_000,
    });
    expect(printTimeoutPage.pdf).toHaveBeenCalledWith(expect.objectContaining({ timeout: 15_000 }));
    expect(loadTimeoutPage.close).toHaveBeenCalledOnce();
    expect(loadTimeoutContext.close).toHaveBeenCalledOnce();
    expect(printTimeoutPage.close).toHaveBeenCalledOnce();
    expect(printTimeoutContext.close).toHaveBeenCalledOnce();
  });
});
