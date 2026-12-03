import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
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
import { captureManifest, screenCaptureRoutes } from "./capture-routes.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const manifestPath = path.join(screenRoot, "capture-manifest.json");
const runRoot = path.join(repoRoot, "artifacts", "validation", "pages-site-captures");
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
    viewports: ["desktop", "mobile"],
    browser: env.SCREENSHOT_BROWSER?.trim() || "chromium",
    concurrency: 2,
    retries: 1,
    resumeRunId: null,
    runId: null,
    dryRun: false,
    locale: "fr-FR",
    mode: "exhaustif",
    theme: "mixed",
    baseUrl: env.BASE_URL?.trim() || "http://localhost:3000",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const [name, inlineValue] = argv[index].split(/=(.*)/u, 2);
    if (name === "--dry-run") { options.dryRun = true; continue; }
    if (name === "--help" || name === "-h") { options.help = true; continue; }
    const known = new Set(["--family", "--route", "--role", "--viewport", "--browser", "--concurrency", "--retries", "--resume", "--run-id", "--base-url", "--mode"]);
    if (!known.has(name)) throw new Error(`Unknown option: ${name}`);
    const { value, nextIndex } = readOptionValue(argv, index, inlineValue, name);
    index = nextIndex;
    if (name === "--family") options.families.push(...splitFilter(value));
    else if (name === "--route") options.routes.push(...splitFilter(value));
    else if (name === "--role") options.roles.push(...splitFilter(value));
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
  if (base.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(base.hostname) || (base.port && base.port !== "3000") || base.pathname !== "/" || base.username || base.password) {
    throw new Error("Documentary captures require the local E2E origin http://localhost:3000 or http://127.0.0.1:3000.");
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
    return true;
  });
  if (!selected.length) throw new Error("The selected family, route, and role filters match no capture surface.");
  return selected;
}

