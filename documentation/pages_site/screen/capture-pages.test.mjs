import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import sharp from "sharp";
import {
  assertFinalPage,
  assertActiveSubview,
  encodeLosslessWebp,
  expandCaptureTargets,
  getStorageStatePathForProfile,
  installRejectedCookieConsent,
  parseCaptureArgs,
  redactCaptureUrl,
  planResumeTargets,
  runWithConcurrency,
  seedMixedTheme,
  selectCaptureRoutes,
  validateRoleStorageStates,
  writeCaptureArtifact,
} from "./capture-pages.mjs";
import { captureManifest, screenCaptureRoutes } from "./capture-routes.mjs";
import { buildCaptureManifest } from "./generate-capture-manifest.mjs";

test("defaults select exhaustive French mixed-theme desktop and mobile captures", () => {
  const options = parseCaptureArgs([], {});
  assert.equal(options.mode, "exhaustif");
  assert.equal(options.locale, "fr-FR");
  assert.equal(options.theme, "mixed");
  assert.deepEqual(options.viewports, ["desktop", "mobile"]);
  assert.equal(options.concurrency, 2);
  assert.equal(options.retries, 1);
  assert.equal(options.baseUrl, "http://localhost:3000");
  assert.throws(() => parseCaptureArgs(["--viewport", "tablet"], {}), /desktop, mobile, or both/u);
  assert.throws(() => parseCaptureArgs(["--concurrency", "5"], {}), /from 1 to 4/u);
  assert.throws(() => parseCaptureArgs(["--browser", "firefox"], {}), /chromium or chrome/u);
  assert.throws(() => parseCaptureArgs(["--base-url", "https://cleanmymap.fr"], {}), /local E2E origin/u);
  assert.throws(() => parseCaptureArgs(["--mode", "standard"], {}), /mode is exhaustif/u);
});

test("family, route and role filters select only matching manifest views", () => {
  const options = { families: ["09-admin-superadmin"], routes: ["/admin/services"], roles: ["admin"] };
  const selected = selectCaptureRoutes(screenCaptureRoutes, options);
  assert.ok(selected.length > 0);
  assert.equal(selected.every((route) => route.family === "09-admin-superadmin"
    && route.expectedPath === "/admin/services" && route.sessionProfile === "admin"), true);
  assert.throws(() => selectCaptureRoutes(screenCaptureRoutes, { families: ["missing"], routes: [], roles: [] }), /match no capture surface/u);
  const views = expandCaptureTargets(selected, ["desktop", "mobile"]);
  assert.equal(views.length, selected.length * 2);
  assert.deepEqual(views.filter((view) => view.viewport === "mobile").map(({ width, height, isMobile, hasTouch }) => ({ width, height, isMobile, hasTouch })),
    Array.from({ length: selected.length }, () => ({ width: 390, height: 844, isMobile: true, hasTouch: true })));
});

