import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "../../..");
const templateDirectory = resolve(repositoryRoot, "documentation/features/reports/reference-templates");
const sourceDirectory = resolve(templateDirectory, "source");
const pdfDirectory = resolve(templateDirectory, "pdf");
const fixture = JSON.parse(await readFile(resolve(sourceDirectory, "fictional-fixture.json"), "utf8"));
const structures = ["single-action", "multi-action", "one-page-summary"];
const styles = ["monochrome", "colorful"];
const locales = ["fr", "en"];
const expectedPages = { "single-action": 2, "multi-action": 2, "one-page-summary": 1 };

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character]);
}

function metricCard({ label, value, unit, fictionalStatus }) {
  return `<article class="metric"><div class="metric-label">${escapeHtml(label)}</div><div class="metric-value">${escapeHtml(value)}</div><div class="metric-unit">${escapeHtml(unit)} · ${escapeHtml(fictionalStatus)}</div></article>`;
}

function metaCard(label, value) {
  return `<article class="meta"><div class="meta-label">${escapeHtml(label)}</div><div class="meta-value">${escapeHtml(value)}</div></article>`;
}

function categoryRows(rows, status) {
  return rows.map(({ category, amount }) => `<tr><td>${escapeHtml(category)}</td><td class="numeric">${escapeHtml(amount)}</td><td>${escapeHtml(status)}</td></tr>`).join("");
}

function actionRows(rows, status) {
  return rows.map(({ action, category, amount }) => `<tr><td>${escapeHtml(action)}</td><td>${escapeHtml(category)}</td><td class="numeric">${escapeHtml(amount)}</td><td>${escapeHtml(status)}</td></tr>`).join("");
}

