import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromium, devices } from "playwright";
import {
  createRejectedCookieConsentStorageState,
  dismissRejectedCookieBanner,
} from "../../../e2e/browser-validation-consent.mjs";
import { resolveClerkRunArtifacts } from "../../../e2e/clerk-lifecycle.mjs";
import { readFileNoFollow, resolvePathWithinRoot } from "../../../scripts/ci/safe-paths.mjs";
import { attestCaptureRuntime } from "./capture-runtime-proof.mjs";
import { acquireCaptureRunWriteLock } from "./capture-run-lock.mjs";
import { buildCaptureKey, createDerivedCaptureId } from "./capture-key.mjs";
import { CAPTURE_TOOL_NAME, createCaptureRuntimeSidecarEvidence, hashCaptureRuntimeSource, inspectCaptureImageTechnicalEvidence, isCaptureToolEvidenceValid, isRuntimeAttestationSidecarValid, isRuntimeAttestationValid, isRuntimeSourceEvidenceValid } from "./capture-provenance.mjs";
import { screenCaptureRoutes } from "./capture-routes.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const manifestPath = path.join(screenRoot, "capture-manifest.json");
export function getCaptureRunRoot(verifiedSourceRepositoryRoot) {
  if (typeof verifiedSourceRepositoryRoot !== "string" || !path.isAbsolute(verifiedSourceRepositoryRoot)) {
    throw new Error("Capture output requires the verified source repository root.");
  }
  return resolvePathWithinRoot(path.resolve(verifiedSourceRepositoryRoot), "artifacts/validation/pages-site-captures", { label: "capture output" });
}
const VIEWPORTS = Object.freeze({
  desktop: { width: 1440, height: 960, isMobile: false, hasTouch: false },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true },
});
const MAX_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 30_000;
const AUTH_STATE_ENV = Object.freeze({
  benevole: "SCREENSHOT_STORAGE_STATE_BENEVOLE",
  admin: "SCREENSHOT_STORAGE_STATE_ADMIN",
  max: "SCREENSHOT_STORAGE_STATE_MAX",
  elu: "SCREENSHOT_STORAGE_STATE_ELU",
  entreprise: "SCREENSHOT_STORAGE_STATE_ENTREPRISE",
  "partner-session": "SCREENSHOT_STORAGE_STATE_PARTNER",
  coordinateur: "SCREENSHOT_STORAGE_STATE_COORDINATEUR",
});

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const SENSITIVE_URL_PARAMETER = /(?:token|invite|id|slug|resume|session|receipt|proof|code|secret|email|user|key|auth|credential)/iu;

export function redactCaptureUrl(value, target) {
  const parsed = new URL(value);
  const patternSegments = String(target.routePattern ?? "").split("/");
  const actualSegments = parsed.pathname.split("/");
  const safePathSegments = [];
  for (let index = 0; index < actualSegments.length; index += 1) {
    const pattern = patternSegments[index] ?? "";
    const parameter = pattern.match(/^\[(?:\.\.\.)?([^\]]+)\]$/u)?.[1];
    if (parameter && pattern.startsWith("[...")) {
      safePathSegments.push(`:${parameter}`);
      break;
    }
    safePathSegments.push(parameter ? `:${parameter}` : actualSegments[index]);
  }
  const safePath = safePathSegments.join("/");
  const expectedQuery = target.expectedQuery ?? {};
  for (const [key, currentValue] of parsed.searchParams) {
    if (SENSITIVE_URL_PARAMETER.test(key) || !(key in expectedQuery) || String(expectedQuery[key]) !== currentValue) {
      parsed.searchParams.set(key, "[redacted]");
    }
  }
  const safeHash = parsed.hash
    ? target.expectedAnchor && parsed.hash === target.expectedAnchor
      ? parsed.hash
      : "#[redacted]"
    : "";
  return `${safePath}${parsed.search}${safeHash}`;
}

function safeRunId(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/u.test(value);
}