test("role sessions never fall back to another profile and anonymous views stay empty", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "pages-capture-auth-state-"));
  const adminState = path.join(directory, "admin.json");
  await fs.writeFile(adminState, JSON.stringify({ cookies: [], origins: [] }));
  const env = {
    SCREENSHOT_STORAGE_STATE: "benevole.json",
    SCREENSHOT_STORAGE_STATE_BENEVOLE: "role-benevole.json",
    SCREENSHOT_STORAGE_STATE_ADMIN: adminState,
  };
  try {
    assert.equal(getStorageStatePathForProfile("benevole", env, "/repo"), path.resolve("/repo", "role-benevole.json"));
    assert.equal(getStorageStatePathForProfile("admin", env, "/repo"), path.resolve(directory, "admin.json"));
    assert.equal(getStorageStatePathForProfile("max", env, "/repo"), null);
    assert.equal(getStorageStatePathForProfile("anonymous", env, "/repo"), null);
    assert.equal(getStorageStatePathForProfile("benevole", { SCREENSHOT_STORAGE_STATE: "legacy.json" }, "/repo"), path.resolve("/repo", "legacy.json"));
    assert.equal(validateRoleStorageStates([{ sessionProfile: "admin" }], env), true);
    assert.throws(() => validateRoleStorageStates([{ sessionProfile: "max" }], env, "/repo"), /Missing or invalid/u);
    assert.equal(validateRoleStorageStates([{ sessionProfile: "anonymous" }], {}, "/repo"), true);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test("final URL, identity, status, active tab and expected access are enforced", () => {
  assert.equal(assertFinalPage({
    finalUrl: "http://localhost:3000/reports?tab=analysis#summary",
    targetUrl: "http://localhost:3000/reports?tab=analysis#summary",
    responseStatus: 200,
    expectedQuery: { tab: "analysis" },
    expectedAnchor: "#summary",
    bodyText: "Analyse détaillée",
  }), true);
  assert.equal(assertFinalPage({
    finalUrl: "http://localhost:3000/sign-in",
    targetUrl: "http://localhost:3000/sign-in",
    responseStatus: 200,
    bodyText: "Connexion requise",
  }), true);
  assert.equal(assertFinalPage({
    finalUrl: "http://localhost:3000/sections/elus",
    targetUrl: "http://localhost:3000/sections/elus",
    responseStatus: 200,
    expectedAccess: "locked/refused view; private business data is not loaded",
    bodyText: "Accès réservé après connexion",
  }), true);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/sign-in", targetUrl: "http://localhost:3000/admin", responseStatus: 200 }), /Unexpected final URL/u);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/admin", targetUrl: "http://localhost:3000/admin", responseStatus: 403 }), /HTTP 403/u);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/admin", targetUrl: "http://localhost:3000/admin", responseStatus: 200, redirected: true }), /redirect/u);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/reports?tab=generation", targetUrl: "http://localhost:3000/reports?tab=analysis", responseStatus: 200, expectedQuery: { tab: "analysis" } }), /Final URL changed/u);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/admin", targetUrl: "http://localhost:3000/admin", responseStatus: 200, gateVisible: true }), /did not pass/u);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/admin", targetUrl: "http://localhost:3000/admin", responseStatus: 200, bodyText: "Application error" }), /error screen/u);
  assert.throws(() => assertFinalPage({ finalUrl: "http://localhost:3000/admin", targetUrl: "http://localhost:3000/admin", expectedPath: "/dashboard", responseStatus: 200 }), /Page identity mismatch/u);
});

test("capture provenance redacts dynamic identifiers and sensitive URL data", () => {
  const sensitiveParameter = ["invite", "_token"].join("");
  const inputUrl = new URL(["http://localhost:3000/actions/", "invite/", "fixture-marker"].join(""));
  inputUrl.searchParams.set("tab", "overview");
  inputUrl.searchParams.set(sensitiveParameter, "fixture-marker");
  inputUrl.searchParams.set("mode", "unexpected");
  inputUrl.hash = "summary";
  const safe = redactCaptureUrl(inputUrl.toString(), {
    routePattern: "/actions/invite/[token]",
    expectedQuery: { tab: "overview", mode: "expected" },
    expectedAnchor: "#summary",
  });
  const safeUrl = new URL(safe, "http://localhost:3000");
  assert.equal(safeUrl.pathname, "/actions/invite/:token");
  assert.equal(safeUrl.searchParams.get(sensitiveParameter), "[redacted]");
  assert.equal(safeUrl.searchParams.get("mode"), "[redacted]");
  assert.equal(safeUrl.hash, "#summary");
  assert.equal(safe.includes("fixture-marker"), false);
  assert.equal(redactCaptureUrl("http://localhost:3000/reports?tab=analysis#summary", {
    routePattern: "/reports", expectedQuery: { tab: "analysis" }, expectedAnchor: "#summary",
  }), "/reports?tab=analysis#summary");
  assert.equal(redactCaptureUrl("http://localhost:3000/reports#private-value", {
    routePattern: "/reports", expectedQuery: {}, expectedAnchor: "",
  }), "/reports#[redacted]");
  assert.equal(redactCaptureUrl("http://localhost:3000/files/private/receipt.pdf", {
    routePattern: "/files/[...path]", expectedQuery: {}, expectedAnchor: "",
  }), "/files/:path");
});

test("active query tabs and anchors must be represented by the rendered page", async () => {
  const activeTab = {
    async count() { return 1; },
    async getAttribute(name) { return name === "data-value" ? "analysis" : null; },
    async innerText() { return "Analyse"; },
  };
  const page = {
    url: () => "http://localhost:3000/reports?tab=analysis#summary",
    locator: () => ({ first: () => activeTab }),
    async evaluate(_callback, id) { return id === "summary"; },
  };
  assert.equal(await assertActiveSubview(page, { expectedQuery: { tab: "analysis" }, expectedAnchor: "#summary", pageIdentity: { expectedPath: "/reports" } }), true);
  await assert.rejects(assertActiveSubview({ ...page, locator: () => ({ first: () => ({ count: async () => 0 }) }) }, { expectedQuery: { tab: "analysis" } }), /Active tab/u);
  await assert.rejects(assertActiveSubview({ ...page, evaluate: async () => false }, { expectedAnchor: "#missing" }), /anchor/u);
});

test("bounded worker pool never exceeds configured concurrency", async () => {
  let active = 0;
  let maximum = 0;
  const results = await runWithConcurrency(Array.from({ length: 9 }, (_, index) => index), 3, async (value) => {
    active += 1;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, 8));
    active -= 1;
    return value * 2;
  });
  assert.equal(maximum, 3);
  assert.deepEqual(results.map(({ value }) => value), [0, 2, 4, 6, 8, 10, 12, 14, 16]);
  await assert.rejects(runWithConcurrency([1], 0, async () => {}), /from 1 to 4/u);
});