async function buildHtml(structure, style, locale) {
  const content = fixture.locales[locale];
  const labels = content.labels;
  const isSingle = structure === "single-action";
  const isMulti = structure === "multi-action";
  const isOnePage = structure === "one-page-summary";
  const source = await readFile(resolve(sourceDirectory, `${structure}.html`), "utf8");
  const commonCss = await readFile(resolve(sourceDirectory, "common.css"), "utf8");
  const styleCss = await readFile(resolve(sourceDirectory, `style-${style}.css`), "utf8");
  const title = labels[isSingle ? "summaryTitleSingle" : isMulti ? "summaryTitleMulti" : "summaryTitleOne"];
  const subtitle = labels[isSingle ? "summarySubtitleSingle" : isMulti ? "summarySubtitleMulti" : "summarySubtitleOne"];
  const summary = labels[isSingle ? "singleSummary" : isMulti ? "multiSummary" : "oneSummary"];
  const participation = labels[isSingle ? "singleParticipation" : isMulti ? "multiParticipation" : "oneParticipation"];
  const coverage = labels[isSingle ? "singleCoverage" : isMulti ? "multiCoverage" : "oneCoverage"];
  const sourceText = labels[isSingle ? "singleSource" : isMulti ? "multiSource" : "oneSource"];
  const limitText = labels[isSingle ? "singleLimit" : isMulti ? "multiLimit" : "oneLimit"];
  const metrics = (isSingle ? labels.singleMetrics : labels.multiMetrics).map((metric) => ({
    label: labels[metric.label],
    value: metric.value,
    unit: metric.unit in labels ? labels[metric.unit] : metric.unit,
  }));
  const rows = isSingle ? labels.singleRows : labels.aggregateRows;
  const context = {
    lang: locale,
    title,
    subtitle,
    docType: labels.docType,
    fictionalBanner: labels.fictionalBanner,
    fictionalFooter: labels.fictionalFooter,
    pageLabel: labels.pageLabel,
    period: labels[isSingle ? "singlePeriod" : "multiPeriod"],
    scope: labels[isSingle ? "scopeSingle" : "scopeMulti"],
    generated: labels.dateText,
    summaryHeading: labels.summaryHeading,
    summary,
    participationHeading: labels.participationHeading,
    participation,
    coverageHeading: labels.coverageHeading,
    coverage,
    declaredStatus: labels.declaredStatus,
    fictiveStatus: labels.fictiveStatus,
    detailKicker: labels.detailKicker,
    detailHeading: labels.detailHeading,
    categoryHeading: labels.categoryHeading,
    amountHeading: labels.amountHeading,
    statusHeading: labels.statusHeading,
    categoryNote: labels.categoryNote,
    actionHeading: labels.actionHeading,
    unknownHeading: labels.unknownHeading,
    methodKicker: labels.methodKicker,
    methodHeading: labels.methodHeading,
    sourceHeading: labels.sourceHeading,
    sourceText,
    limitHeading: labels.limitHeading,
    limitText,
    actionImpactHeading: labels.actionImpactHeading,
    actionImpactText: labels.actionImpactText,
    productionHeading: labels.productionHeading,
    productionText: labels.productionText,
    missingHeading: labels.missingHeading,
    missingText: labels.missingText,
    compositionHeading: labels.compositionHeading,
    compositionText: labels.compositionText,
    actionColumn: labels.actionColumn,
    actionTableNote: labels.actionTableNote,
    resultsHeading: labels.resultsHeading,
    detailIntro: labels[isSingle ? "singleDetailIntro" : "multiDetailIntro"],
    actionDetail: labels.singleActionDetail,
    singleUnknown: labels.singleUnknown,
    unknownText: labels.singleUnknown,
    fictionalAmountStatus: labels.fictionalAmountStatus,
    meta: [
      metaCard(labels.periodLabel, labels[isSingle ? "singlePeriod" : "multiPeriod"]),
      metaCard(labels.scopeLabel, labels[isSingle ? "scopeSingle" : "scopeMulti"]),
      metaCard(labels.generatedLabel, labels.dateText),
    ].join(""),
    metrics: metrics.map((metric) => metricCard({ ...metric, fictionalStatus: labels.fictionalAmountStatus })).join(""),
    categoryRows: categoryRows(rows, labels.fictionalAmountStatus),
    actionRows: actionRows(labels.multiRows, labels.fictionalAmountStatus),
    css: `${commonCss}\n${styleCss}`,
  };

  const rawKeys = new Set(["meta", "metrics", "categoryRows", "actionRows", "css"]);
  const html = source.replace(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g, (_match, key) => {
    if (!(key in context)) throw new Error(`Unknown template slot ${key} in ${structure}.html`);
    return rawKeys.has(key) ? context[key] : escapeHtml(context[key]);
  });
  if (/\{\{[A-Za-z][A-Za-z0-9]*\}\}/.test(html)) throw new Error(`Unresolved template slot in ${structure}.html`);
  if (/https?:\/\//i.test(html)) throw new Error(`External resources are forbidden in ${structure}.html`);
  return html;
}

async function extractPdfText(bytes) {
  const document = await getDocument({ data: new Uint8Array(bytes), disableWorker: true, useSystemFonts: true }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim());
    page.cleanup();
  }
  return pages;
}