function splitFilter(value) {
  return String(value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
}

function readOptionValue(argv, index, inlineValue, name) {
  if (inlineValue !== undefined) return { value: inlineValue, nextIndex: index };
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value.`);
  return { value, nextIndex: index + 1 };
}

export function parseCaptureArgs(argv = process.argv.slice(2), env = process.env) {
  const options = {
    families: [],
    routes: [],
    roles: [],
    subviews: [],
    types: [],
    viewports: ["desktop", "mobile"],
    browser: env.SCREENSHOT_BROWSER?.trim() || "chromium",
    concurrency: 2,
    retries: 1,
    resumeRunId: null,
    runId: null,
    dryRun: false,
    locale: "fr-FR",
    mode: "exhaustif",
    displayMode: "exhaustif",
    theme: "mixed",
    baseUrl: env.BASE_URL?.trim() || "http://localhost:3000",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const [name, inlineValue] = argv[index].split(/=(.*)/u, 2);
    if (name === "--dry-run") { options.dryRun = true; continue; }
    if (name === "--help" || name === "-h") { options.help = true; continue; }
    const known = new Set(["--family", "--route", "--role", "--subview", "--type", "--viewport", "--browser", "--concurrency", "--retries", "--resume", "--run-id", "--base-url", "--mode"]);
    if (!known.has(name)) throw new Error(`Unknown option: ${name}`);
    const { value, nextIndex } = readOptionValue(argv, index, inlineValue, name);
    index = nextIndex;
    if (name === "--family") options.families.push(...splitFilter(value));
    else if (name === "--route") options.routes.push(...splitFilter(value));
    else if (name === "--role") options.roles.push(...splitFilter(value));
    else if (name === "--subview") options.subviews.push(...splitFilter(value));
    else if (name === "--type") options.types.push(...splitFilter(value));
    else if (name === "--viewport") {
      const selected = value === "both" ? ["desktop", "mobile"] : splitFilter(value);
      if (!selected.length || selected.some((item) => !(item in VIEWPORTS))) throw new Error("--viewport accepts desktop, mobile, or both.");
      options.viewports = [...new Set(selected)];
    } else if (name === "--browser") options.browser = value;
    else if (name === "--concurrency") options.concurrency = Number(value);
    else if (name === "--retries") options.retries = Number(value);
    else if (name === "--resume") options.resumeRunId = value;
    else if (name === "--run-id") options.runId = value;
    else if (name === "--base-url") options.baseUrl = value;
    else if (name === "--mode") options.mode = value;
  }

  if (!["chromium", "chrome"].includes(options.browser)) throw new Error("--browser accepts chromium or chrome.");
  if (!Number.isInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > MAX_CONCURRENCY) {
    throw new Error(`--concurrency must be an integer from 1 to ${MAX_CONCURRENCY}.`);
  }
  if (!Number.isInteger(options.retries) || options.retries < 0 || options.retries > 3) throw new Error("--retries must be an integer from 0 to 3.");
  if (options.mode !== "exhaustif") throw new Error("The documentary capture mode is exhaustif.");
  if (options.resumeRunId && options.runId) throw new Error("Use either --resume or --run-id, not both.");
  if (options.runId && !safeRunId(options.runId)) throw new Error("--run-id contains unsafe characters.");
  if (options.resumeRunId && !safeRunId(options.resumeRunId)) throw new Error("--resume contains unsafe characters.");
  const base = new URL(options.baseUrl);
  if (base.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(base.hostname) || base.pathname !== "/" || base.username || base.password) {
    throw new Error("Documentary captures require an HTTP localhost or 127.0.0.1 origin.");
  }
  options.baseUrl = base.origin;
  return options;
}

export function selectCaptureRoutes(routes, options) {
  const selected = routes.filter((route) => {
    const routePath = new URL(route.route, "http://capture.invalid").pathname;
    if (options.families.length && !options.families.includes(route.family)) return false;
    if (options.routes.length && !options.routes.some((filter) => [route.route, route.routePattern, route.expectedPath, routePath].includes(filter))) return false;
    if (options.roles.length && !options.roles.includes(route.sessionProfile)) return false;
    if (options.subviews?.length && !options.subviews.includes(route.viewId)) return false;
    if (options.types?.length && !options.types.includes(route.captureType)) return false;
    return true;
  });
  if (!selected.length) throw new Error("The selected family, route, and role filters match no capture surface.");
  return selected;
}

export function expandCaptureTargets(routes, viewports) {
  return routes.flatMap((route) => {
    const captureId = route.captureId ?? createDerivedCaptureId(route.routePattern, route.viewId);
    return viewports.map((viewport) => ({
    ...route,
    viewport,
    captureId,
    capture_id: `${captureId}-${viewport}`,
    captureType: route.captureType ?? "PAGE",
    captureTitle: route.captureTitle ?? route.pageTitle ?? route.viewId,
    pageTitle: route.pageTitle ?? null,
    width: VIEWPORTS[viewport].width,
    height: VIEWPORTS[viewport].height,
    isMobile: VIEWPORTS[viewport].isMobile,
    hasTouch: VIEWPORTS[viewport].hasTouch,
    captureKey: buildCaptureKey({
      routePattern: route.routePattern,
      viewId: route.viewId,
      sessionProfile: route.sessionProfile,
      viewport,
      captureId,
    }),
    }));
  });
}

export function validateRoleStorageStates(targets, env = process.env, cwd = repoRoot) {
  const missing = [];
  for (const profile of new Set(targets.map(({ sessionProfile }) => sessionProfile).filter((value) => value !== "anonymous"))) {
    const statePath = getStorageStatePathForProfile(profile, env, cwd);
    if (!statePath || !existsSync(statePath)) {
      missing.push(profile);
      continue;
    }
    try {
      const state = JSON.parse(readFileSync(statePath, "utf8"));
      if (!Array.isArray(state.cookies) || !Array.isArray(state.origins)) missing.push(profile);
    } catch { missing.push(profile); }
  }
  if (missing.length) throw new Error(`Missing or invalid authorized E2E storage state for role(s): ${missing.join(", ")}.`);
  return true;
}

export function getStorageStatePathForProfile(profile, env = process.env, cwd = repoRoot) {
  if (profile === "anonymous") return null;
  const explicitName = AUTH_STATE_ENV[profile];
  const explicit = explicitName ? env[explicitName]?.trim() : null;
  if (explicit) return path.resolve(cwd, explicit);
  if (profile !== "benevole") return null;
  const legacy = env.SCREENSHOT_STORAGE_STATE?.trim()
    || env.CAPTURE_STORAGE_STATE?.trim()
    || env.PLAYWRIGHT_STORAGE_STATE?.trim();
  if (legacy) return path.resolve(cwd, legacy);
  const campaignId = env.CMM_E2E_CLERK_CAMPAIGN_ID?.trim();
  if (campaignId) {
    const officialState = resolveClerkRunArtifacts(campaignId, cwd).authState;
    if (existsSync(officialState)) return officialState;
  }
  return null;
}

export function getRunFingerprint({ options, targets, repositorySha, runtimeSha = repositorySha, runtimeBuildManifestSha256 = null, manifestSha }) {
  return sha256(JSON.stringify({
    repositorySha,
    runtimeSha,
    runtimeBuildManifestSha256,
    manifestSha,
    mode: options.mode,
    displayMode: options.displayMode,
    locale: options.locale,
    theme: options.theme,
    browser: options.browser,
    baseOrigin: options.baseUrl,
    targets: targets.map(({ captureKey, route, sessionProfile, viewport }) => ({ captureKey, route, sessionProfile, viewport })),
  }));
}

export function assertFinalPage({ finalUrl, targetUrl, responseStatus, responseUrl = null, redirected = false, expectedQuery = {}, expectedAnchor = "", expectedAccess = null, bodyText = "", gateVisible = false, expectedPath = null }) {
  const final = new URL(finalUrl);
  const target = new URL(targetUrl);
  if (redirected) throw new Error("Navigation followed an HTTP redirect.");
  if (final.origin !== target.origin || final.pathname !== target.pathname) {
    throw new Error("Unexpected final URL does not match the requested route.");
  }
  if (expectedPath && final.pathname !== expectedPath) throw new Error("Page identity mismatch.");
  if (final.search !== target.search || final.hash !== target.hash) throw new Error("Final URL changed its requested query or anchor.");
  if (responseUrl && new URL(responseUrl).pathname !== target.pathname) throw new Error("Navigation response came from an unexpected route.");
  if (responseStatus < 200 || responseStatus >= 300) throw new Error(`Navigation returned HTTP ${responseStatus}.`);
  if (/\/(?:sign-in|sign-up)(?:\/|$)/iu.test(final.pathname) && !/\/(?:sign-in|sign-up)(?:\/|$)/iu.test(target.pathname)) {
    throw new Error("Unexpected authentication screen.");
  }
  for (const [key, value] of Object.entries(expectedQuery)) {
    if (final.searchParams.get(key) !== value) throw new Error(`Active view mismatch for ${key}.`);
  }
  if (expectedAnchor && final.hash !== expectedAnchor) throw new Error("Active anchor mismatch.");
  if (/\b(?:page not found|internal server error|application error)\b/iu.test(bodyText)) {
    throw new Error("The page rendered an error screen.");
  }
  const expectedAuthEntry = /\/(?:sign-in|sign-up)(?:\/|$)/iu.test(target.pathname);
  if (expectedAccess && /locked|refused|anonymous/iu.test(expectedAccess)) {
    if (!gateVisible && !/connexion requise|accès réservé|accès refusé|non autorisé|sign in|required authentication|not authorized/iu.test(bodyText)) {
      throw new Error("Expected anonymous access gate was not rendered.");
    }
  } else if (!expectedAuthEntry && (gateVisible || /connexion requise|accès réservé|accès refusé|non autorisé|sign in required|not authorized/iu.test(bodyText))) {
    throw new Error("The authenticated session did not pass the page access gate.");
  }
  return true;
}

export async function assertActiveSubview(page, target) {
  const expectedDom = target.activeSubview;
  if (expectedDom) {
    const locator = page.locator(expectedDom.selector).first();
    if (typeof locator.waitFor === "function") await locator.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
    if (!(await locator.count())) throw new Error(`Subview evidence selector is missing: ${expectedDom.selector}.`);
    if (expectedDom.selector.includes("aria-current")) {
      const current = await locator.getAttribute("aria-current");
      if (!current || current === "false") throw new Error("Expected subview control is not marked aria-current.");
    }
    if (expectedDom.selector.includes("aria-selected")) {
      const selected = await locator.getAttribute("aria-selected");
      if (selected !== "true") throw new Error("Expected subview control is not marked aria-selected.");
    }
    if (expectedDom.selector.includes("aria-expanded")) {
      const expanded = await locator.getAttribute("aria-expanded");
      if (expanded !== "true") throw new Error("Expected subview control is not expanded.");
    }
    if (expectedDom.attribute) {
      const actual = await locator.getAttribute(expectedDom.attribute.attribute ?? "href");
      if (!actual || !actual.toLocaleLowerCase("fr-FR").includes(String(expectedDom.attribute.contains ?? expectedDom.attribute.value ?? "").toLocaleLowerCase("fr-FR"))) {
        throw new Error(`Subview evidence attribute does not match ${expectedDom.attribute.value ?? expectedDom.attribute.contains}.`);
      }
    }
    if (expectedDom.text) {
      const actual = (await locator.innerText().catch(() => "")).trim();
      if (!actual.toLocaleLowerCase("fr-FR").includes(expectedDom.text.toLocaleLowerCase("fr-FR"))) throw new Error(`Subview evidence text does not include ${expectedDom.text}.`);
    }
    const controlledPanel = await locator.getAttribute("aria-controls").catch(() => null);
    if (expectedDom.panel || controlledPanel) {
      const declaredSelector = expectedDom.panel?.selector?.trim();
      const genericPanel = declaredSelector && ["main", "[role=main]", '[role="main"]', "[role='main']"].includes(declaredSelector);
      if (genericPanel && !controlledPanel && !expectedDom.panel?.text) throw new Error("Subview panel evidence cannot rely only on a generic main container.");
      const panelSelector = controlledPanel
        ? `#${String(controlledPanel).replace(/[^a-zA-Z0-9_-]/gu, "\\$&")}`
        : declaredSelector;
      if (!panelSelector) throw new Error("Subview panel needs a controlled panel or a specific selector.");
      const panel = page.locator(panelSelector).first();
      if (typeof panel.waitFor === "function") await panel.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
      if (!(await panel.count()) || !(await panel.isVisible())) throw new Error(`Subview panel is not visible: ${panelSelector}.`);
      const panelText = (await panel.innerText().catch(() => "")).trim();
      if (!panelText) throw new Error(`Subview panel is empty: ${panelSelector}.`);
      if (expectedDom.panel?.text && !panelText.toLocaleLowerCase("fr-FR").includes(expectedDom.panel.text.toLocaleLowerCase("fr-FR"))) {
        throw new Error(`Subview panel does not include ${expectedDom.panel.text}.`);
      }
    }
  }
  const tabEntry = Object.entries(target.expectedQuery ?? {}).find(([key]) => key.toLowerCase() === "tab");
  if (tabEntry && !expectedDom) {
    const [key, expected] = tabEntry;
    const active = page.locator('[role="tab"][aria-selected="true"], [role="tab"][data-state="active"], [role="tab"][aria-current="page"], [role="tab"][aria-current="location"], a[aria-current="page"], a[aria-current="location"], button[data-state="active"]').first();
    if (!(await active.count())) throw new Error(`Active tab ${key}=${expected} is not exposed by the page.`);
    const evidence = [
      await active.getAttribute("href"),
      await active.getAttribute("aria-controls"),
      await active.getAttribute("data-value"),
      await active.innerText().catch(() => ""),
    ].filter(Boolean).join(" ").toLocaleLowerCase("fr-FR");
    const accepted = [String(expected), decodeURIComponent(String(expected))].map((value) => value.toLocaleLowerCase("fr-FR"));
    if (!accepted.some((value) => evidence.includes(value))) throw new Error(`Active tab does not match ${key}=${expected}.`);
  }
  if (target.expectedAnchor && !(await page.evaluate((id) => Boolean(document.getElementById(id)), target.expectedAnchor.slice(1)))) {
    throw new Error(`Expected anchor ${target.expectedAnchor} is missing.`);
  }
  if (target.pageIdentity?.expectedPath && new URL(page.url()).pathname !== target.pageIdentity.expectedPath) {
    throw new Error("Page identity mismatch.");
  }
  return true;
}

