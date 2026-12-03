import { expect, test, type Page } from "@playwright/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import pageFamiliesManifest from "../apps/web/src/lib/ui/page-families/page-families.manifest.json";
import { resolvePageSurfacePalette } from "../apps/web/src/lib/ui/page-families/surface-palette";

const modes = ["exhaustif", "minimaliste", "sobre"] as const;

type VisualMode = (typeof modes)[number];
type VisualTheme = "mixed" | "dark";
type FamilyId = (typeof pageFamiliesManifest)[number]["runtimeId"];

type FamilyScenario = {
  id: string;
  route: string;
  family: FamilyId;
  viewport: 390 | 768 | 1280 | 1440 | 1920;
  locale: "fr" | "en";
  mode: VisualMode;
  theme: VisualTheme;
  finalPath?: string;
  exception?: string;
  protected?: boolean;
  expectedHeading?: RegExp;
  adminRequired?: boolean;
};

const familyScenarios: FamilyScenario[] = [
  { id: "family-homepage", route: "/", family: "homepage", viewport: 1440, locale: "fr", mode: "exhaustif", theme: "mixed" },
  { id: "family-accueil-pilotage", route: "/dashboard", family: "accueil-pilotage", viewport: 768, locale: "en", mode: "minimaliste", theme: "dark", protected: true, expectedHeading: /dashboard|tableau de bord/i },
  { id: "family-agir", route: "/actions/new", family: "agir", viewport: 390, locale: "fr", mode: "sobre", theme: "mixed", protected: true, expectedHeading: /organiser une action|organize an action/i },
  { id: "family-cartographie-impact", route: "/actions/map", family: "cartographie-impact", viewport: 1280, locale: "en", mode: "exhaustif", theme: "dark", protected: true, expectedHeading: /cartographie des actions|actions map/i },
  { id: "family-reseau-discussions", route: "/sections/open-data", family: "reseau-discussions", viewport: 1920, locale: "fr", mode: "minimaliste", theme: "mixed" },
  { id: "family-apprendre", route: "/learn/comprendre", family: "apprendre", viewport: 1440, locale: "en", mode: "sobre", theme: "dark" },
  { id: "family-auth-onboarding", route: "/sign-in", family: "authentification", viewport: 390, locale: "fr", mode: "exhaustif", theme: "mixed" },
  { id: "family-legal", route: "/contact", family: "juridique", viewport: 1280, locale: "en", mode: "minimaliste", theme: "dark" },
  { id: "family-systeme", route: "/preview/actions/new", family: "systeme", viewport: 768, locale: "fr", mode: "sobre", theme: "mixed" },
  { id: "family-administration", route: "/admin", family: "administration", viewport: 1920, locale: "en", mode: "exhaustif", theme: "dark", protected: true, expectedHeading: /cockpit opérationnel/i, adminRequired: true },
  { id: "family-print-export", route: "/prints/report", family: "impression", viewport: 1440, locale: "fr", mode: "minimaliste", theme: "mixed", protected: true, expectedHeading: /rapport d’impact imprimable|rapport d'impact imprimable/i },
  { id: "exception-explorer-sommaire", route: "/explorer", family: "apprendre", viewport: 390, locale: "fr", mode: "minimaliste", theme: "dark", exception: "explorer-sommaire" },
  { id: "exception-methodologie-impact", route: "/methodologie", family: "cartographie-impact", viewport: 768, locale: "en", mode: "sobre", theme: "mixed", exception: "methodologie-impact" },
  { id: "exception-reports-impact", route: "/reports", family: "cartographie-impact", viewport: 1280, locale: "fr", mode: "exhaustif", theme: "dark", exception: "reports-impact", protected: true, expectedHeading: /rapports d’impact|rapports d'impact|impact reports/i },
  { id: "exception-gamification-impact", route: "/sections/gamification", family: "cartographie-impact", viewport: 1440, locale: "en", mode: "minimaliste", theme: "mixed", exception: "reports-impact" },
  { id: "exception-annuaire-white-canvas", route: "/sections/annuaire", family: "reseau-discussions", viewport: 1920, locale: "fr", mode: "sobre", theme: "dark", exception: "annuaire-white-canvas" },
  { id: "exception-partners-indigo", route: "/partners/dashboard", family: "reseau-discussions", viewport: 390, locale: "en", mode: "exhaustif", theme: "mixed", exception: "partners-indigo", protected: true, expectedHeading: /gouvernance des partenariats|partnership governance/i, adminRequired: true },
  { id: "exception-rate-limit", route: "/error/429", family: "systeme", viewport: 768, locale: "fr", mode: "minimaliste", theme: "dark", exception: "error-429" },
  { id: "exception-weather-redirect", route: "/sections/weather", family: "agir", viewport: 1280, locale: "en", mode: "sobre", theme: "mixed", finalPath: "/actions/new" },
  { id: "exception-join-action", route: "/sections/rejoindre-une-action", family: "agir", viewport: 1440, locale: "fr", mode: "exhaustif", theme: "dark", exception: "join-action" },
  { id: "exception-community-redirect", route: "/sections/community", family: "agir", viewport: 1920, locale: "en", mode: "minimaliste", theme: "mixed", finalPath: "/sections/rejoindre-une-action" },
  { id: "exception-sign-up-canvas", route: "/sign-up", family: "authentification", viewport: 1280, locale: "en", mode: "exhaustif", theme: "mixed" },
];

const manifestedFamilyIds = pageFamiliesManifest.map((family) => family.runtimeId).sort();
const exercisedFamilyIds = [...new Set(familyScenarios.slice(0, 11).map((scenario) => scenario.family))].sort();
assert.deepEqual(exercisedFamilyIds, manifestedFamilyIds, "visual family matrix must cover every family in the canonical manifest");

const evidenceDirectory = process.env.CMM_I3_EVIDENCE_DIR
  ? path.resolve(process.env.CMM_I3_EVIDENCE_DIR)
  : path.resolve(process.cwd(), "artifacts/validation/design-system-i3");
const evidenceExecutionId = process.env.CMM_PLAYWRIGHT_EXECUTION_ID;
if (!evidenceExecutionId || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(evidenceExecutionId)) {
  throw new Error("Visual evidence requires the Playwright execution identity from its run configuration.");
}
const verifiedRuntimePaths = [
  "apps/web",
  "apps/web/package.json",
  "e2e/browser-validation-consent.mjs",
  "e2e/global.setup.ts",
  "e2e/global.teardown.ts",
  "e2e/playwright.visual-pilot.config.ts",
  "e2e/visual-regression-primitives.spec.ts",
  "package.json",
  "scripts/dev/dev-with-fallback-port.mjs",
  "scripts/dev/playwright-next-validation.mjs",
];
function resolveVerifiedCandidateSha() {
  const candidateSha = execFileSync("git", ["rev-parse", "--verify", "HEAD"], { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/i.test(candidateSha)) throw new Error("Visual evidence requires a complete Git HEAD SHA.");
  const dirtyRuntimePaths = execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--", ...verifiedRuntimePaths], { encoding: "utf8" }).trim();
  const worktreeLiveI3 = process.env.CMM_I3_WORKTREE_LIVE === "1" && process.env.CI !== "true" &&
    ["contrast instrument matches calibrated WCAG 2.2 fixtures", "exception-explorer-sommaire", "family-administration", "exception-reports-impact"]
      .some((id) => process.env.CMM_I3_WORKTREE_LIVE_TESTS?.split(",").includes(id));
  if (dirtyRuntimePaths && !worktreeLiveI3) throw new Error("Visual evidence requires committed application and pilot-harness paths; candidate identity cannot be inferred from an environment variable.");
  if (dirtyRuntimePaths && worktreeLiveI3) {
    console.warn("I3_EVIDENCE_SCOPE=WORKTREE_LIVE; targeted diagnosis only, not attestable");
    return "UNBOUND_WORKTREE";
  }
  const requestedSha = process.env.CMM_I3_CANDIDATE_SHA?.trim();
  if (requestedSha && requestedSha !== candidateSha) throw new Error("Requested visual candidate SHA does not match the checked out Git HEAD.");
  return candidateSha;
}
const evidenceCandidateSha = resolveVerifiedCandidateSha();
const visualPilotBaseUrl = process.env.CMM_VISUAL_PILOT_BASE_URL ?? "http://localhost:3000";

async function prepare(page: Page, mode: (typeof modes)[number]) {
  await page.addInitScript((selectedMode) => {
    localStorage.setItem("cleanmymap.locale", "fr");
    localStorage.setItem("cleanmymap.theme", "mixed");
    localStorage.setItem("cleanmymap.display_mode", selectedMode);
  }, mode);
}

async function settle(page: Page, mode: (typeof modes)[number]) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.locator("html")).toHaveAttribute("data-display-mode", mode);
  await expect(page.locator("body")).toBeVisible();
}

async function prepareFamilyScenario(page: Page, scenario: FamilyScenario) {
  await page.setViewportSize({ width: scenario.viewport, height: 960 });
  await page.context().addCookies([
    { name: "cleanmymap.locale", value: scenario.locale, url: visualPilotBaseUrl },
    { name: "cleanmymap.display_mode", value: scenario.mode, url: visualPilotBaseUrl },
  ]);
  await page.addInitScript((preferences) => {
    localStorage.setItem("cleanmymap.locale", preferences.locale);
    localStorage.setItem("cleanmymap.theme", preferences.theme);
    localStorage.setItem("cleanmymap.display_mode", preferences.mode);
  }, { locale: scenario.locale, theme: scenario.theme, mode: scenario.mode });
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function inspectComputedTextContrast(page: Page) {
  return page.evaluate(() => {
    type Color = { r: number; g: number; b: number; a: number };
    const colorCanvas = document.createElement("canvas");
    colorCanvas.width = 1;
    colorCanvas.height = 1;
    const colorContext = colorCanvas.getContext("2d", { willReadFrequently: true });
    const parseColor = (value: string): Color | null => {
      if (!colorContext || !CSS.supports("color", value)) return null;
      colorContext.clearRect(0, 0, 1, 1);
      colorContext.fillStyle = value;
      colorContext.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
      return { r: r!, g: g!, b: b!, a: a! / 255 };
    };
    const over = (top: Color, bottom: Color): Color => {
      const alpha = top.a + bottom.a * (1 - top.a);
      if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
        g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
        b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
        a: alpha,
      };
    };
    const linear = (channel: number) => {
      const normalized = channel / 255;
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (color: Color) =>
      0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
    const ratio = (foreground: Color, background: Color) => {
      const fg = over(foreground, { ...background, a: 1 });
      const lighter = Math.max(luminance(fg), luminance(background));
      const darker = Math.min(luminance(fg), luminance(background));
      return (lighter + 0.05) / (darker + 0.05);
    };
    const computedStyleCache = new WeakMap<Element, CSSStyleDeclaration>();
    const pseudoPaintCache = new WeakMap<Element, boolean>();
    const styleOf = (element: Element) => {
      let style = computedStyleCache.get(element);
      if (!style) {
        style = getComputedStyle(element);
        computedStyleCache.set(element, style);
      }
      return style;
    };
    const hasPaintedPseudo = (element: Element) => {
      const cached = pseudoPaintCache.get(element);
      if (cached !== undefined) return cached;
      const paints = [getComputedStyle(element, "::before"), getComputedStyle(element, "::after")].some((pseudo) =>
        pseudo.content !== "none" && pseudo.content !== "normal" &&
        (pseudo.backgroundImage !== "none" || (parseColor(pseudo.backgroundColor)?.a ?? 0) > 0),
      );
      pseudoPaintCache.set(element, paints);
      return paints;
    };
    const visible = (element: Element) => {
      const style = styleOf(element);
      const rects = element.getClientRects();
      return style.display !== "none" && style.visibility !== "hidden" && rects.length > 0 &&
        [...rects].some((rect) => rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth);
    };
    const scope = document.querySelector("main") ?? document.body;
    const elements: Array<{ element: Element; text: string; foregroundColor: string | null }> = [];
    const failures: { text: string; ratio: number; target: number; tag: string; foreground: string; background: string; className: string; ancestors: string[] }[] = [];
    const samples: Array<{ text: string; ratio: number; target: number; tag: string; className: string; foreground: string; background: Color }> = [];
    const unmeasurable = new Map<string, { classification: "WCAG_EXEMPTION" | "MEASUREMENT_UNAVAILABLE"; reason: string; count: number; examples: string[] }>();
    let measured = 0;
    let numericTextCandidates = 0;
    let numericTextMeasured = 0;
    let numericTextUnmeasurable = 0;
    let numericTextFilteredAsPictogram = 0;
    const isNumericText = (value: string) => /\d/.test(value) && /^[\d\s.,%+\-]+$/.test(value);
    const addUnmeasurable = (reason: string, text: string) => {
      if (isNumericText(text)) {
        numericTextUnmeasurable += 1;
        if (reason === "decorative-pictogram") numericTextFilteredAsPictogram += 1;
      }
      const classification = reason === "decorative-pictogram" || reason === "visually-hidden-text"
        ? "WCAG_EXEMPTION"
        : "MEASUREMENT_UNAVAILABLE";
      const key = `${classification}:${reason}`;
      const entry = unmeasurable.get(key) ?? { classification, reason, count: 0, examples: [] };
      entry.count += 1;
      if (entry.examples.length < 4) entry.examples.push(text.slice(0, 100));
      unmeasurable.set(key, entry);
    };

    for (const candidate of scope.querySelectorAll("*")) {
      const formControl = candidate.matches("input:not([type=hidden]), textarea, select");
      const hasDirectText = [...candidate.childNodes].some((node) =>
        node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
      );
      if (!hasDirectText && !formControl) continue;
      const controlText = candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement
        ? candidate.placeholder
        : candidate instanceof HTMLSelectElement
          ? candidate.selectedOptions[0]?.textContent ?? ""
          : "";
      const text = (formControl
        ? controlText
        : [...candidate.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? "")
          .join(" ")).replace(/\s+/g, " ").trim();
      if (!text) continue;
      if (!visible(candidate)) continue;
      const numericText = isNumericText(text);
      if (numericText) numericTextCandidates += 1;
      if (candidate.closest("svg")) {
        addUnmeasurable("svg-rendered-text", text);
        continue;
      }
      const hiddenLabel = candidate.querySelector(".sr-only");
      if (candidate.closest(".sr-only") || (hiddenLabel && text === hiddenLabel.textContent?.trim())) {
        addUnmeasurable("visually-hidden-text", text);
        continue;
      }
      if (/^[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D\s#*]+$/u.test(text)) {
        addUnmeasurable("decorative-pictogram", text);
        continue;
      }
      const controlForegroundColor = candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement
        ? getComputedStyle(candidate, "::placeholder").color
        : candidate instanceof HTMLSelectElement
          ? styleOf(candidate).color
          : null;
      elements.push({ element: candidate, text, foregroundColor: controlForegroundColor });
    }

    for (const { element, text, foregroundColor: controlForegroundColor } of elements) {
      const foregroundStyle = styleOf(element);
      const foregroundColor = controlForegroundColor ?? (foregroundStyle.webkitTextFillColor || foregroundStyle.color);
      const textColor = parseColor(foregroundColor);
      if (!textColor) {
        addUnmeasurable("unsupported-foreground-color", text);
        continue;
      }
      if (textColor.a === 0) {
        addUnmeasurable("transparent-or-gradient-text", text);
        continue;
      }

      let background: Color = { r: 0, g: 0, b: 0, a: 0 };
      let reason: string | null = null;
      let current: Element | null = element;
      while (current && background.a < 0.999) {
        const style = styleOf(current);
        if (style.opacity !== "1" && Number.parseFloat(style.opacity) < 0.999) {
          reason = "ancestor-opacity-compositing";
          break;
        }
        if (style.backgroundImage !== "none" && background.a < 0.999) {
          reason = "background-image-or-gradient";
          break;
        }
        if (hasPaintedPseudo(current) && background.a < 0.999) {
          reason = "painted-pseudo-element";
          break;
        }
        const backgroundColor = parseColor(style.backgroundColor);
        if (!backgroundColor) {
          reason = "unsupported-background-color";
          break;
        }
        const usesBackdropFilter = style.backdropFilter !== "none" || Boolean(
          (style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter &&
          (style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter !== "none",
        );
        if (usesBackdropFilter && background.a < 0.999 && backgroundColor.a < 0.999) {
          reason = "backdrop-filter";
          break;
        }
        background = over(background, backgroundColor);
        current = current.parentElement;
      }
      if (reason) {
        addUnmeasurable(reason, text);
        continue;
      }
      if (background.a < 0.999) {
        // The browser paints the initial containing block on a white canvas
        // when every DOM background remains transparent.
        background = over(background, { r: 255, g: 255, b: 255, a: 1 });
      }

      const fontSize = Number.parseFloat(foregroundStyle.fontSize);
      const fontWeight = Number.parseInt(foregroundStyle.fontWeight, 10) || 400;
      const target = fontSize >= 24 || (fontSize >= 18.67 && fontWeight >= 700) ? 3 : 4.5;
      const measuredRatio = ratio(textColor, background);
      const tag = element.tagName.toLowerCase();
      const className = typeof element.className === "string" ? element.className.slice(0, 100) : "";
      samples.push({ text, ratio: measuredRatio, target, tag, className, foreground: foregroundColor, background: { r: background.r, g: background.g, b: background.b } });
      measured += 1;
      if (isNumericText(text)) numericTextMeasured += 1;
      if (measuredRatio + 0.001 < target) {
        failures.push({
          text: text.slice(0, 100),
          ratio: Number(measuredRatio.toFixed(2)),
          target,
          tag,
          foreground: foregroundColor,
          background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
          className,
          ancestors: [element.parentElement, element.parentElement?.parentElement].filter((ancestor): ancestor is Element => Boolean(ancestor)).map((ancestor) => `${ancestor.tagName.toLowerCase()}[${String((ancestor as HTMLElement).className)}] color=${getComputedStyle(ancestor).color} bg=${getComputedStyle(ancestor).backgroundColor}`),
        });
      }
    }

    return {
      inspectedTextNodes: elements.length,
      measured,
      numericTextCandidates,
      numericTextMeasured,
      numericTextUnmeasurable,
      numericTextFilteredAsPictogram,
      failures,
      samples,
      unmeasurable: [...unmeasurable.values()],
    };
  });
}

async function inspectRenderedTextContrast(page: Page) {
  type Candidate = {
    text: string;
    tag: string;
    className: string;
    probeId: string;
    restoreTargets: Array<{ id: string; color: string; textFill: string }>;
    beforeTextFill: string;
    afterTextFill: string;
    beforeColor: string;
    afterColor: string;
    foreground: { r: number; g: number; b: number; a: number };
    foregroundCss: string;
    target: number;
    numericText: boolean;
    rects: Array<{ x: number; y: number; width: number; height: number }>;
  };
  type Unmeasurable = { classification: "WCAG_EXEMPTION" | "MEASUREMENT_UNAVAILABLE"; reason: string; count: number; examples: string[] };
  const computedMetrics = await inspectComputedTextContrast(page);
  const inspection = await page.evaluate(() => {
    type Color = { r: number; g: number; b: number; a: number };
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const parseColor = (value: string): Color | null => {
      if (!context || !CSS.supports("color", value)) return null;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return { r: r!, g: g!, b: b!, a: a! / 255 };
    };
    const numeric = (value: string) => /\d/.test(value) && /^[\d\s.,%+\-]+$/.test(value);
    const scope = document.querySelector("main") ?? document.body;
    const candidates: Candidate[] = [];
    const exemptions: Unmeasurable[] = [];
    const unavailable: Unmeasurable[] = [];
    let numericTextCandidates = 0;
    let numericTextFilteredAsPictogram = 0;
    const add = (target: Unmeasurable[], classification: Unmeasurable["classification"], reason: string, text: string) => {
      const item = target.find((entry) => entry.reason === reason);
      if (item) {
        item.count += 1;
        if (item.examples.length < 4) item.examples.push(text.slice(0, 100));
      } else target.push({ classification, reason, count: 1, examples: [text.slice(0, 100)] });
    };
    for (const element of scope.querySelectorAll("*")) {
      const control = element.matches("input:not([type=hidden]), textarea, select");
      const directText = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
      if (!control && !directText) continue;
      const controlText = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element.placeholder
        : element instanceof HTMLSelectElement ? element.selectedOptions[0]?.textContent ?? "" : "";
      const directTextNodes = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
      const text = (control ? controlText : directTextNodes.map((node) => node.textContent ?? "").join(" ")).replace(/\s+/g, " ").trim();
      if (!text) continue;
      const isNumericText = numeric(text);
      if (isNumericText) numericTextCandidates += 1;
      if (element.closest(".sr-only") || (element.querySelector(".sr-only") && text === element.querySelector(".sr-only")?.textContent?.trim())) {
        add(exemptions, "WCAG_EXEMPTION", "visually-hidden-text", text);
        continue;
      }
      if (/^[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D\s#*]+$/u.test(text) || element.closest('[aria-hidden="true"]')) {
        if (isNumericText) numericTextFilteredAsPictogram += 1;
        add(exemptions, "WCAG_EXEMPTION", "decorative-content", text);
        continue;
      }
      if (element.closest("svg")) {
        add(unavailable, "MEASUREMENT_UNAVAILABLE", "svg-rendered-text", text);
        continue;
      }
      const style = getComputedStyle(element);
      const foregroundCss = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? getComputedStyle(element, "::placeholder").color
        : element instanceof HTMLSelectElement ? style.color : style.webkitTextFillColor || style.color;
      const foreground = parseColor(foregroundCss);
      if (!foreground || foreground.a === 0 || style.backgroundClip === "text" || (style as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip === "text") {
        add(unavailable, "MEASUREMENT_UNAVAILABLE", foreground ? "gradient-text-foreground" : "unsupported-foreground-color", text);
        continue;
      }
      const sourceRects = control
        ? [element.getBoundingClientRect()]
        : directTextNodes.flatMap((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return [...range.getClientRects()];
        });
      const rects = sourceRects
        .filter((rect) => rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth)
        .map((rect) => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }));
      if (!rects.length) continue;
      const fontSize = Number.parseFloat(style.fontSize);
      const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
      const probeId = `cmm-i3-contrast-${candidates.length}`;
      element.setAttribute("data-cmm-i3-contrast-probe", probeId);
      for (const [index, node] of directTextNodes.entries()) {
        const wrapper = document.createElement("span");
        wrapper.style.display = "contents";
        wrapper.setAttribute("data-cmm-i3-contrast-text-probe", `${probeId}-${index}`);
        node.parentNode?.insertBefore(wrapper, node);
        wrapper.appendChild(node);
      }
      const restoreTargets = [...element.querySelectorAll("*")]
        .filter((descendant) => !descendant.hasAttribute("data-cmm-i3-contrast-text-probe"))
        .map((descendant, index) => {
        const id = `${probeId}-restore-${index}`;
        descendant.setAttribute("data-cmm-i3-contrast-restore", id);
        const descendantStyle = getComputedStyle(descendant);
        return { id, color: descendantStyle.color, textFill: descendantStyle.webkitTextFillColor || descendantStyle.color };
      });
      const beforeStyle = getComputedStyle(element, "::before");
      const afterStyle = getComputedStyle(element, "::after");
      candidates.push({
        text,
        tag: element.tagName.toLowerCase(),
        className: typeof element.className === "string" ? element.className.slice(0, 100) : "",
        probeId,
        restoreTargets,
        beforeTextFill: beforeStyle.webkitTextFillColor || beforeStyle.color || style.color,
        afterTextFill: afterStyle.webkitTextFillColor || afterStyle.color || style.color,
        beforeColor: beforeStyle.color || style.color,
        afterColor: afterStyle.color || style.color,
        foreground,
        foregroundCss,
        target: fontSize >= 24 || (fontSize >= 18.67 && fontWeight >= 700) ? 3 : 4.5,
        numericText: numeric(text),
        rects,
      });
    }
    return { candidates, exemptions, unavailable, numericTextCandidates, numericTextFilteredAsPictogram, viewport: { width: innerWidth, height: innerHeight } };
  });

  const originalScreenshot = await page.screenshot({ animations: "disabled", caret: "hide" });
  const { data: originalData, info: originalInfo } = await sharp(originalScreenshot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const scaleX = originalInfo.width / inspection.viewport.width;
  const scaleY = originalInfo.height / inspection.viewport.height;
  const linear = (channel: number) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (color: { r: number; g: number; b: number }) =>
    0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
  const measured: Candidate[] = [];
  const samples: Array<{ text: string; ratio: number; target: number; foreground: string; background: string; source: "computed" | "rendered" }> = [];
  const failures: Array<{ text: string; ratio: number; target: number; tag: string; foreground: string; background: string; className: string; ancestors: string[] }> = [];
  const screenshotWithContrastStyle = async (style: string) => {
    const injectedStyle = await page.addStyleTag({ content: style });
    try {
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      return await page.screenshot({ animations: "disabled", caret: "hide" });
    } finally {
      await injectedStyle.evaluate((element) => element.remove());
    }
  };
  const maskRules = inspection.candidates.flatMap((candidate) => {
    const selector = `[data-cmm-i3-contrast-probe="${candidate.probeId}"]`;
    const textSelector = `[data-cmm-i3-contrast-text-probe^="${candidate.probeId}-"]`;
    return [
      `${selector} { color: transparent !important; -webkit-text-fill-color: transparent !important; }`,
      `${textSelector} { color: transparent !important; -webkit-text-fill-color: transparent !important; }`,
      `${selector}::before { color: ${candidate.beforeColor} !important; -webkit-text-fill-color: ${candidate.beforeTextFill} !important; }`,
      `${selector}::after { color: ${candidate.afterColor} !important; -webkit-text-fill-color: ${candidate.afterTextFill} !important; }`,
      ...candidate.restoreTargets.map(({ id, color, textFill }) => `[data-cmm-i3-contrast-restore="${id}"] { color: ${color} !important; -webkit-text-fill-color: ${textFill} !important; }`),
      ...(candidate.tag === "input" || candidate.tag === "textarea"
        ? [`${selector}::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; }`]
        : []),
    ];
  });
  const markerRules = inspection.candidates.flatMap((candidate) => {
    const selector = `[data-cmm-i3-contrast-probe="${candidate.probeId}"]`;
    const textSelector = `[data-cmm-i3-contrast-text-probe^="${candidate.probeId}-"]`;
    return [
      `${selector} { color: rgb(1, 253, 17) !important; -webkit-text-fill-color: rgb(1, 253, 17) !important; }`,
      `${textSelector} { color: rgb(1, 253, 17) !important; -webkit-text-fill-color: rgb(1, 253, 17) !important; }`,
      ...(candidate.tag === "input" || candidate.tag === "textarea"
        ? [`${selector}::placeholder { color: rgb(1, 253, 17) !important; -webkit-text-fill-color: rgb(1, 253, 17) !important; }`]
        : []),
    ];
  });
  const maskTextStyle = maskRules.join("\n");
  const maskedScreenshot = await screenshotWithContrastStyle(maskTextStyle);
  const { data: maskedData, info: maskedInfo } = await sharp(maskedScreenshot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const markerScreenshot = await screenshotWithContrastStyle(`${maskTextStyle}\n${markerRules.join("\n")}`);
  const { data: markerData, info: markerInfo } = await sharp(markerScreenshot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (maskedInfo.width !== originalInfo.width || maskedInfo.height !== originalInfo.height || maskedInfo.channels !== originalInfo.channels || markerInfo.width !== originalInfo.width || markerInfo.height !== originalInfo.height || markerInfo.channels !== originalInfo.channels) {
    throw new Error("Contrast screenshots have incompatible pixel dimensions.");
  }
  for (const candidate of inspection.candidates) {
    const selector = `[data-cmm-i3-contrast-probe="${candidate.probeId}"]`;
    let worstRatio = Number.POSITIVE_INFINITY;
    let worstBackground: { r: number; g: number; b: number } | null = null;
    let sampledPixels = 0;
    let boundsPixels = 0;
    let visibleGlyphPixels = 0;
    const glyphPixels: number[] = [];
    for (const rect of candidate.rects) {
      const left = Math.max(0, Math.floor(rect.x * scaleX));
      const top = Math.max(0, Math.floor(rect.y * scaleY));
      const right = Math.min(originalInfo.width, Math.ceil((rect.x + rect.width) * scaleX));
      const bottom = Math.min(originalInfo.height, Math.ceil((rect.y + rect.height) * scaleY));
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const offset = (y * originalInfo.width + x) * originalInfo.channels;
          boundsPixels += 1;
          const maskDifference = Math.max(
            Math.abs(markerData[offset]! - maskedData[offset]!),
            Math.abs(markerData[offset + 1]! - maskedData[offset + 1]!),
            Math.abs(markerData[offset + 2]! - maskedData[offset + 2]!),
          );
          const renderedTextDifference = Math.max(
            Math.abs(originalData[offset]! - maskedData[offset]!),
            Math.abs(originalData[offset + 1]! - maskedData[offset + 1]!),
            Math.abs(originalData[offset + 2]! - maskedData[offset + 2]!),
          );
          // A marker can blend into its backdrop. The original-to-masked
          // comparison independently retains visible low-contrast glyphs.
          if (maskDifference <= 8 && renderedTextDifference <= 2) continue;
          visibleGlyphPixels += 1;
          const pixelIndex = y * originalInfo.width + x;
          glyphPixels.push(pixelIndex);
          const background = { r: maskedData[offset]!, g: maskedData[offset + 1]!, b: maskedData[offset + 2]! };
          const foreground = candidate.foreground;
          const alpha = foreground.a;
          const renderedForeground = {
            r: foreground.r * alpha + background.r * (1 - alpha),
            g: foreground.g * alpha + background.g * (1 - alpha),
            b: foreground.b * alpha + background.b * (1 - alpha),
          };
          const lighter = Math.max(luminance(renderedForeground), luminance(background));
          const darker = Math.min(luminance(renderedForeground), luminance(background));
          const ratio = (lighter + 0.05) / (darker + 0.05);
          if (ratio < worstRatio) {
            worstRatio = ratio;
            worstBackground = background;
          }
          sampledPixels += 1;
        }
      }
    }
    if (boundsPixels === 0) {
      inspection.unavailable.push({ classification: "MEASUREMENT_UNAVAILABLE", reason: "empty-rendered-text-bounds", count: 1, examples: [candidate.text.slice(0, 100)] });
      continue;
    }
    const computedSample = computedMetrics.samples.find((sample) =>
      sample.text === candidate.text && sample.tag === candidate.tag && sample.className === candidate.className,
    );
    if (visibleGlyphPixels === 0 && computedSample) {
      const likelyOccluded = await page.evaluate(({ probeId, rects }) => {
        const target = document.querySelector(`[data-cmm-i3-contrast-probe="${probeId}"]`);
        if (!target) return false;
        const points = rects.flatMap((rect) => [0.2, 0.5, 0.8].flatMap((rx) => [0.25, 0.5, 0.75].map((ry) => ({
          x: rect.x + rect.width * rx,
          y: rect.y + rect.height * ry,
        }))));
        const isOpaqueOccluder = (element: Element) => {
          const style = getComputedStyle(element);
          if (style.visibility === "hidden" || Number.parseFloat(style.opacity) !== 1) return false;
          const color = style.backgroundColor.match(/rgba?\(([^)]+)\)/i)?.[1];
          if (!color) return false;
          const channels = color.split(/[,\s/]+/).filter(Boolean);
          const alpha = channels.length === 4 ? Number.parseFloat(channels[3]!) : 1;
          if (alpha !== 1) return false;
          for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
            if (Number.parseFloat(getComputedStyle(ancestor).opacity) !== 1) return false;
          }
          return true;
        };
        return points.length > 0 && points.every(({ x, y }) => {
          const stack = document.elementsFromPoint(x, y);
          const targetIndex = stack.findIndex((hit) => hit === target || target.contains(hit));
          return targetIndex > 0 && stack.slice(0, targetIndex).some((hit) => isOpaqueOccluder(hit));
        });
      }, { probeId: candidate.probeId, rects: candidate.rects });
      if (likelyOccluded) {
        inspection.exemptions.push({ classification: "WCAG_EXEMPTION", reason: "text-fully-occluded-in-viewport", count: 1, examples: [candidate.text.slice(0, 100)] });
        continue;
      }
      worstRatio = computedSample.ratio;
      worstBackground = computedSample.background;
    }
    if (visibleGlyphPixels === 0 && !computedSample) {
      inspection.unavailable.push({ classification: "MEASUREMENT_UNAVAILABLE", reason: "visible-glyph-mask-not-detected", count: 1, examples: [candidate.text.slice(0, 100)] });
      continue;
    }
    if (sampledPixels === 0 && visibleGlyphPixels > 0 || !worstBackground) {
      inspection.unavailable.push({ classification: "MEASUREMENT_UNAVAILABLE", reason: "empty-visible-text-mask", count: 1, examples: [candidate.text.slice(0, 100)] });
      continue;
    }
    if (computedSample && visibleGlyphPixels > 0) {
      const computedBackgroundMatches = glyphPixels.every((pixel) => {
        const offset = pixel * originalInfo.channels;
        return Math.max(
          Math.abs(maskedData[offset]! - computedSample.background.r),
          Math.abs(maskedData[offset + 1]! - computedSample.background.g),
          Math.abs(maskedData[offset + 2]! - computedSample.background.b),
        ) <= 2;
      });
      if (computedBackgroundMatches) {
        worstRatio = computedSample.ratio;
        worstBackground = computedSample.background;
      }
    }
    measured.push(candidate);
    if (candidate.numericText) {
      // Recount these as measured below; this branch keeps the classification tied to the exact rendered bounds.
    }
    const backgroundCss = `rgb(${Math.round(worstBackground.r)}, ${Math.round(worstBackground.g)}, ${Math.round(worstBackground.b)})`;
    samples.push({ text: candidate.text.slice(0, 100), ratio: worstRatio, target: candidate.target, foreground: candidate.foregroundCss, background: backgroundCss, source: computedSample && Math.abs(worstRatio - computedSample.ratio) < 0.0001 ? "computed" : "rendered" });
    if (worstRatio < candidate.target) {
      failures.push({
        text: candidate.text.slice(0, 100),
        ratio: Number(worstRatio.toFixed(2)),
        target: candidate.target,
        tag: candidate.tag,
        foreground: candidate.foregroundCss,
        background: backgroundCss,
        className: candidate.className,
        ancestors: [],
      });
    }
  }
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>("[data-cmm-i3-contrast-text-probe]").forEach((wrapper) => {
      const parent = wrapper.parentNode;
      if (!parent) return;
      while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
      wrapper.remove();
    });
    document.querySelectorAll("[data-cmm-i3-contrast-probe]").forEach((element) => element.removeAttribute("data-cmm-i3-contrast-probe"));
    document.querySelectorAll("[data-cmm-i3-contrast-restore]").forEach((element) => element.removeAttribute("data-cmm-i3-contrast-restore"));
  });
  const numericTextCandidates = inspection.numericTextCandidates;
  const numericTextMeasured = measured.filter((candidate) => candidate.numericText).length;
  const numericTextFilteredAsPictogram = inspection.numericTextFilteredAsPictogram;
  const numericTextUnmeasurable = Math.max(0, numericTextCandidates - numericTextMeasured - numericTextFilteredAsPictogram);
  return {
    inspectedTextNodes: measured.length + inspection.unavailable.reduce((sum, item) => sum + item.count, 0) + inspection.exemptions.reduce((sum, item) => sum + item.count, 0),
    measured: measured.length,
    numericTextCandidates,
    numericTextMeasured,
    numericTextUnmeasurable,
    numericTextFilteredAsPictogram,
    failures,
    samples,
    unmeasurable: [...inspection.exemptions, ...inspection.unavailable],
    backgroundSampling: "computed CSS colors when they match glyph-local pixels; otherwise viewport pixels under a per-text -webkit-text-fill-color mask that leaves color/currentColor, surfaces, geometry, gradients, filters and overlays unchanged",
    computedColorWalkDiagnostic: { measured: computedMetrics.measured, unmeasurable: computedMetrics.unmeasurable },
  };
}

type ContrastState = {
  state: string;
  scrollTop: number;
  nestedScrollTop?: number;
  contrast: Awaited<ReturnType<typeof inspectRenderedTextContrast>>;
};

async function inspectContrastAcrossScrollableStates(page: Page) {
  const states: ContrastState[] = [];
  const capture = async (state: string, scrollTop: number, nestedScrollTop?: number) => {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    states.push({ state, scrollTop, ...(nestedScrollTop === undefined ? {} : { nestedScrollTop }), contrast: await inspectRenderedTextContrast(page) });
  };

  const documentMetrics = await page.evaluate(() => ({
    viewport: innerHeight,
    height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
  }));
  const documentStep = Math.max(320, Math.floor(documentMetrics.viewport * 0.8));
  const documentPositions = new Set<number>([0, Math.max(0, documentMetrics.height - documentMetrics.viewport)]);
  for (let top = 0; top < documentMetrics.height; top += documentStep) documentPositions.add(top);
  for (const top of [...documentPositions].sort((a, b) => a - b)) {
    await page.evaluate((scrollTop) => window.scrollTo(0, scrollTop), top);
    await capture("document-scroll", top);
  }

  const scrollers = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("body *")]
    .filter((element) => {
      const style = getComputedStyle(element);
      return /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
    })
    .map((element, index) => {
      const id = `i3-scroll-probe-${index}`;
      element.setAttribute("data-i3-scroll-probe", id);
      return { id, initialScrollTop: element.scrollTop, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight };
    }));
  try {
    for (const scroller of scrollers) {
      const locator = page.locator(`[data-i3-scroll-probe="${scroller.id}"]`);
      await locator.scrollIntoViewIfNeeded();
      const step = Math.max(240, Math.floor(scroller.clientHeight * 0.8));
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const positions = new Set<number>([0, max]);
      for (let top = 0; top < max; top += step) positions.add(top);
      for (const top of [...positions].sort((a, b) => a - b)) {
        await locator.evaluate((element, scrollTop) => { (element as HTMLElement).scrollTop = scrollTop; }, top);
        await capture("nested-scroll", await page.evaluate(() => window.scrollY), top);
      }
      await locator.evaluate((element, scrollTop) => { (element as HTMLElement).scrollTop = scrollTop; }, scroller.initialScrollTop);
    }
  } finally {
    await page.locator("[data-i3-scroll-probe]").evaluateAll((elements) => elements.forEach((element) => element.removeAttribute("data-i3-scroll-probe")));
  }

  await page.evaluate(() => window.scrollTo(0, 0));
  await capture("document-top", 0);
  await page.keyboard.press("Tab");
  await capture("keyboard-focus", 0);

  const failures = new Map<string, (typeof states)[number]["contrast"]["failures"][number]>();
  const unmeasurable = new Map<string, { classification: "WCAG_EXEMPTION" | "MEASUREMENT_UNAVAILABLE"; reason: string; count: number; examples: string[] }>();
  const aggregate = states.reduce((total, sample) => {
    const contrast = sample.contrast;
    total.measured += contrast.measured;
    total.numericTextCandidates += contrast.numericTextCandidates;
    total.numericTextMeasured += contrast.numericTextMeasured;
    total.numericTextUnmeasurable += contrast.numericTextUnmeasurable;
    total.numericTextFilteredAsPictogram += contrast.numericTextFilteredAsPictogram;
    for (const failure of contrast.failures) failures.set(JSON.stringify(failure), failure);
    for (const item of contrast.unmeasurable) {
      const classification = item.classification;
      const key = `${classification}:${item.reason}`;
      const existing = unmeasurable.get(key) ?? { classification, reason: item.reason, count: 0, examples: [] };
      existing.count += item.count;
      for (const example of item.examples) if (existing.examples.length < 4 && !existing.examples.includes(example)) existing.examples.push(example);
      unmeasurable.set(key, existing);
    }
    return total;
  }, { measured: 0, numericTextCandidates: 0, numericTextMeasured: 0, numericTextUnmeasurable: 0, numericTextFilteredAsPictogram: 0 });
  return {
    contrast: {
      inspectedTextNodes: states.reduce((sum, state) => sum + state.contrast.inspectedTextNodes, 0),
      ...aggregate,
      failures: [...failures.values()],
      unmeasurable: [...unmeasurable.values()],
      sampledStates: states.length,
    },
    states,
  };
}