async function render(browser, structure, style, locale, writeReference) {
  const html = await buildHtml(structure, style, locale);
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("print");
    const layout = await page.evaluate(() => Array.from(document.querySelectorAll(".reference-page"), (element) => {
      const bounds = element.getBoundingClientRect();
      const overflows = element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1;
      const children = Array.from(element.children);
      const childrenOutside = children.some((child) => {
        const childBounds = child.getBoundingClientRect();
        return childBounds.left < bounds.left - 1 || childBounds.right > bounds.right + 1
          || childBounds.top < bounds.top - 1 || childBounds.bottom > bounds.bottom + 1;
      });
      let siblingOverlap = false;
      for (let leftIndex = 0; leftIndex < children.length; leftIndex += 1) {
        const left = children[leftIndex];
        if (getComputedStyle(left).position === "absolute") continue;
        const leftBounds = left.getBoundingClientRect();
        for (let rightIndex = leftIndex + 1; rightIndex < children.length; rightIndex += 1) {
          const right = children[rightIndex];
          if (getComputedStyle(right).position === "absolute") continue;
          const rightBounds = right.getBoundingClientRect();
          const horizontalOverlap = Math.min(leftBounds.right, rightBounds.right) - Math.max(leftBounds.left, rightBounds.left);
          const verticalOverlap = Math.min(leftBounds.bottom, rightBounds.bottom) - Math.max(leftBounds.top, rightBounds.top);
          if (horizontalOverlap > 1 && verticalOverlap > 1) siblingOverlap = true;
        }
      }
      const footer = children.find((child) => child.matches(".footer"));
      const footerTop = footer?.getBoundingClientRect().top ?? Infinity;
      const lastFlowBottom = children.filter((child) => getComputedStyle(child).position !== "absolute")
        .reduce((maximum, child) => Math.max(maximum, child.getBoundingClientRect().bottom), bounds.top);
      const footerOverlap = Boolean(footer && footerTop < lastFlowBottom - 1);
      return { overflows, childrenOutside, siblingOverlap, footerOverlap };
    }));
    if (!layout.length || layout.some((item) => item.overflows || item.childrenOutside || item.siblingOverlap || item.footerOverlap)) {
      throw new Error(`Layout overflow or overlap boundary failure: ${structure}/${style}/${locale} ${JSON.stringify(layout)}`);
    }
    const bytes = Buffer.from(await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    }));
    const pages = await extractPdfText(bytes);
    const expected = expectedPages[structure];
    if (pages.length !== expected || layout.length !== expected) {
      throw new Error(`Unexpected pagination for ${structure}/${style}/${locale}: DOM=${layout.length}, PDF=${pages.length}, expected=${expected}`);
    }
    const marker = fixture.locales[locale].labels.fictionalFooter;
    if (pages.some((text) => !text.includes(marker))) throw new Error(`Fictional marker missing from a PDF page: ${structure}/${style}/${locale}`);
    const title = fixture.locales[locale].labels[structure === "single-action" ? "summaryTitleSingle" : structure === "multi-action" ? "summaryTitleMulti" : "summaryTitleOne"];
    if (!pages[0].includes(title)) throw new Error(`Title is absent from extracted PDF text: ${structure}/${style}/${locale}`);
    if (locale === "fr" && (structure === "multi-action" || structure === "one-page-summary") && !pages.join(" ").includes("13,6")) {
      throw new Error(`Aggregate mass is absent from extracted PDF text: ${structure}/${style}/${locale}`);
    }
    if (writeReference) {
      const fileName = `${structure}-${style}.v1.pdf`;
      const outputPath = resolve(pdfDirectory, fileName);
      await writeFile(outputPath, bytes);
      return { outputPath, bytes: bytes.length, pages: pages.length, text: pages.join(" ") };
    }
    return { bytes: bytes.length, pages: pages.length, text: pages.join(" ") };
  } finally {
    await page.close();
  }
}

if (fixture.schemaVersion !== 1 || fixture.dataClass !== "FICTIONAL_DEMONSTRATION_ONLY") {
  throw new Error("Reference fixture must remain explicitly fictional and versioned.");
}
await mkdir(pdfDirectory, { recursive: true });
const localChrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const useLocalChrome = process.platform === "win32" && existsSync(localChrome);
const executablePath = useLocalChrome ? localChrome : await chromium.executablePath();
const browser = await puppeteer.launch({ args: useLocalChrome ? [] : chromium.args, executablePath, headless: true });
try {
  for (const structure of structures) {
    let frenchReferenceText = null;
    let englishReferenceText = null;
    for (const style of styles) {
      const french = await render(browser, structure, style, "fr", true);
      if (frenchReferenceText !== null && french.text !== frenchReferenceText) {
        throw new Error(`Theme changed extracted content for ${structure}; styles must not alter content.`);
      }
      frenchReferenceText = french.text;
      console.log(`GENERATED ${french.outputPath} bytes=${french.bytes} pages=${french.pages}`);
      const english = await render(browser, structure, style, "en", false);
      if (french.pages !== english.pages) throw new Error(`Locale changed pagination for ${structure}/${style}.`);
      if (englishReferenceText !== null && english.text !== englishReferenceText) {
        throw new Error(`Theme changed extracted English content for ${structure}; styles must not alter content.`);
      }
      englishReferenceText = english.text;
      console.log(`LOCALE_CHECK ${structure}/${style}/en bytes=${english.bytes} pages=${english.pages}`);
    }
  }
} finally {
  await browser.close();
}