const ACTIVE_PROFILE_LABELS = {
  benevole: "Bénévole", coordinateur: "Coordinateur", scientifique: "Scientifique",
  entreprise: "Entreprise", elu: "Élu", admin: "Administrateur", max: "IMU",
};

export async function assertCaptureDomEvidence(page, target) {
  const identity = target.pageIdentity?.dom ?? { selector: "main", visible: true, nonEmptyText: true };
  const root = page.locator(identity.selector).first();
  if (!(await root.count())) throw new Error(`Page identity DOM selector is missing: ${identity.selector}.`);
  if (identity.visible !== false && root.isVisible && !(await root.isVisible())) throw new Error("Page identity DOM root is not visible.");
  if (identity.nonEmptyText !== false && !(await root.innerText().catch(() => "")).trim()) throw new Error("Page identity DOM root contains no visible text.");
  const heading = page.locator(identity.headingSelector ?? "main h1, [role='main'] h1").first();
  if (!(await heading.count()) || (heading.isVisible && !(await heading.isVisible()))) throw new Error("Page identity heading is missing or hidden.");
  const headingText = (await heading.innerText().catch(() => "")).trim();
  if (!headingText) throw new Error("Page identity heading contains no visible text.");
  if (identity.headingText && !headingText.toLocaleLowerCase("fr-FR").includes(identity.headingText.toLocaleLowerCase("fr-FR"))) {
    throw new Error(`Page identity heading does not match ${identity.headingText}.`);
  }
  if (target.localQaOnly) {
    const bodyText = (await page.locator("body").innerText().catch(() => "")).toLocaleLowerCase("fr-FR");
    if (!bodyText.includes("outil qa") || !bodyText.includes("aperçu local")) {
      throw new Error("The local QA-only harness marker is missing from the rendered page.");
    }
  }

  const expectedRole = target.expectedRole ?? target.assertionPlan?.role?.expectedProfile;
  const profileMenu = page.locator('button[aria-label="Menu du profil actif"], button[aria-label="Active profile menu"]').first();
  const mobileAccountMenu = page.locator('button[aria-label="Menu du compte"], button[aria-label="Account menu"]').first();
  const profileMenuCount = await profileMenu.count();
  const mobileMenuCount = await mobileAccountMenu.count();
  const menuCount = profileMenuCount + mobileMenuCount;
  if (expectedRole === "anonymous" && menuCount) throw new Error("Anonymous capture unexpectedly rendered an active account role.");
  if (expectedRole === "authenticated" && !menuCount) throw new Error("Authenticated capture has no visible account-role evidence.");
  if (ACTIVE_PROFILE_LABELS[expectedRole]) {
    const preferredMenu = target.viewport === "mobile" ? mobileAccountMenu : profileMenu;
    const fallbackMenu = target.viewport === "mobile" ? profileMenu : mobileAccountMenu;
    const preferredVisible = await preferredMenu.count() && (!preferredMenu.isVisible || await preferredMenu.isVisible());
    const menuTrigger = preferredVisible ? preferredMenu : fallbackMenu;
    if (!(await menuTrigger.count()) || (menuTrigger.isVisible && !(await menuTrigger.isVisible()))) {
      throw new Error(`Active role ${expectedRole} has no visible profile-menu evidence.`);
    }
    let opened = false;
    try {
      let label = (await menuTrigger.innerText().catch(() => "")).trim();
      if (label && !label.includes(ACTIVE_PROFILE_LABELS[expectedRole])) {
        throw new Error(`Rendered active role does not match ${expectedRole}.`);
      }
      if (!label) {
        await menuTrigger.click();
        opened = true;
        const activeRoleItem = page.locator('[role="menuitemradio"][aria-checked="true"]').first();
        if (typeof activeRoleItem.waitFor === "function") await activeRoleItem.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
        if (!(await activeRoleItem.count())) throw new Error(`Active role ${expectedRole} is not exposed by the profile menu.`);
        if (await activeRoleItem.getAttribute("aria-checked") !== "true") throw new Error("Active profile menu item is not marked as selected.");
        label = (await activeRoleItem.innerText().catch(() => "")).trim();
      }
      if (!label.includes(ACTIVE_PROFILE_LABELS[expectedRole])) throw new Error(`Rendered active role does not match ${expectedRole}.`);
    } finally {
      if (opened) await menuTrigger.click();
    }
  }
  return true;
}

export async function runCaptureActions(page, actions = []) {
  for (const action of actions) {
    if (action.type !== "click" || !["button", "tab"].includes(action.role) || !action.name || /^(?:enregistrer|publier|supprimer|confirmer|save|publish|delete|confirm)/iu.test(action.name)) {
      throw new Error("Capture action is not an allowed non-mutating button or tab interaction.");
    }
    await page.getByRole(action.role, { name: action.name, exact: true }).click();
  }
  return true;
}

export async function installRejectedCookieConsent(context, baseUrl) {
  const rejectedState = createRejectedCookieConsentStorageState(baseUrl);
  if (!rejectedState) return false;
  await context.addCookies(rejectedState.cookies);
  for (const originState of rejectedState.origins) {
    await context.addInitScript(({ origin, entries }) => {
      if (window.location.origin !== origin) return;
      for (const entry of entries) window.localStorage.setItem(entry.name, entry.value);
    }, { origin: originState.origin, entries: originState.localStorage });
  }
  return true;
}