test("lossless WebP conversion preserves dimensions and decoded pixels", async () => {
  const png = await sharp({ create: { width: 3, height: 2, channels: 4, background: { r: 21, g: 88, b: 144, alpha: 1 } } }).png().toBuffer();
  const { webpBuffer, width, height } = await encodeLosslessWebp(png);
  assert.deepEqual({ width, height }, { width: 3, height: 2 });
  assert.equal((await sharp(webpBuffer).metadata()).format, "webp");
  assert.deepEqual(await sharp(webpBuffer).ensureAlpha().raw().toBuffer(), await sharp(png).ensureAlpha().raw().toBuffer());
});

test("temporary artifacts reject path traversal and never overwrite prior files", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "pages-capture-nondestructive-"));
  try {
    const saved = await writeCaptureArtifact(directory, "captures/item.webp", Buffer.from("first"));
    await assert.rejects(writeCaptureArtifact(directory, "captures/item.webp", Buffer.from("second")), { code: "EEXIST" });
    await assert.rejects(writeCaptureArtifact(directory, "../outside.webp", Buffer.from("bad")), /escaped/u);
    assert.equal(await fs.readFile(saved, "utf8"), "first");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("resume skips only SHA-256 verified successes and retries failures", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "pages-capture-resume-"));
  try {
    const bytes = Buffer.from("verified image bytes");
    await fs.writeFile(path.join(directory, "ok.webp"), bytes);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const targets = [{ captureKey: "ok" }, { captureKey: "failed" }, { captureKey: "corrupt" }];
    const captures = {
      ok: { status: "success", artifacts: [{ image: "ok.webp", sha256: digest }] },
      failed: { status: "failed", attempts: 1 },
      corrupt: { status: "success", artifacts: [{ image: "missing.webp", sha256: digest }] },
    };
    const remaining = await planResumeTargets(targets, captures, directory);
    assert.deepEqual(remaining.map(({ captureKey }) => captureKey), ["failed", "corrupt"]);
    assert.equal(captures.corrupt.status, "failed");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("shared consent state and mixed theme are installed before navigation", async () => {
  const context = {
    cookies: [{ name: "__session", value: "authorized-fixture" }],
    scripts: [],
    async addCookies(cookies) { this.cookies.push(...cookies); },
    async addInitScript(script, argument) { this.scripts.push({ script, argument }); },
  };
  assert.equal(await installRejectedCookieConsent(context, "http://localhost:3000"), true);
  await seedMixedTheme(context);
  assert.equal(context.cookies.some(({ name, value }) => name === "__session" && value === "authorized-fixture"), true);
  const consent = context.scripts.find(({ argument }) => argument?.entries?.some(({ name }) => name === "cleanmymap_cookie_consent"));
  assert.ok(consent);
  const values = new Map();
  const window = { location: { origin: "http://localhost:3000" }, localStorage: { setItem: (key, value) => values.set(key, value) } };
  vm.runInNewContext(`(${consent.script.toString()})(argument)`, { argument: consent.argument, window });
  vm.runInNewContext(`(${context.scripts.at(-1).script.toString()})()`, { window });
  assert.equal(values.get("cleanmymap.theme"), "mixed");
  assert.equal(await installRejectedCookieConsent(context, "https://example.invalid"), false);
});

test("manifest generation remains canonical and captures every eligible view", () => {
  const generated = buildCaptureManifest();
  assert.deepEqual(generated, captureManifest);
  assert.equal(generated.routes.length, generated.summary.indexEntries);
  assert.equal(generated.summary.manualOwnerSurfaces, 17);
  assert.equal(generated.summary.automatedSurfaces, 56);
  assert.equal(generated.summary.pureRedirects, 17);
  assert.equal(generated.routes.filter(({ classification, fixture }) => classification === "AUTOMATED" && fixture.status === "ready-for-authorized-view")
    .every(({ captureViews }) => Array.isArray(captureViews) && captureViews.length > 0), true);
  const eligible = generated.routes.filter(({ classification, fixture }) => classification === "AUTOMATED" && fixture.status === "ready-for-authorized-view");
  const targets = expandCaptureTargets(screenCaptureRoutes, ["desktop", "mobile"]);
  assert.equal(targets.length, screenCaptureRoutes.length * 2);
  assert.equal(eligible.reduce((count, { captureViews }) => count + captureViews.length, 0), screenCaptureRoutes.length);
  assert.equal(screenCaptureRoutes.some(({ route, sessionProfile }) => route === "/sections/elus" && sessionProfile === "anonymous"), true);
  assert.equal(screenCaptureRoutes.some(({ route }) => route === "/spogomi/reglements-documents#participants"), true);
});