export function expandCaptureTargets(routes, viewports) {
  return routes.flatMap((route) => viewports.map((viewport) => ({
    ...route,
    viewport,
    width: VIEWPORTS[viewport].width,
    height: VIEWPORTS[viewport].height,
    isMobile: VIEWPORTS[viewport].isMobile,
    hasTouch: VIEWPORTS[viewport].hasTouch,
    captureKey: [route.routePattern, route.viewId, route.sessionProfile, viewport].join("|")
      .replace(/[^A-Za-z0-9|._/-]/gu, "_"),
  })));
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

export function getRunFingerprint({ options, targets, repositorySha, manifestSha }) {
  return sha256(JSON.stringify({
    repositorySha,
    manifestSha,
    mode: options.mode,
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

  const expectedRole = target.expectedRole ?? target.assertionPlan?.role?.expectedProfile;
  const profileMenu = page.locator('button[aria-label="Menu du profil actif"], button[aria-label="Active profile menu"]').first();
  const menuCount = await profileMenu.count();
  if (expectedRole === "anonymous" && menuCount) throw new Error("Anonymous capture unexpectedly rendered an active account role.");
  if (expectedRole === "authenticated" && !menuCount) throw new Error("Authenticated capture has no visible account-role evidence.");
  if (ACTIVE_PROFILE_LABELS[expectedRole]) {
    if (!menuCount) throw new Error(`Active role ${expectedRole} has no visible profile-menu evidence.`);
    const label = (await profileMenu.innerText().catch(() => "")).trim();
    if (!label.includes(ACTIVE_PROFILE_LABELS[expectedRole])) throw new Error(`Rendered active role does not match ${expectedRole}.`);
  }
  return true;
}

export async function runCaptureActions(page, actions = []) {
  for (const action of actions) {
    if (action.type !== "click" || action.role !== "button" || !action.name || /^(?:enregistrer|publier|supprimer|confirmer|save|publish|delete|confirm)/iu.test(action.name)) {
      throw new Error("Capture action is not an allowed non-mutating button interaction.");
    }
    await page.getByRole("button", { name: action.name, exact: true }).click();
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

export async function seedMixedTheme(context) {
  await context.addInitScript(() => window.localStorage.setItem("cleanmymap.theme", "mixed"));
}

export async function waitForPageReadiness(page, timeoutMs = DEFAULT_TIMEOUT_MS, requireGraphics = true) {
  await page.waitForLoadState("domcontentloaded", { timeout: timeoutMs });
  await page.waitForLoadState("networkidle", { timeout: Math.min(timeoutMs, 8_000) }).catch(() => undefined);
  await page.locator("main, [role='main']").first().waitFor({ state: "visible", timeout: timeoutMs });
  await page.waitForFunction(() => !document.fonts || document.fonts.status === "loaded", undefined, { timeout: timeoutMs });
  await page.evaluate(async () => { if (document.fonts) await document.fonts.ready; });
  await page.waitForFunction(() => document.documentElement.lang === "fr", undefined, { timeout: timeoutMs });
  await page.waitForFunction(() => !document.querySelector("[aria-busy='true'], [data-loading='true']"), undefined, { timeout: timeoutMs });
  await page.evaluate(async () => {
    const images = [...document.images].filter((image) => {
      const rect = image.getBoundingClientRect();
      return image.loading !== "lazy" || rect.width > 0 && rect.height > 0;
    });
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  });
  await page.waitForFunction(() => [...document.images].filter((image) => {
    const rect = image.getBoundingClientRect();
    return image.loading !== "lazy" || rect.width > 0 && rect.height > 0;
  }).every((image) => image.complete), undefined, { timeout: timeoutMs });
  if (requireGraphics) await page.waitForFunction(() => {
    const canvases = [...document.querySelectorAll("canvas")];
    const visible = canvases.filter((canvas) => {
      const rect = canvas.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    return visible.every((canvas) => canvas.width > 0 && canvas.height > 0);
  }, undefined, { timeout: timeoutMs });
  if (requireGraphics) await page.waitForFunction(() => {
    const maps = [...document.querySelectorAll(".leaflet-container, .maplibregl-map, .mapboxgl-map, [data-map-container]")];
    return maps.every((map) => Boolean(map.querySelector(".leaflet-tile-loaded, .maplibregl-canvas, .mapboxgl-canvas, canvas, svg")));
  }, undefined, { timeout: timeoutMs });
  if (requireGraphics) {
    const emptyGraphics = await page.locator("svg").evaluateAll((nodes) => nodes
      .filter((svg) => {
        const rect = svg.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && svg.childElementCount === 0;
      }).length);
    if (emptyGraphics) throw new Error(`Visible chart or vector graphic is empty (${emptyGraphics}).`);
  }
  const badImages = await page.locator("img").evaluateAll((images) => images
    .filter((image) => image.getBoundingClientRect().width > 0 && image.getBoundingClientRect().height > 0 && image.complete && image.naturalWidth === 0)
    .map((image) => image.currentSrc || image.src));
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
  const y = await page.evaluate(() => window.scrollY);
  while (y > 0) {
    if (mobile) {
      const session = await page.context().newCDPSession(page);
      const x = Math.floor((await page.evaluate(() => window.innerWidth)) / 2);
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: Math.floor((await page.evaluate(() => window.innerHeight)) * 0.28), id: 1 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: Math.floor((await page.evaluate(() => window.innerHeight)) * 0.78), id: 1 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
    } else await page.mouse.wheel(0, -Math.max(step, y));
    await page.waitForTimeout(80);
    if (await page.evaluate(() => window.scrollY) === 0) break;
  }
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0 }));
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

function describeBrowserOptions(options) {
  return {
    baseUrl: options.baseUrl,
    browser: options.browser,
    locale: options.locale,
    mode: options.mode,
    theme: options.theme,
    viewports: options.viewports,
    concurrency: options.concurrency,
    retries: options.retries,
  };
}

async function writeCheckpoint(filePath, data) {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx" });
  await fs.rename(temporary, filePath);
}

function sanitizeMessage(error) {
  return String(error?.message ?? error).replace(/https?:\/\/[^\s]+/gu, "[URL redacted]").slice(0, 500);
}

async function hashFile(filePath) {
  return sha256(await fs.readFile(filePath));
}

export async function planResumeTargets(targets, captures, runDir) {
  const remaining = [];
  for (const target of targets) {
    const saved = captures[target.captureKey];
    if (saved?.status === "success" && saved.artifacts?.length) {
      const valid = await Promise.all(saved.artifacts.map(async (artifact) => {
        try { return await hashFile(path.join(runDir, artifact.image)) === artifact.sha256; }
        catch { return false; }
      }));
      if (valid.every(Boolean)) continue;
      saved.status = "failed";
      saved.error = "Previously successful artifact failed its SHA-256 verification.";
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

function browserContextOptions(target, storageState) {
  const viewport = VIEWPORTS[target.viewport];
  const device = target.viewport === "mobile" ? devices["Pixel 7"] : {};
  return {
    ...device,
    baseURL: target.baseUrl,
    locale: "fr-FR",
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
    storageState: storageState || undefined,
  };
}

async function assertConsentAndTheme(page, localConsentSeeded) {
  if (!localConsentSeeded) await dismissRejectedCookieBanner(page);
  const state = await page.evaluate(() => {
    let consent = null;
    try { consent = JSON.parse(localStorage.getItem("cleanmymap_cookie_consent") ?? "null"); } catch { /* malformed app state is rejected below */ }
    return {
      consent: consent?.choice ?? null,
      analytics: consent?.analytics ?? null,
      theme: localStorage.getItem("cleanmymap.theme"),
      documentTheme: document.documentElement.getAttribute("data-theme"),
    };
  });
  if (state.consent !== "rejected" || state.analytics !== false) throw new Error("Cookie rejection was not persisted before capture.");
  if (state.theme !== "mixed" || state.documentTheme !== "mixed") throw new Error("The requested mixed theme is not active.");
}

async function captureTarget(browser, target, options, runDir, runManifest, persist) {
  let attemptsInThisRun = 0;
  const capture = runManifest.captures[target.captureKey];
  if (capture.status === "success" && capture.artifacts?.length) {
    const valid = await Promise.all(capture.artifacts.map(async (artifact) => {
      try { return await hashFile(path.join(runDir, artifact.image)) === artifact.sha256; }
      catch { return false; }
    }));
    if (valid.every(Boolean)) return;
    capture.status = "failed";
    capture.error = "Previously successful artifact failed its SHA-256 verification.";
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
      context = await browser.newContext(browserContextOptions({ ...target, baseUrl: options.baseUrl }, storageState));
      const localConsentSeeded = await installRejectedCookieConsent(context, options.baseUrl);
      await seedMixedTheme(context);
      const page = await context.newPage();
      page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
      const runtimeErrors = [];
      page.on("pageerror", (error) => runtimeErrors.push(sanitizeMessage(error)));
      const navigationUrl = new URL(target.route, options.baseUrl);
      const response = await page.goto(navigationUrl.toString(), { waitUntil: "domcontentloaded", timeout: DEFAULT_TIMEOUT_MS });
      let request = response?.request() ?? null;
      let redirected = false;
      while (request) {
        if (request.redirectedFrom()) redirected = true;
        request = request.redirectedFrom();
      }
      await waitForPageReadiness(page, DEFAULT_TIMEOUT_MS, false);
      await runCaptureActions(page, target.captureActions);
      if (target.captureActions?.length) await waitForPageReadiness(page, DEFAULT_TIMEOUT_MS, false);
      await assertConsentAndTheme(page, localConsentSeeded);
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
      if (runtimeErrors.length) throw new Error(`Page runtime error: ${runtimeErrors[0]}`);

      const pngBuffer = await page.screenshot({ fullPage: true, type: "png" });
      const encoded = await encodeLosslessWebp(pngBuffer);
      if (encoded.width !== target.width) throw new Error(`Screenshot width ${encoded.width}px does not match ${target.width}px CSS viewport.`);
      const attemptName = `attempt-${capture.attempts}`;
      const prefix = path.join("captures", `${sha256(target.captureKey).slice(0, 20)}-${target.viewport}-${target.viewId}`);
      const imageRelative = `${prefix}-${attemptName}.webp`;
      const provenanceRelative = `${prefix}-${attemptName}.provenance.json`;
      const imagePath = path.join(runDir, imageRelative);
      const provenancePath = path.join(runDir, provenanceRelative);
      await writeCaptureArtifact(runDir, imageRelative, encoded.webpBuffer);
      const fileSha256 = sha256(encoded.webpBuffer);
      const sourcePath = path.join(repoRoot, target.runtimeSource);
      const captureToolPath = path.relative(repoRoot, fileURLToPath(import.meta.url)).replaceAll(path.sep, "/");
      const redactedFinalUrl = redactCaptureUrl(finalUrl, target);
      const provenance = {
        schemaVersion: 1,
        capturedAt: new Date().toISOString(),
        captureTool: captureToolPath,
        captureToolSha256: await hashFile(fileURLToPath(import.meta.url)),
        route: redactedFinalUrl,
        routePattern: target.routePattern,
        ownerFiche: target.ownerFiche,
        runtimeSource: target.runtimeSource,
        runtimeSourceSha256: await hashFile(sourcePath),
        repositoryCommit: runManifest.repositorySha,
        manifestSha256: runManifest.manifestSha,
        browser: `${options.browser} ${browser.version()}`,
        locale: options.locale,
        mode: options.mode,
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
        activeTab: target.expectedQuery?.tab ?? null,
        pageIdentity: { expectedPath: target.routePattern, runtimeSource: target.runtimeSource, ownerFiche: target.ownerFiche, mainContentPresent: Boolean(mainText.trim()) },
        finalUrl: redactedFinalUrl,
        image: imageRelative,
        imageSha256: fileSha256,
        lossless: true,
        fullPage: true,
      };
      await writeCaptureArtifact(runDir, provenanceRelative, `${JSON.stringify(provenance, null, 2)}\n`);
      capture.status = "success";
      capture.error = null;
      capture.artifacts = [...(capture.artifacts ?? []), { image: imageRelative, provenance: provenanceRelative, sha256: fileSha256, width: encoded.width, height: encoded.height }];
      capture.finalUrl = provenance.finalUrl;
      await persist();
      return;
    } catch (error) {
      capture.status = "failed";
      capture.error = sanitizeMessage(error);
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
  const targets = expandCaptureTargets(selected, options.viewports).map((target) => ({ ...target, runtimeSource: selected.find((route) => route.captureKey === target.captureKey)?.runtimeSource }));
  if (!options.dryRun) validateRoleStorageStates(targets, options.env);
  const repositorySha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const manifestSha = sha256(readFileSync(manifestPath));
  const fingerprint = getRunFingerprint({ options, targets, repositorySha, manifestSha });
  const runId = options.resumeRunId ?? options.runId ?? `${new Date().toISOString().replace(/[:.]/gu, "-")}-${randomUUID().slice(0, 8)}`;
  if (!safeRunId(runId)) throw new Error("Generated run identity is invalid.");
  const runDir = path.resolve(runRoot, runId);
  const relative = path.relative(runRoot, runDir);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Capture run path escaped its temporary output root.");
  const runManifestPath = path.join(runDir, "run-manifest.json");
  let runManifest;

  if (options.resumeRunId) {
    runManifest = JSON.parse(await fs.readFile(runManifestPath, "utf8"));
    if (runManifest.runId !== runId || runManifest.fingerprint !== fingerprint) throw new Error("Resume configuration does not match the stored run manifest.");
  } else {
    if (options.dryRun) return { runId, runDir, targets, totalTargets: targets.length };
    await fs.mkdir(runRoot, { recursive: true });
    await fs.mkdir(runDir, { recursive: false });
    runManifest = {
      schemaVersion: 1,
      runId,
      createdAt: new Date().toISOString(),
      repositorySha,
      manifestSha,
      fingerprint,
      options: describeBrowserOptions(options),
      selections: targets.map((target) => ({
        captureKey: target.captureKey,
        route: redactCaptureUrl(new URL(target.route, options.baseUrl).toString(), target),
        sessionProfile: target.sessionProfile,
        viewport: target.viewport,
      })),
      captures: Object.fromEntries(targets.map((target) => [target.captureKey, { status: "pending", attempts: 0, artifacts: [] }])),
    };
    await writeCheckpoint(runManifestPath, runManifest);
  }

  let checkpoint = Promise.resolve();
  const persist = () => {
    checkpoint = checkpoint.then(() => writeCheckpoint(runManifestPath, runManifest));
    return checkpoint;
  };
  const remaining = await planResumeTargets(targets, runManifest.captures, runDir);
  if (options.dryRun) return { runId, runDir, targets: remaining, totalTargets: targets.length };
  if (!remaining.length) return { runId, runDir, totalTargets: targets.length, skippedCompleted: targets.length, succeeded: 0, failed: [] };

  const launch = options.browser === "chrome" ? { channel: "chrome", headless: true } : { headless: true };
  const browser = await chromium.launch(launch);
  try {
    const outcomes = await runWithConcurrency(remaining, options.concurrency, async (target) => {
      await captureTarget(browser, target, options, runDir, runManifest, persist);
      return target.captureKey;
    });
    await persist();
    return {
      runId,
      runDir,
      totalTargets: targets.length,
      skippedCompleted: targets.length - remaining.length,
      succeeded: outcomes.filter((entry) => entry?.status === "fulfilled").length,
      failed: outcomes.filter((entry) => entry?.status === "rejected").map((entry) => sanitizeMessage(entry.reason)),
    };
  } finally {
    await browser.close();
  }
}

export const CAPTURE_HELP = `Usage: node documentation/pages_site/screen/capture-pages.mjs [options]
  --family <key[,key]>       Select documentation family
  --route <path[,path]>      Select route path or route pattern
  --role <profile[,profile]> Select session profile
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