export async function seedCapturePreferences(context, { baseUrl = "http://localhost:3000", locale = "fr-FR", displayMode = "exhaustif", theme = "mixed" } = {}) {
  const origin = new URL(baseUrl).origin;
  await context.addCookies([
    { name: "cleanmymap.locale", value: locale.toLowerCase().startsWith("fr") ? "fr" : locale.split("-")[0], url: origin },
    { name: "cleanmymap.display_mode", value: displayMode, url: origin },
  ]);
  await context.addInitScript(({ origin, storedLocale, storedDisplayMode, storedTheme }) => {
    if (window.location.origin !== origin) return;
    window.localStorage.setItem("cleanmymap.locale", storedLocale);
    window.localStorage.setItem("cleanmymap.display_mode", storedDisplayMode);
    window.localStorage.setItem("cleanmymap.theme", storedTheme);
    window.localStorage.removeItem("cleanmymap.display_mode_pending_sync");
  }, { origin, storedLocale: locale.toLowerCase().startsWith("fr") ? "fr" : locale.split("-")[0], storedDisplayMode: displayMode, storedTheme: theme });
}

async function waitForRenderedPageCondition(page, predicate, { timeoutMs, selector, kind, message }) {
  try {
    await page.waitForFunction(predicate, undefined, { timeout: timeoutMs });
  } catch {
    const blockers = await page.locator(selector).evaluateAll((elements, diagnosticKind) => {
      const isRendered = (element) => {
        if (!element.isConnected || element.getClientRects().length === 0) return false;
        for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
          const style = window.getComputedStyle(ancestor);
          if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
        }
        return true;
      };
      return elements.filter(isRendered).slice(0, 20).map((element) => {
        const panel = element.closest("[role='tabpanel']");
        const tabLabel = panel?.getAttribute("aria-labelledby")?.match(/-tab-([a-z0-9-]+)$/iu)?.[1];
        const testId = element.getAttribute("data-testid");
        return {
          kind: diagnosticKind,
          tag: element.tagName.toLowerCase(),
          role: element.getAttribute("role") || undefined,
          testId: testId && /^[a-z][a-z0-9_-]{0,60}$/iu.test(testId) ? testId : undefined,
          panelTab: tabLabel,
          ...(diagnosticKind === "image" ? { complete: element.complete, naturalWidth: element.naturalWidth } : {}),
          ...(diagnosticKind === "canvas" ? { width: element.width, height: element.height } : {}),
          ...(diagnosticKind === "map" ? {
            loadedTiles: element.querySelectorAll("img.leaflet-tile, .leaflet-tile-loaded img").length,
            canvas: Boolean(element.querySelector("canvas")),
            vectorMarks: Boolean(element.querySelector("svg path, svg circle, svg rect, svg polyline")),
            localSyntheticBase: Boolean(element.querySelector('[aria-label="Fond cartographique synthétique local"]')),
          } : {}),
        };
      });
    }, kind);
    throw new Error(`${message} (${timeoutMs} ms); rendered blockers: ${JSON.stringify(blockers)}.`);
  }
}