async function inspectFocusAndMotion(page: Page) {
  const focus = await page.evaluate(() => {
    const target = document.activeElement;
    if (!(target instanceof HTMLElement) || target === document.body) return null;
    const style = getComputedStyle(target);
    const hasOutline = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
    return {
      tag: target.tagName.toLowerCase(),
      accessibleName: target.getAttribute("aria-label") ?? target.textContent?.trim().slice(0, 80) ?? "",
      focusVisible: target.matches(":focus-visible"),
      indicator: hasOutline || style.boxShadow !== "none",
      outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
      boxShadow: style.boxShadow,
    };
  });
  const motion = await page.evaluate(() => ({
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    activeAnimations: document.getAnimations().filter((animation) => animation.playState === "running").slice(0, 32).map((animation) => {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      const timing = animation.effect?.getComputedTiming();
      return {
        target: target instanceof Element ? `${target.tagName.toLowerCase()}.${String(target.className).slice(0, 80)}` : "unknown",
        duration: timing?.duration ?? 0,
      };
    }),
  }));
  return { focus, motion };
}

for (const scenario of familyScenarios) {
  test(`visual family evidence · ${scenario.id}${scenario.protected ? " @protected" : ""}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    expect(resolveVerifiedCandidateSha(), "runtime source remains the verified committed candidate").toBe(evidenceCandidateSha);
    test.skip(testInfo.project.name.includes("mobile"), "One deterministic capture per matrix cell; primitive snapshots retain desktop/mobile projects.");
    test.skip(Boolean(scenario.protected) !== testInfo.project.name.includes("authenticated"), "Use the matching public or official authenticated browser state.");
    await mkdir(evidenceDirectory, { recursive: true });
    await writeFile(path.join(evidenceDirectory, `${evidenceCandidateSha}-${evidenceExecutionId}-${scenario.id}.json`), `${JSON.stringify({ schemaVersion: 1, candidateSha: evidenceCandidateSha, executionId: evidenceExecutionId, scenario: { id: scenario.id }, stage: "SCENARIO_STARTED" })}\n`, "utf8");
    await prepareFamilyScenario(page, scenario);
    let authorizedRoleLabel: string | null = null;
    if (scenario.adminRequired && scenario.route !== "/admin") {
      await page.goto("/admin", { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/admin(?:\?|$)/);
      await expect(page.getByRole("heading", { name: /cockpit opérationnel/i })).toBeVisible();
      const roleLabel = page.getByText(/Administrateur|Administrator|IMU/).first();
      await expect(roleLabel, `${scenario.id} preflight role authorized for administration surfaces`).toBeVisible();
      authorizedRoleLabel = (await roleLabel.innerText()).trim();
    }
    const response = await page.goto(scenario.route, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `${scenario.id} HTTP status`).toBeLessThan(400);
    const expectedPath = scenario.finalPath ?? scenario.route;
    expect(new URL(page.url()).pathname, `${scenario.id} final URL`).toBe(expectedPath);
    await expect(page.locator("body")).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await expect(page.locator("html")).toHaveAttribute("lang", scenario.locale);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scenario.theme);
    await expect(page.locator("html")).toHaveAttribute("data-display-mode", scenario.mode);

    const finalUrl = new URL(page.url());
    if (scenario.finalPath) expect(finalUrl.pathname, `${scenario.id} redirect target`).toBe(scenario.finalPath);
    const paletteId = resolvePageSurfacePalette(finalUrl.pathname);
    if (paletteId) {
      await expect.poll(() => page.evaluate(() => document.body.dataset.cmmPagePalette), {
        message: `${scenario.id} deferred family palette applied before visual inspection`,
      }).toBe(paletteId);
    }
    const main = page.locator("main").first();
    const content = await main.count() ? main : page.locator("body");
    await expect(content).toBeVisible();
    if (scenario.protected) {
      await expect(page.locator("[data-auth-gate-card], [data-partners-dashboard-access=denied]")).toHaveCount(0);
    }
    if (scenario.expectedHeading) {
      await expect(content.getByRole("heading", { name: scenario.expectedHeading }).first(), `${scenario.id} expected business content`).toBeVisible();
    }
    if (scenario.adminRequired) {
      if (!authorizedRoleLabel) {
        const roleLabel = page.getByText(/Administrateur|Administrator|IMU/).first();
        await expect(roleLabel, `${scenario.id} authorized role`).toBeVisible();
        authorizedRoleLabel = (await roleLabel.innerText()).trim();
      }
    }
    const { contrast, states: contrastStates } = await inspectContrastAcrossScrollableStates(page);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
      main: document.querySelector("main")?.scrollWidth ?? null,
      offenders: [...document.querySelectorAll("body *")].flatMap((element) => {
        const rect = element.getBoundingClientRect();
        return rect.right > document.documentElement.clientWidth + 0.5
          ? [{ tag: element.tagName.toLowerCase(), className: typeof element.className === "string" ? element.className.slice(0, 100) : "", right: Math.round(rect.right * 10) / 10, width: Math.round(rect.width * 10) / 10 }]
          : [];
      }).slice(0, 8),
    }));
    // Persist the structured pilot measurements before assertions so an assertion
    // failure cannot discard the numerical evidence needed for diagnosis.
    await mkdir(evidenceDirectory, { recursive: true });
    await writeFile(
      path.join(evidenceDirectory, `${evidenceCandidateSha}-${evidenceExecutionId}-${scenario.id}.json`),
      `${JSON.stringify({ schemaVersion: 1, candidateSha: evidenceCandidateSha, executionId: evidenceExecutionId, scenario: { id: scenario.id, route: scenario.route, viewport: scenario.viewport }, stage: "MEASUREMENTS_CAPTURED", viewport: dimensions, contrast, contrastStates }, null, 2)}\n`,
      "utf8",
    );
    expect(dimensions.content, `${scenario.id} horizontal document overflow`).toBeLessThanOrEqual(dimensions.viewport + 1);
    if (scenario.route === "/explorer" && scenario.viewport === 390) {
      expect(dimensions.offenders, `${scenario.id} decorative elements stay within the mobile viewport`).toEqual([]);
    }
    expect(contrast.measured, `${scenario.id} rendered text receives actual contrast measurements`).toBeGreaterThan(0);
    expect(
      contrast.unmeasurable.filter((item) => item.classification === "MEASUREMENT_UNAVAILABLE"),
      `${scenario.id} has no visible text whose contrast measurement is unavailable`,
    ).toEqual([]);
    expect(contrast.numericTextFilteredAsPictogram, `${scenario.id} numeric KPI text is not discarded as a decorative pictogram`).toBe(0);
    expect(contrast.numericTextCandidates, `${scenario.id} all visible numeric text is either measured or qualified`).toBe(contrast.numericTextMeasured + contrast.numericTextUnmeasurable);
    if (scenario.route === "/partners/dashboard") {
      expect(contrast.numericTextCandidates, `${scenario.id} includes rendered numeric partner KPIs`).toBeGreaterThan(0);
    }
    expect(contrast.failures, `${scenario.id} WCAG AA contrast failures`).toEqual([]);
    const accessibility = await inspectFocusAndMotion(page);
    expect(accessibility.focus, `${scenario.id} first keyboard focus target`).not.toBeNull();
    expect(accessibility.focus?.focusVisible, `${scenario.id} keyboard focus-visible`).toBe(true);
    expect(accessibility.focus?.indicator, `${scenario.id} visible focus indicator`).toBe(true);
    expect(accessibility.motion.reducedMotion, `${scenario.id} reduced-motion preference`).toBe(true);
    expect(accessibility.motion.activeAnimations.every((animation) => Number(animation.duration) <= 16.7), `${scenario.id} reduced-motion animations remain at or below one frame`).toBe(true);

    await mkdir(evidenceDirectory, { recursive: true });
    expect(resolveVerifiedCandidateSha(), "runtime source stayed on the verified committed candidate").toBe(evidenceCandidateSha);
    const screenshotName = `${evidenceCandidateSha}-${evidenceExecutionId}-${scenario.id}.png`;
    await page.screenshot({ path: path.join(evidenceDirectory, screenshotName), animations: "disabled" });
    const evidence = {
      schemaVersion: 1,
      candidateSha: evidenceCandidateSha,
      executionId: evidenceExecutionId,
      runtimeIdentity: {
        source: "git rev-parse HEAD",
        candidateSha: evidenceCandidateSha,
        requestedShaMatchesHead: Boolean(process.env.CMM_I3_CANDIDATE_SHA),
        verifiedPaths: verifiedRuntimePaths,
        server: "isolated local webServer; reuseExistingServer=false",
      },
      scenario,
      finalUrl: page.url(),
      viewport: dimensions,
      rendered: {
        locale: await page.locator("html").getAttribute("lang"),
        theme: await page.locator("html").getAttribute("data-theme"),
        displayMode: await page.locator("html").getAttribute("data-display-mode"),
        familyHeaderTone: await page.evaluate(() => document.querySelector("[data-cmm-family-header]")?.getAttribute("data-cmm-family-header") ?? null),
      },
      authorization: scenario.protected ? {
        status: "PROTECTED_CONTENT_VERIFIED",
        ...(authorizedRoleLabel ? { effectiveRoleLabel: authorizedRoleLabel } : {}),
      } : { status: "PUBLIC" },
      contrast,
      contrastStates,
      accessibility,
    };
    const evidencePath = path.join(evidenceDirectory, `${evidenceCandidateSha}-${evidenceExecutionId}-${scenario.id}.json`);
    await writeFile(evidencePath, `${JSON.stringify({ ...evidence, screenshot: screenshotName }, null, 2)}\n`, "utf8");
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
}

for (const mode of modes) {
  test(`visual pilot contact form · ${mode}`, async ({ page }) => {
    await prepare(page, mode);
    await page.goto("/contact", { waitUntil: "networkidle" });
    await settle(page, mode);

    const heading = page.getByRole("heading", { name: "Formulaire de contact" });
    const form = page.locator("form").first();
    await expect(heading).toBeVisible();
    await expect(form).toBeVisible();
    await expect(form.getByLabel(/votre email de contact/i)).toBeVisible();
    await assertNoHorizontalOverflow(page);

    const deliveryLabel = form.getByText("Mode d'envoi *");
    await expect(deliveryLabel).toBeVisible();
    const renderedContrast = await inspectRenderedTextContrast(page);
    expect(renderedContrast.measured > 0 || renderedContrast.unmeasurable.length > 0,
      "Contact text is measured or explicitly qualified as unmeasurable").toBe(true);
    expect(renderedContrast.failures, "Contact WCAG AA contrast failures").toEqual([]);
    const deliveryOption = form.getByRole("button", { name: /envoi automatique/i });
    await deliveryOption.focus();
    await expect(deliveryOption).toBeFocused();
    await expect(page.locator(".cmm-page-header")).toHaveScreenshot(`page-header-${mode}.png`, { animations: "disabled" });
    const primaryAction = page.getByRole("link", { name: /écrire un mail/i });
    await expect(primaryAction).toHaveAttribute("href", /^mailto:/);
    await expect(primaryAction).toHaveAttribute("data-cmm-button-tone", "primary");
    await expect(primaryAction).toHaveScreenshot(`primary-button-${mode}.png`, { animations: "disabled" });
    const emailField = form.locator(".cmm-field").filter({ hasText: /votre email de contact/i });
    await expect(emailField).toBeVisible();
    await expect(emailField).toHaveScreenshot(`contact-form-field-${mode}.png`, { animations: "disabled" });
  });

  test(`visual pilot learning primitives · ${mode}`, async ({ page }) => {
    await prepare(page, mode);
    await page.goto("/learn/comprendre", { waitUntil: "networkidle" });
    await settle(page, mode);

    const tablist = page.getByRole("tablist", { name: "Thèmes de vulgarisation" });
    const tabs = tablist.getByRole("tab");
    await expect(tabs).toHaveCount(6);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await tabs.nth(0).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await page.keyboard.press("Home");
    await expect(tabs.nth(0)).toBeFocused();

    await expect(tablist).toHaveScreenshot(`learning-tabs-${mode}.png`, { animations: "disabled" });
    const scaleTab = page.getByRole("tab", { name: /ordres de grandeur/i });
    await scaleTab.click();
    const cardTitle = page.getByRole("heading", { name: /pollution de l'eau ≠ consommation d'eau/i });
    await expect(cardTitle).toBeVisible();
    const card = page.locator(".cmm-card").filter({ has: cardTitle });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: /facteurs et limites/i })).toHaveAttribute("data-cmm-button-tone", "secondary");
    await expect(card).toHaveScreenshot(`learning-card-${mode}.png`, { animations: "disabled" });
  });
}

test("contrast sampling excludes text hidden under a fixed header", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "The contrast occlusion calibration runs once on the pinned browser.");
  await page.setContent(`
    <main>
      <span style="position:absolute;top:4px;left:8px;color:#fff">Occluded low-contrast label</span>
      <span style="position:absolute;top:60px;left:8px;color:#fff;background:#000">Visible high-contrast label</span>
    </main>
    <header style="position:fixed;inset:0 0 auto;height:40px;background:#21c7b0;z-index:10"></header>
  `);
  const layerCheck = await page.evaluate(() => ({
    covered: document.elementFromPoint(12, 12)?.tagName,
    visible: document.elementFromPoint(12, 68)?.textContent,
  }));
  expect(layerCheck.covered).toBe("HEADER");
  expect(layerCheck.visible).toContain("Visible high-contrast label");

  const contrast = await inspectRenderedTextContrast(page);
  expect(contrast.failures).toEqual([]);
  expect(contrast.measured).toBe(1);
  expect(contrast.unmeasurable).toContainEqual(expect.objectContaining({
    classification: "WCAG_EXEMPTION",
    reason: "text-fully-occluded-in-viewport",
  }));
});

test("contrast instrument matches calibrated WCAG 2.2 fixtures", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Run the single-browser contrast instrument calibration before the I3 page cell.");
  await page.setViewportSize({ width: 520, height: 520 });
  await page.setContent(`
    <main style="font: 20px Arial, sans-serif; line-height: 30px; color: #000; background: #fff; padding: 8px">
      <span class="fixture" data-fixture="black-white" style="color:#000;background:#fff">Black on white</span>
      <span class="fixture" data-fixture="same-colors" style="color:#111;background:#111">Same colors</span>
      <span class="fixture" data-fixture="marker-background" style="display:block;color:#26893b;background-image:linear-gradient(90deg,rgb(1,253,17),rgb(1,253,17))">Visible low-contrast text on marker-color background</span>
      <span class="fixture" data-fixture="current-color-marker-background" style="display:block;color:#26893b;-webkit-text-fill-color:currentColor;background-image:linear-gradient(90deg,rgb(1,253,17),rgb(1,253,17))">Current color on marker-color background</span>
      <span class="fixture" data-fixture="translucent" style="color:rgba(0,0,0,.5);background:#fff">Half transparent</span>
      <span class="fixture" data-fixture="gradient" style="display:block;width:440px;color:#000;background:linear-gradient(90deg,#fff 0%,#fff 12%,#000 12%,#000 100%)">Gradient background contrast sample</span>
      <span class="fixture" data-fixture="current-color" style="display:block;color:#123456;background:#fff;border:2px solid currentColor">Current color border and text</span>
      <div style="position:relative;height:66px;background:linear-gradient(90deg,#123456,#f8f8f8)">
        <span class="fixture" data-fixture="backdrop" style="position:absolute;left:4px;top:4px;color:#111;background:rgba(255,255,255,.78);backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px)">Backdrop filtered text</span>
        <span class="fixture" data-fixture="overlap" style="position:absolute;left:4px;top:28px;color:#000;background:#fff">Overlapping text sample</span>
      </div>
      <span class="fixture" data-fixture="numeric" style="display:block;color:#000;background:#fff">2026</span>
      <span class="fixture" data-fixture="transparent" style="display:block;color:transparent;background:#fff">Fully transparent text</span>
    </main>
  `);
  const before = await page.locator('[data-fixture="current-color"]').evaluate((element) => ({
    borderColor: getComputedStyle(element).borderTopColor,
    background: getComputedStyle(element).backgroundColor,
    rect: element.getBoundingClientRect().toJSON(),
  }));
  const contrast = await inspectRenderedTextContrast(page);
  const after = await page.locator('[data-fixture="current-color"]').evaluate((element) => ({
    borderColor: getComputedStyle(element).borderTopColor,
    background: getComputedStyle(element).backgroundColor,
    rect: element.getBoundingClientRect().toJSON(),
  }));
  expect(after).toEqual(before);

  const sample = (text: string) => contrast.samples.find((entry) => entry.text === text);
  expect(sample("Black on white")?.ratio).toBeCloseTo(21, 2);
  expect(sample("Same colors")?.ratio).toBeCloseTo(1, 2);
  expect(sample("Visible low-contrast text on marker-color background")?.source).toBe("rendered");
  expect(sample("Current color on marker-color background")?.source).toBe("rendered");
  expect(sample("Visible low-contrast text on marker-color background")?.ratio).toBeLessThan(4.5);
  expect(sample("Current color on marker-color background")?.ratio).toBeLessThan(4.5);
  expect(sample("Half transparent")?.ratio).toBeCloseTo(4, 1);
  expect(sample("Half transparent")?.ratio).toBeLessThan(4.5);
  expect(sample("Gradient background contrast sample")?.source).toBe("rendered");
  expect(sample("Gradient background contrast sample")?.ratio).toBeLessThan(4.5);
  expect(sample("Current color border and text")?.ratio).toBeGreaterThan(4.5);
  expect(sample("Backdrop filtered text")?.source).toBe("rendered");
  expect(sample("Overlapping text sample")).toBeDefined();
  expect(sample("2026")).toBeDefined();
  expect(contrast.numericTextMeasured).toBeGreaterThan(0);
  expect(contrast.failures).toContainEqual(expect.objectContaining({ text: "Same colors", ratio: 1 }));
  expect(contrast.failures).toContainEqual(expect.objectContaining({ text: "Visible low-contrast text on marker-color background" }));
  expect(contrast.failures).toContainEqual(expect.objectContaining({ text: "Current color on marker-color background" }));
  expect(contrast.unmeasurable.flatMap((item) => item.examples)).not.toEqual(expect.arrayContaining([
    "Visible low-contrast text on marker-color background",
    "Current color on marker-color background",
  ]));
  expect(contrast.unmeasurable).toContainEqual(expect.objectContaining({
    classification: "MEASUREMENT_UNAVAILABLE",
    reason: expect.stringMatching(/transparent|glyph|foreground/),
    examples: expect.arrayContaining(["Fully transparent text"]),
  }));
  expect(contrast.unmeasurable).not.toContainEqual(expect.objectContaining({
    classification: "WCAG_EXEMPTION",
    examples: expect.arrayContaining(["Fully transparent text"]),
  }));
  expect(await page.locator("[data-cmm-i3-contrast-probe], [data-cmm-i3-contrast-restore]").count()).toBe(0);
});

test("visual pilot detects an intentional isolated difference", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "The isolated mismatch probe runs once on the pinned browser.");
  await prepare(page, "exhaustif");
  await page.goto("/contact", { waitUntil: "networkidle" });
  await settle(page, "exhaustif");
  const formField = page.locator("form .cmm-field").filter({ hasText: /votre email de contact/i });
  await expect(formField).toBeVisible();
  await page.addStyleTag({ content: ".cmm-field { outline: 12px solid rgb(255, 0, 255) !important; }" });

  const result = await expect(formField).toHaveScreenshot("contact-form-field-exhaustif.png", { animations: "disabled" })
    .then(() => null)
    .catch((error: unknown) => error);
  assert.ok(result instanceof Error, "intentional visual change must fail the screenshot matcher");
  assert.match(result.message, /screenshot|snapshot|visual|comparison/i);
  console.log("Visual probe confirmed: the deliberate magenta border was rejected against the unchanged baseline.");
});