export async function waitForPageReadiness(page, timeoutMs = DEFAULT_TIMEOUT_MS, requireGraphics = true, phase = "stable") {
  await page.waitForLoadState("domcontentloaded", { timeout: timeoutMs });
  await page.waitForLoadState("networkidle", { timeout: Math.min(timeoutMs, 8_000) }).catch(() => undefined);
  await page.locator("main, [role='main']").first().waitFor({ state: "visible", timeout: timeoutMs });
  await page.waitForFunction(() => !document.fonts || document.fonts.status === "loaded", undefined, { timeout: timeoutMs });
  await page.evaluate(async () => { if (document.fonts) await document.fonts.ready; });
  await page.waitForFunction(() => ["fr", "en"].includes(document.documentElement.lang), undefined, { timeout: timeoutMs });
  if (phase === "initial") return;
  await waitForRenderedPageCondition(page, () => {
    const isRendered = (element) => {
      if (!element.isConnected || element.getClientRects().length === 0) return false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    return [...document.querySelectorAll("[aria-busy='true'], [data-loading='true']")].every((element) => !isRendered(element));
  }, { timeoutMs, selector: "[aria-busy='true'], [data-loading='true']", kind: "loading", message: "Rendered loading state did not settle" });
  await page.evaluate(async () => {
    const isRendered = (element) => {
      if (!element.isConnected || element.getClientRects().length === 0) return false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    const images = [...document.images].filter(isRendered);
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  });
  await waitForRenderedPageCondition(page, () => {
    const isRendered = (element) => {
      if (!element.isConnected || element.getClientRects().length === 0) return false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    return [...document.images].filter(isRendered).every((image) => image.complete);
  }, { timeoutMs, selector: "img", kind: "image", message: "Rendered images did not finish loading" });
  if (requireGraphics) await page.waitForFunction(() => {
    const isRendered = (element) => {
      if (!element.isConnected || element.getClientRects().length === 0) return false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    const canvases = [...document.querySelectorAll("canvas")];
    const visible = canvases.filter(isRendered);
    return visible.every((canvas) => {
      if (canvas.width <= 0 || canvas.height <= 0) return false;
      const context2d = canvas.getContext("2d", { willReadFrequently: true });
      let pixels;
      if (context2d) {
        const x = Math.max(0, Math.floor(canvas.width / 2) - 8);
        const y = Math.max(0, Math.floor(canvas.height / 2) - 8);
        pixels = context2d.getImageData(x, y, Math.min(16, canvas.width - x), Math.min(16, canvas.height - y)).data;
      } else {
        const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
        if (!gl) return false;
        const width = Math.min(16, canvas.width);
        const height = Math.min(16, canvas.height);
        pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      }
      let first = null;
      let varied = false;
      for (let index = 0; index < pixels.length; index += 4) {
        const color = pixels[index + 3] === 0 ? "transparent" : `${pixels[index]},${pixels[index + 1]},${pixels[index + 2]}`;
        if (first === null) first = color;
        else if (color !== first) { varied = true; break; }
      }
      return varied;
    });
  }, undefined, { timeout: timeoutMs }).catch(async () => {
    const blockers = await page.locator("canvas").evaluateAll((canvases) => {
      const isRendered = (element) => element.isConnected && element.getClientRects().length > 0 && !element.closest("[hidden]");
      return canvases.filter(isRendered).slice(0, 20).map((canvas) => ({ tag: "canvas", width: canvas.width, height: canvas.height }));
    });
    throw new Error(`Rendered canvas graphics did not settle (${timeoutMs} ms); rendered blockers: ${JSON.stringify(blockers)}.`);
  });
  if (requireGraphics) await waitForRenderedPageCondition(page, () => {
    const isRendered = (element) => {
      if (!element.isConnected || element.getClientRects().length === 0) return false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    const maps = [...document.querySelectorAll(".leaflet-container, .maplibregl-map, .mapboxgl-map, [data-map-container]")];
    return maps.filter(isRendered).every((map) => {
      const loadedTiles = [...map.querySelectorAll("img.leaflet-tile, .leaflet-tile-loaded img")].some((image) => image.complete && image.naturalWidth > 0);
      const canvas = map.querySelector("canvas");
      const vector = map.querySelector("svg path, svg circle, svg rect, svg polyline");
      const localSyntheticBase = map.querySelector('[aria-label="Fond cartographique synthétique local"]');
      return loadedTiles || Boolean(canvas && canvas.width > 0 && canvas.height > 0) || Boolean(vector) || Boolean(localSyntheticBase && isRendered(localSyntheticBase));
    });
  }, { timeoutMs, selector: ".leaflet-container, .maplibregl-map, .mapboxgl-map, [data-map-container]", kind: "map", message: "Rendered maps did not finish rendering" });
  if (requireGraphics) {
    const emptyGraphics = await page.locator("svg").evaluateAll((nodes) => {
      const isRendered = (element) => {
        if (!element.isConnected || element.getClientRects().length === 0) return false;
        for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
          const style = window.getComputedStyle(ancestor);
          if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
        }
        return true;
      };
      return nodes.filter((svg) => isRendered(svg) && svg.childElementCount === 0).length;
    });
    if (emptyGraphics) throw new Error(`Visible chart or vector graphic is empty (${emptyGraphics}).`);
    const emptyCharts = await page.locator("svg").evaluateAll((nodes) => {
      const isRendered = (element) => {
        if (!element.isConnected || element.getClientRects().length === 0) return false;
        for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
          const style = window.getComputedStyle(ancestor);
          if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
        }
        return true;
      };
      return nodes.filter((svg) => isRendered(svg) && !svg.querySelector("path, rect, line, circle, polyline, polygon, g [data-value], [data-chart-series]")).length;
    });
    if (emptyCharts) throw new Error(`Visible chart has no rendered series or data marks (${emptyCharts}).`);
  }
  const badImages = await page.locator("img").evaluateAll((images) => {
    const isRendered = (element) => {
      if (!element.isConnected || element.getClientRects().length === 0) return false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.hidden || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    return images.filter((image) => isRendered(image) && image.complete && image.naturalWidth === 0).map(() => "rendered image failed to load");
  });
  if (badImages.length) throw new Error(`Visible image failed to load (${badImages.length}).`);
}

export async function scrollPageWithInput(page, { maxDurationMs = 45_000, settleMs = 220, mobile = false } = {}) {
  const started = Date.now();
  let lastHeight = 0;
  let stableAtBottom = 0;
  const step = Math.max(480, Math.floor((await page.evaluate(() => window.innerHeight)) * 0.8));
  while (Date.now() - started < maxDurationMs) {
    const metrics = await page.evaluate(() => ({
      height: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight),
      y: window.scrollY,
      viewport: window.innerHeight,
    }));
    if (metrics.height === lastHeight && metrics.y + metrics.viewport >= metrics.height - 2) stableAtBottom += 1;
    else stableAtBottom = 0;
    if (stableAtBottom >= 3) break;
    lastHeight = metrics.height;
    if (mobile) {
      const session = await page.context().newCDPSession(page);
      const x = Math.floor((await page.evaluate(() => window.innerWidth)) / 2);
      const startY = Math.floor(metrics.viewport * 0.78);
      const endY = Math.floor(metrics.viewport * 0.28);
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: startY, id: 1 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: endY, id: 1 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
    } else {
      await page.mouse.move(Math.floor((await page.evaluate(() => window.innerWidth)) / 2), Math.floor(metrics.viewport / 2));
      await page.mouse.wheel(0, step);
    }
    await page.waitForTimeout(settleMs);
  }
  if (Date.now() - started >= maxDurationMs) throw new Error("Progressive content did not settle before the scroll deadline.");
  const returnStarted = Date.now();
  let stagnantReturns = 0;
  while (Date.now() - returnStarted < maxDurationMs) {
    const y = await page.evaluate(() => window.scrollY);
    if (y <= 0) break;
    if (mobile) {
      const session = await page.context().newCDPSession(page);
      const x = Math.floor((await page.evaluate(() => window.innerWidth)) / 2);
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: Math.floor((await page.evaluate(() => window.innerHeight)) * 0.28), id: 1 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: Math.floor((await page.evaluate(() => window.innerHeight)) * 0.78), id: 1 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
    } else await page.mouse.wheel(0, -Math.max(step, y));
    await page.waitForTimeout(settleMs);
    const nextY = await page.evaluate(() => window.scrollY);
    stagnantReturns = nextY >= y - 1 ? stagnantReturns + 1 : 0;
    if (stagnantReturns >= 3) throw new Error("Page could not return to the top using real scroll input.");
  }
  if (Date.now() - returnStarted >= maxDurationMs || (await page.evaluate(() => window.scrollY)) > 0) {
    throw new Error("Returning to the top did not settle before the scroll deadline.");
  }
}

export async function encodeLosslessWebp(pngBuffer) {
  const source = await sharp(pngBuffer).metadata();
  if (!source.width || !source.height) throw new Error("Browser screenshot has no pixel dimensions.");
  const webpBuffer = await sharp(pngBuffer).webp({ lossless: true, effort: 6, smartSubsample: false }).toBuffer();
  const output = await sharp(webpBuffer).metadata();
  if (output.format !== "webp" || output.width !== source.width || output.height !== source.height) {
    throw new Error("Lossless WebP conversion changed the screenshot dimensions.");
  }
  return { webpBuffer, width: source.width, height: source.height };
}

export async function waitForScrollStability(page, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let priorHeight = -1;
  let stable = 0;
  while (Date.now() < deadline && stable < 3) {
    const height = await page.evaluate(() => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight));
    stable = height === priorHeight ? stable + 1 : 0;
    priorHeight = height;
    if (stable < 3) await page.waitForTimeout(300);
  }
  if (stable < 3) throw new Error("Page layout did not reach a stable height after deferred content loading.");
}

export function describeBrowserOptions(options, targets = []) {
  return {
    baseUrl: options.baseUrl,
    families: options.families,
    routes: [...new Set(targets.map(({ routePattern }) => routePattern).filter(Boolean))].sort(),
    roles: options.roles,
    subviews: options.subviews,
    types: options.types,
    browser: options.browser,
    locale: options.locale,
    mode: options.mode,
    displayMode: options.displayMode,
    theme: options.theme,
    viewports: options.viewports,
    concurrency: options.concurrency,
    retries: options.retries,
  };
}

const CHECKPOINT_RENAME_RETRY_DELAYS_MS = Object.freeze([20, 50, 100, 200, 400]);

export async function renameCheckpointWithRetry(source, destination, {
  rename = fs.rename,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  platform = process.platform,
} = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(source, destination);
      return;
    } catch (error) {
      if (platform !== "win32" || error?.code !== "EPERM" || attempt >= CHECKPOINT_RENAME_RETRY_DELAYS_MS.length) throw error;
      await sleep(CHECKPOINT_RENAME_RETRY_DELAYS_MS[attempt]);
    }
  }
}

async function writeCheckpoint(filePath, data) {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx" });
  await renameCheckpointWithRetry(temporary, filePath);
}

export function sanitizeMessage(error, target = null) {
  let message = String(error?.message ?? error).replace(/https?:\/\/[^\s]+/gu, "[URL redacted]");
  for (const [name, value] of Object.entries(target?.expectedQuery ?? {})) {
    if (SENSITIVE_URL_PARAMETER.test(name) && value) message = message.replaceAll(String(value), "[redacted]");
  }
  if (target?.routePattern && target?.route) {
    const patterns = target.routePattern.split("/");
    const actual = new URL(target.route, "http://capture.invalid").pathname.split("/");
    for (let index = 0; index < patterns.length; index += 1) {
      const parameter = patterns[index].match(/^\[(?:\.\.\.)?([^\]]+)\]$/u)?.[1];
      if (parameter && SENSITIVE_URL_PARAMETER.test(parameter) && actual[index]) {
        message = message.replaceAll(decodeURIComponent(actual[index]), "[redacted]").replaceAll(actual[index], "[redacted]");
      }
    }
  }
  message = message.replace(/((?:[?&]|\b)(?:token|invite|session|receipt|proof|secret|email|user|key|auth|credential|code)=)[^&#\s]+/giu, "$1[redacted]");
  return message.slice(0, 500);
}

async function hashFile(filePath) {
  return sha256(await fs.readFile(filePath));
}

export async function planResumeTargets(targets, captures, runDir, runManifest, verifiedRuntimeAttestation) {
  const remaining = [];
  for (const target of targets) {
    const saved = captures[target.captureKey];
    if (saved?.status === "success" && saved.artifacts?.length) {
      const valid = await Promise.all(saved.artifacts.map((artifact) => verifyCaptureArtifact(runDir, artifact, target, runManifest, verifiedRuntimeAttestation)));
      if (valid.every(Boolean)) continue;
      saved.status = "failed";
      saved.error = "Previously successful image or provenance sidecar failed integrity verification.";
    }
    remaining.push(target);
  }
  return remaining;
}

export async function writeCaptureArtifact(runDir, relativePath, contents) {
  const targetPath = path.resolve(runDir, relativePath);
  const relative = path.relative(runDir, targetPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Capture artifact path escaped its run directory.");
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, contents, { flag: "wx" });
  return targetPath;
}

async function readCaptureArtifact(runDir, relativePath, maxBytes = Number.MAX_SAFE_INTEGER) {
  if (typeof relativePath !== "string" || !relativePath) throw new Error("Capture artifact path is missing.");
  const root = await fs.realpath(runDir);
  const targetPath = resolvePathWithinRoot(root, relativePath, { label: "capture artifact" });
  const { bytes } = await readFileNoFollow(targetPath, { maxBytes, label: "capture artifact" });
  return bytes;
}

export async function verifyCaptureArtifact(runDir, artifact, target, runManifest, verifiedRuntimeAttestation) {
  try {
    if (!/^[a-f0-9]{64}$/iu.test(artifact?.sha256 ?? "")
      || !/^[a-f0-9]{64}$/iu.test(artifact?.provenanceSha256 ?? "")
      || !/^[a-f0-9]{40}$/iu.test(runManifest?.runtimeSha ?? "")
      || !artifact?.provenance) return false;
    const [imageBytes, provenanceBytes] = await Promise.all([
      readCaptureArtifact(runDir, artifact.image),
      readCaptureArtifact(runDir, artifact.provenance, 32 * 1024),
    ]);
    if (sha256(imageBytes) !== artifact.sha256 || sha256(provenanceBytes) !== artifact.provenanceSha256) return false;
    const provenance = JSON.parse(provenanceBytes.toString("utf8"));
    const technicalEvidence = await inspectCaptureImageTechnicalEvidence(imageBytes, provenance, target.viewport);
    if (!technicalEvidence.valid) return false;
    return provenance.schemaVersion === 1
      && provenance.captureKey === target.captureKey
      && provenance.image === artifact.image
      && provenance.imageSha256 === artifact.sha256
      && provenance.runtimeSha === runManifest.runtimeSha
      && runManifest.runtimeSha === verifiedRuntimeAttestation?.runtimeSha
      && runManifest.checkoutSha === verifiedRuntimeAttestation?.checkoutSha
      && runManifest.runtimeAttestation?.runtimeAttested === verifiedRuntimeAttestation?.runtimeAttested
      && runManifest.runtimeAttestation?.candidateTreeSha === verifiedRuntimeAttestation?.candidateTreeSha
      && runManifest.runtimeAttestation?.candidateAttestationMethod === verifiedRuntimeAttestation?.candidateAttestationMethod
      && runManifest.runtimeAttestation?.buildId === verifiedRuntimeAttestation?.buildId
      && runManifest.runtimeAttestation?.buildManifestSha256 === verifiedRuntimeAttestation?.buildManifestSha256
      && runManifest.captures?.[target.captureKey]?.status === "success"
      && isRuntimeAttestationValid(runManifest, verifiedRuntimeAttestation?.candidateTreeSha)
      && provenance.routePattern === target.routePattern
      && provenance.capture_id === target.capture_id
      && provenance.surface_id === target.surfaceId
      && provenance.captureType === target.captureType
      && provenance.captureTitle === target.captureTitle
      && provenance.activeView === target.viewId
      && provenance.role === target.sessionProfile
      && provenance.viewport?.name === target.viewport
      && isCaptureToolEvidenceValid(provenance, await hashFile(fileURLToPath(import.meta.url)))
      && isRuntimeAttestationSidecarValid(runManifest, provenance, verifiedRuntimeAttestation?.candidateTreeSha)
      && isRuntimeSourceEvidenceValid(provenance, target.runtimeSource, await hashCaptureRuntimeSource(repoRoot, target.runtimeSource));
  } catch { return false; }
}

function browserContextOptions(target, storageState) {
  const viewport = VIEWPORTS[target.viewport];
  const device = target.viewport === "mobile" ? devices["Pixel 7"] : {};
  return {
    ...device,
    baseURL: target.baseUrl,
    locale: target.locale ?? "fr-FR",
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
    storageState: storageState || undefined,
  };
}

export async function assertCapturePreferences(page, localConsentSeeded, options, localQaOnly = false) {
  if (!localQaOnly && !localConsentSeeded) await dismissRejectedCookieBanner(page);
  const state = await page.evaluate(() => {
    let consent = null;
    try { consent = JSON.parse(localStorage.getItem("cleanmymap_cookie_consent") ?? "null"); } catch { /* malformed app state is rejected below */ }
    return {
      consent: consent?.choice ?? null,
      analytics: consent?.analytics ?? null,
      theme: localStorage.getItem("cleanmymap.theme"),
      documentTheme: document.documentElement.getAttribute("data-theme"),
      displayMode: localStorage.getItem("cleanmymap.display_mode"),
      documentDisplayMode: document.documentElement.getAttribute("data-display-mode"),
      locale: localStorage.getItem("cleanmymap.locale"),
      documentLocale: document.documentElement.lang,
      preferenceCookies: document.cookie,
    };
  });
  const expectedLocale = options.locale.toLowerCase().startsWith("fr") ? "fr" : options.locale.split("-")[0];
  if (localQaOnly) {
    if (state.documentTheme !== options.theme || state.documentDisplayMode !== options.displayMode || state.documentLocale !== expectedLocale) {
      throw new Error("Local QA DOM preferences do not match the capture contract.");
    }
    if (state.consent || state.analytics !== null || state.theme !== null || state.displayMode !== null || state.locale !== null
      || state.preferenceCookies.split(";").some((entry) => {
        const name = entry.trim().split("=", 1)[0];
        return name?.startsWith("cleanmymap.") || name === "cookie_consent";
      })) {
      throw new Error("Local QA capture unexpectedly persisted preferences or consent.");
    }
    return;
  }
  if (state.consent !== "rejected" || state.analytics !== false) throw new Error("Cookie rejection was not persisted before capture.");
  if (state.theme !== options.theme || state.documentTheme !== options.theme) throw new Error("The requested theme is not active.");
  if (state.displayMode !== options.displayMode || state.documentDisplayMode !== options.displayMode) throw new Error("The requested display mode is not active.");
  if (state.locale !== expectedLocale || state.documentLocale !== expectedLocale) throw new Error("The requested locale is not active.");
  const cookies = new Map(state.preferenceCookies.split(";").map((entry) => entry.trim().split("=")).filter(([name]) => name));
  if (cookies.get("cleanmymap.display_mode") !== options.displayMode || cookies.get("cleanmymap.locale") !== expectedLocale) {
    throw new Error("The requested locale or display mode cookie is not active.");
  }
}

async function captureTarget(browser, target, options, runDir, runManifest, verifiedRuntimeAttestation, persist) {
  let attemptsInThisRun = 0;
  const capture = runManifest.captures[target.captureKey];
  if (capture.status === "success" && capture.artifacts?.length) {
    const valid = await Promise.all(capture.artifacts.map((artifact) => verifyCaptureArtifact(runDir, artifact, target, runManifest, verifiedRuntimeAttestation)));
    if (valid.every(Boolean)) return;
    capture.status = "failed";
    capture.error = "Previously successful image or provenance sidecar failed integrity verification.";
    await persist();
  }

  while (attemptsInThisRun <= options.retries) {
    attemptsInThisRun += 1;
    capture.attempts = (capture.attempts ?? 0) + 1;
    capture.status = "running";
    capture.error = null;
    await persist();
    let context;
    try {
      const storageState = getStorageStatePathForProfile(target.sessionProfile, options.env);
      if (target.sessionProfile !== "anonymous") {
        if (!storageState || !existsSync(storageState)) throw new Error(`Missing authorized E2E storage state for role ${target.sessionProfile}.`);
        const parsed = JSON.parse(readFileSync(storageState, "utf8"));
        if (!Array.isArray(parsed.cookies) || !Array.isArray(parsed.origins)) throw new Error(`Invalid E2E storage state for role ${target.sessionProfile}.`);
      }
      context = await browser.newContext(browserContextOptions({ ...target, baseUrl: options.baseUrl, locale: options.locale }, storageState));
      const localConsentSeeded = target.localQaOnly ? false : await installRejectedCookieConsent(context, options.baseUrl);
      if (!target.localQaOnly) await seedCapturePreferences(context, { ...options, baseUrl: options.baseUrl });
      const page = await context.newPage();
      page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
      const runtimeErrors = [];
      page.on("pageerror", (error) => runtimeErrors.push(sanitizeMessage(error, target)));
      const navigationUrl = new URL(target.route, options.baseUrl);
      const response = await page.goto(navigationUrl.toString(), { waitUntil: "domcontentloaded", timeout: DEFAULT_TIMEOUT_MS });
      let request = response?.request() ?? null;
      let redirected = false;
      while (request) {
        if (request.redirectedFrom()) redirected = true;
        request = request.redirectedFrom();
      }
      await waitForPageReadiness(page, DEFAULT_TIMEOUT_MS, false, "initial");
      await runCaptureActions(page, target.captureActions);
      if (target.captureActions?.length) await assertActiveSubview(page, target);
      await assertCapturePreferences(page, localConsentSeeded, options, target.localQaOnly);
      const finalUrl = page.url();
      const bodyText = await page.locator("body").innerText({ timeout: DEFAULT_TIMEOUT_MS });
      const mainText = await page.locator("main, [role='main']").first().innerText({ timeout: DEFAULT_TIMEOUT_MS });
      const gateVisible = await page.locator("[data-auth-gate-card], [data-access-denied], [data-forbidden]").evaluateAll((nodes) => nodes.some((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }));
      assertFinalPage({
        finalUrl,
        targetUrl: navigationUrl.toString(),
        responseStatus: response?.status() ?? 0,
        responseUrl: response?.url() ?? null,
        redirected,
        expectedQuery: target.expectedQuery,
        expectedAnchor: target.expectedAnchor,
        expectedAccess: target.expectedAccess,
        bodyText,
        gateVisible,
        expectedPath: target.pageIdentity?.expectedPath ?? target.expectedPath,
      });
      if (!bodyText.trim() || !mainText.trim()) throw new Error("The page identity/content region rendered no visible text.");
      await assertCaptureDomEvidence(page, target);
      await assertActiveSubview(page, target);
      const scale = await page.evaluate(() => ({
        visual: window.visualViewport?.scale ?? 1,
        device: window.devicePixelRatio,
      }));
      if (scale.visual !== 1 || scale.device !== 1) throw new Error("Capture zoom or device scale is not 100% / 1 CSS pixel.");
      await scrollPageWithInput(page, { mobile: target.isMobile });
      await waitForPageReadiness(page);
      await waitForScrollStability(page);
      const preCaptureUrl = page.url();
      const preCaptureBodyText = await page.locator("body").innerText({ timeout: DEFAULT_TIMEOUT_MS });
      const preCaptureGateVisible = await page.locator("[data-auth-gate-card], [data-access-denied], [data-forbidden]").evaluateAll((nodes) => nodes.some((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }));
      assertFinalPage({
        finalUrl: preCaptureUrl,
        targetUrl: navigationUrl.toString(),
        responseStatus: response?.status() ?? 0,
        responseUrl: response?.url() ?? null,
        redirected,
        expectedQuery: target.expectedQuery,
        expectedAnchor: target.expectedAnchor,
        expectedAccess: target.expectedAccess,
        bodyText: preCaptureBodyText,
        gateVisible: preCaptureGateVisible,
        expectedPath: target.pageIdentity?.expectedPath ?? target.expectedPath,
      });
      await assertCapturePreferences(page, localConsentSeeded, options, target.localQaOnly);
      await assertCaptureDomEvidence(page, target);
      await assertActiveSubview(page, target);
      const captureHeadingText = (await page.locator(target.pageIdentity?.dom?.headingSelector ?? "main h1, [role='main'] h1").first().innerText({ timeout: DEFAULT_TIMEOUT_MS })).trim();
      if (runtimeErrors.length) throw new Error(`Page runtime error: ${runtimeErrors[0]}`);

      const pngBuffer = await page.screenshot({ fullPage: true, type: "png" });
      const encoded = await encodeLosslessWebp(pngBuffer);
      if (encoded.width !== target.width) throw new Error(`Screenshot width ${encoded.width}px does not match ${target.width}px CSS viewport.`);
      const attemptName = `attempt-${capture.attempts}-${randomUUID().slice(0, 8)}`;
      const prefix = path.join("captures", `${sha256(target.captureKey).slice(0, 20)}-${target.viewport}-${target.viewId}`);
      const imageRelative = `${prefix}-${attemptName}.webp`;
      const provenanceRelative = `${prefix}-${attemptName}.provenance.json`;
      await writeCaptureArtifact(runDir, imageRelative, encoded.webpBuffer);
      const fileSha256 = sha256(encoded.webpBuffer);
      const sourceSha256 = await hashCaptureRuntimeSource(repoRoot, target.runtimeSource);
      if (!sourceSha256) throw new Error("Runtime source could not be safely attested.");
      const redactedFinalUrl = redactCaptureUrl(finalUrl, target);
      const provenance = {
        schemaVersion: 1,
        capturedAt: new Date().toISOString(),
        captureTool: CAPTURE_TOOL_NAME,
        captureToolSha256: await hashFile(fileURLToPath(import.meta.url)),
        route: redactedFinalUrl,
        routePattern: target.routePattern,
        ownerFiche: target.ownerFiche,
        runtimeSource: target.runtimeSource,
        runtimeSourceSha256: sourceSha256,
        ...createCaptureRuntimeSidecarEvidence(runManifest),
        manifestSha256: runManifest.manifestSha,
        browser: `${options.browser} ${browser.version()}`,
        locale: options.locale,
        mode: options.mode,
        displayMode: options.displayMode,
        theme: options.theme,
        language: options.locale,
        role: target.sessionProfile,
        viewport: {
          name: target.viewport,
          width: target.width,
          height: target.height,
          zoomPercent: 100,
          capturedPixelWidth: encoded.width,
          capturedPixelHeight: encoded.height,
        },
        activeView: target.viewId,
        capture_id: target.capture_id,
        captureType: target.captureType,
        captureTitle: target.captureTitle,
        pageTitle: target.pageTitle,
        surface_id: target.surfaceId,
        captureKey: target.captureKey,
        activeTab: target.expectedQuery?.tab ?? null,
        pageIdentity: { expectedPath: target.routePattern, runtimeSource: target.runtimeSource, ownerFiche: target.ownerFiche, mainContentPresent: Boolean(mainText.trim()), headingText: captureHeadingText },
        finalUrl: redactedFinalUrl,
        image: imageRelative,
        imageSha256: fileSha256,
        lossless: true,
        fullPage: true,
      };
      const provenanceBytes = Buffer.from(`${JSON.stringify(provenance, null, 2)}\n`);
      await writeCaptureArtifact(runDir, provenanceRelative, provenanceBytes);
      capture.status = "success";
      capture.error = null;
      capture.artifacts = [{ image: imageRelative, provenance: provenanceRelative, sha256: fileSha256, provenanceSha256: sha256(provenanceBytes), width: encoded.width, height: encoded.height }];
      capture.finalUrl = provenance.finalUrl;
      await persist();
      return;
    } catch (error) {
      capture.status = "failed";
      capture.error = sanitizeMessage(error, target);
      await persist();
      if (attemptsInThisRun > options.retries) throw error;
    } finally {
      await context?.close();
    }
  }
}

export async function runWithConcurrency(items, concurrency, worker) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    throw new Error(`Concurrency must be an integer from 1 to ${MAX_CONCURRENCY}.`);
  }
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      try { results[index] = { status: "fulfilled", value: await worker(items[index], index) }; }
      catch (reason) { results[index] = { status: "rejected", reason }; }
    }
  });
  await Promise.all(workers);
  return results;
}

export async function runCaptureCampaign(rawOptions = parseCaptureArgs()) {
  const options = { ...rawOptions, env: rawOptions.env ?? process.env };
  const selected = selectCaptureRoutes(screenCaptureRoutes, options);
  const targets = expandCaptureTargets(selected, options.viewports);
  if (options.dryRun) return { runId: options.runId ?? null, targets, totalTargets: targets.length, attestationRequired: true };
  const runtimeAttestation = await attestCaptureRuntime({ repositoryRoot: repoRoot, baseUrl: options.baseUrl, environment: options.env });
  validateRoleStorageStates(targets, options.env);
  const repositorySha = runtimeAttestation.checkoutSha;
  const manifestSha = sha256(readFileSync(manifestPath));
  const fingerprint = getRunFingerprint({ options, targets, repositorySha, runtimeSha: runtimeAttestation.runtimeSha, runtimeBuildManifestSha256: runtimeAttestation.buildManifestSha256, manifestSha });
  const runId = options.resumeRunId ?? options.runId ?? `${new Date().toISOString().replace(/[:.]/gu, "-")}-${randomUUID().slice(0, 8)}`;
  if (!safeRunId(runId)) throw new Error("Generated run identity is invalid.");
  const runRoot = getCaptureRunRoot(options.env.CMM_CANONICAL_REPO_ROOT ?? "");
  const runDir = resolvePathWithinRoot(runRoot, runId, { label: "capture run" });
  await fs.mkdir(runRoot, { recursive: true });
  if (!options.resumeRunId) await fs.mkdir(runDir, { recursive: false });
  const releaseRunLock = await acquireCaptureRunWriteLock(runDir);
  const runManifestPath = path.join(runDir, "run-manifest.json");
  let runManifest;

  try {
  if (options.resumeRunId) {
    runManifest = JSON.parse(await fs.readFile(runManifestPath, "utf8"));
    if (runManifest.runId !== runId || runManifest.manifestSha !== manifestSha) {
      throw new Error("Resume run identity or capture manifest does not match the stored run manifest.");
    }
    if (runManifest.schemaVersion === 1) {
      const legacyOptionKeys = ["baseUrl", "browser", "locale", "mode", "theme", "viewports", "concurrency", "retries"];
      const legacyOptionsMatch = legacyOptionKeys.every((key) => JSON.stringify(runManifest.options?.[key]) === JSON.stringify(describeBrowserOptions(options, targets)[key]));
      const savedKeys = Object.keys(runManifest.captures ?? {}).sort();
      const targetKeys = targets.map((target) => target.captureKey).sort();
      if (runManifest.repositorySha !== runtimeAttestation.checkoutSha || !legacyOptionsMatch
        || JSON.stringify(savedKeys) !== JSON.stringify(targetKeys)) {
        throw new Error("Legacy resume configuration does not match the attested checkout and selected captures.");
      }
      runManifest.schemaVersion = 2;
      runManifest.fingerprint = fingerprint;
      runManifest.checkoutSha = runtimeAttestation.checkoutSha;
      runManifest.runtimeSha = runtimeAttestation.runtimeSha;
      runManifest.runtimeAttestation = runtimeAttestation;
      runManifest.options = describeBrowserOptions(options, targets);
      await writeCheckpoint(runManifestPath, runManifest);
    } else if (runManifest.schemaVersion !== 2 || runManifest.fingerprint !== fingerprint
      || runManifest.runtimeSha !== runtimeAttestation.runtimeSha
      || runManifest.runtimeAttestation?.runtimeAttested !== runtimeAttestation.runtimeAttested
      || runManifest.runtimeAttestation?.candidateTreeSha !== runtimeAttestation.candidateTreeSha
      || runManifest.runtimeAttestation?.candidateAttestationMethod !== runtimeAttestation.candidateAttestationMethod
      || runManifest.runtimeAttestation?.buildId !== runtimeAttestation.buildId
      || runManifest.runtimeAttestation?.buildManifestSha256 !== runtimeAttestation.buildManifestSha256) {
      throw new Error("Resume configuration or attested runtime does not match the stored run manifest.");
    }
  } else {
    if (options.dryRun) return { runId, runDir, targets, totalTargets: targets.length };
    runManifest = {
      schemaVersion: 2,
      runId,
      status: "running",
      createdAt: new Date().toISOString(),
      repositorySha,
      checkoutSha: runtimeAttestation.checkoutSha,
      runtimeSha: runtimeAttestation.runtimeSha,
      runtimeAttestation,
      manifestSha,
      fingerprint,
      options: describeBrowserOptions(options, targets),
      visualReviews: [],
      selections: targets.map((target) => ({
        captureKey: target.captureKey,
        capture_id: target.capture_id,
        surface_id: target.surfaceId,
        captureType: target.captureType,
        captureTitle: target.captureTitle,
        route: redactCaptureUrl(new URL(target.route, options.baseUrl).toString(), target),
        sessionProfile: target.sessionProfile,
        viewport: target.viewport,
      })),
      captures: Object.fromEntries(targets.map((target) => [target.captureKey, { status: "pending", attempts: 0, artifacts: [] }])),
    };
    await writeCheckpoint(runManifestPath, runManifest);
  }
  runManifest.status = "running";
  await writeCheckpoint(runManifestPath, runManifest);

  let checkpoint = Promise.resolve();
  const persist = () => {
    checkpoint = checkpoint.then(() => writeCheckpoint(runManifestPath, runManifest));
    return checkpoint;
  };
  const remaining = await planResumeTargets(targets, runManifest.captures, runDir, runManifest, runtimeAttestation);
  if (options.dryRun) return { runId, runDir, targets: remaining, totalTargets: targets.length };
  if (!remaining.length) {
    runManifest.status = "completed";
    await persist();
    return { runId, runDir, totalTargets: targets.length, skippedCompleted: targets.length, succeeded: 0, failed: [] };
  }

  const launch = options.browser === "chrome" ? { channel: "chrome", headless: true } : { headless: true };
  const browser = await chromium.launch(launch);
  try {
    const outcomes = await runWithConcurrency(remaining, options.concurrency, async (target) => {
      await captureTarget(browser, target, options, runDir, runManifest, runtimeAttestation, persist);
      return target.captureKey;
    });
    runManifest.status = "completed";
    await persist();
    return {
      runId,
      runDir,
      totalTargets: targets.length,
      skippedCompleted: targets.length - remaining.length,
      succeeded: outcomes.filter((entry) => entry?.status === "fulfilled").length,
      failed: outcomes.flatMap((entry, index) => entry?.status === "rejected" ? [sanitizeMessage(entry.reason, remaining[index])] : []),
    };
  } finally {
    await browser.close();
  }
  } finally {
    await releaseRunLock();
  }
}

export const CAPTURE_HELP = `Usage: node documentation/pages_site/screen/capture-pages.mjs [options]
  --family <key[,key]>       Select documentation family
  --route <path[,path]>      Select route path or route pattern
  --role <profile[,profile]> Select session profile
  --subview <id[,id]>        Select documented capture views
  --type <type[,type]>       Select PAGE, SUBVIEW, COMPATIBILITY_RENDER, or QA
  --viewport desktop|mobile|both
  --browser chromium|chrome
  --concurrency 1..${MAX_CONCURRENCY}   Bounded worker count
  --retries 0..3             Retries per failed target
  --run-id <id>              Create a named, resumable run
  --resume <id>              Retry failed/pending targets from a prior run
  --dry-run                  Print selected targets without launching a browser`;

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const options = parseCaptureArgs();
    if (options.help) console.log(CAPTURE_HELP);
    else {
      const result = await runCaptureCampaign(options);
      console.log(JSON.stringify(result, null, 2));
      if (result.failed?.length) process.exitCode = 1;
    }
  } catch (error) {
    console.error(`CAPTURE_FAILED: ${sanitizeMessage(error)}`);
    process.exitCode = 1;
  }
}
