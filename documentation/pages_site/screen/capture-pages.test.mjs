import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import sharp from "sharp";
import { buildCaptureKey } from "./capture-key.mjs";
import { CAPTURE_TOOL_NAME, createCaptureRuntimeSidecarEvidence, hashCaptureRuntimeSource, isRuntimeAttestationValid } from "./capture-provenance.mjs";
import {
  assertFinalPage,
  assertActiveSubview,
  assertCaptureDomEvidence,
  assertCapturePreferences,
  describeBrowserOptions,
  encodeLosslessWebp,
  expandCaptureTargets,
  getStorageStatePathForProfile,
  getCaptureRunRoot,
  installRejectedCookieConsent,
  parseCaptureArgs,
  redactCaptureUrl,
  planResumeTargets,
  runWithConcurrency,
  renameCheckpointWithRetry,
  runCaptureActions,
  scrollPageWithInput,
  seedCapturePreferences,
  selectCaptureRoutes,
  sanitizeMessage,
  validateRoleStorageStates,
  writeCaptureArtifact,
  verifyCaptureArtifact,
  waitForPageReadiness,
} from "./capture-pages.mjs";
import { attestCaptureRuntime } from "./capture-runtime-proof.mjs";
import { captureManifest, loadLocalCaptureFixtures, resolveCaptureRoutes, screenCaptureRoutes } from "./capture-routes.mjs";
import { buildCaptureManifest, parseCapturePlan } from "./generate-capture-manifest.mjs";

const repoRoot = process.cwd();

test("checkpoint rename retries only transient Windows EPERM and preserves the previous manifest", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "capture-checkpoint-"));
  const previous = path.join(directory, "run-manifest.json");
  const temporary = path.join(directory, "run-manifest.json.next.tmp");
  await fs.writeFile(previous, "previous-valid-manifest", "utf8");
  await fs.writeFile(temporary, "new-manifest", "utf8");
  let attempts = 0;
  const delays = [];
  try {
    await renameCheckpointWithRetry(temporary, previous, {
      platform: "win32",
      sleep: async (milliseconds) => { delays.push(milliseconds); },
      rename: async (source, destination) => {
        attempts += 1;
        if (attempts < 3) {
          const error = new Error("transient rename contention");
          error.code = "EPERM";
          throw error;
        }
        await fs.rename(source, destination);
      },
    });
    assert.equal(attempts, 3);
    assert.deepEqual(delays, [20, 50]);
    assert.equal(await fs.readFile(previous, "utf8"), "new-manifest");
    await assert.rejects(fs.access(temporary), { code: "ENOENT" });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("checkpoint rename leaves the last valid manifest untouched after bounded or non-EPERM failure", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "capture-checkpoint-"));
  const previous = path.join(directory, "run-manifest.json");
  let attempts = 0;
  let delays = 0;
  await fs.writeFile(previous, "previous-valid-manifest", "utf8");
  try {
    await assert.rejects(renameCheckpointWithRetry("unused.tmp", previous, {
      platform: "win32",
      sleep: async () => { delays += 1; },
      rename: async () => {
        attempts += 1;
        const error = new Error("persistent contention");
        error.code = "EPERM";
        throw error;
      },
    }), { code: "EPERM" });
    assert.equal(attempts, 6);
    assert.equal(delays, 5);
    assert.equal(await fs.readFile(previous, "utf8"), "previous-valid-manifest");

    attempts = 0;
    await assert.rejects(renameCheckpointWithRetry("unused.tmp", previous, {
      platform: "win32",
      sleep: async () => { throw new Error("must not sleep for non-EPERM"); },
      rename: async () => {
        attempts += 1;
        const error = new Error("permission denied");
        error.code = "EACCES";
        throw error;
      },
    }), { code: "EACCES" });
    assert.equal(attempts, 1);
    assert.equal(await fs.readFile(previous, "utf8"), "previous-valid-manifest");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("defaults select exhaustive French display, mixed theme, desktop and mobile captures", () => {
  const options = parseCaptureArgs([], {});
  assert.equal(options.mode, "exhaustif");
  assert.equal(options.locale, "fr-FR");
  assert.equal(options.theme, "mixed");
  assert.equal(options.displayMode, "exhaustif");
  assert.deepEqual(options.subviews, []);
  assert.deepEqual(options.types, []);
  assert.deepEqual(options.viewports, ["desktop", "mobile"]);
  assert.equal(options.concurrency, 2);
  assert.equal(options.retries, 1);
  assert.equal(options.baseUrl, "http://localhost:3000");
  assert.throws(() => parseCaptureArgs(["--viewport", "tablet"], {}), /desktop, mobile, or both/u);
  assert.throws(() => parseCaptureArgs(["--concurrency", "5"], {}), /from 1 to 4/u);
  assert.throws(() => parseCaptureArgs(["--browser", "firefox"], {}), /chromium or chrome/u);
  assert.equal(parseCaptureArgs(["--base-url", "http://127.0.0.1:31843"], {}).baseUrl, "http://127.0.0.1:31843");
  assert.throws(() => parseCaptureArgs(["--base-url", "https://cleanmymap.fr"], {}), /localhost or 127.0.0.1/u);
  assert.throws(() => parseCaptureArgs(["--mode", "standard"], {}), /mode is exhaustif/u);
  assert.deepEqual(parseCaptureArgs(["--subview", "map,directory", "--type", "SUBVIEW,QA"], {}).subviews, ["map", "directory"]);
  assert.deepEqual(parseCaptureArgs(["--type", "SUBVIEW,QA"], {}).types, ["SUBVIEW", "QA"]);
});

test("family, route and role filters select only matching manifest views", () => {
  const options = { families: ["09-admin-superadmin"], routes: ["/admin/services"], roles: ["admin"] };
  const selected = selectCaptureRoutes(screenCaptureRoutes, options);
  assert.ok(selected.length > 0);
  assert.equal(selected.every((route) => route.family === "09-admin-superadmin"
    && route.expectedPath === "/admin/services" && route.sessionProfile === "admin"), true);
  assert.throws(() => selectCaptureRoutes(screenCaptureRoutes, { families: ["missing"], routes: [], roles: [] }), /match no capture surface/u);
  const views = expandCaptureTargets(selected, ["desktop", "mobile"]);
  assert.equal(views.every((view) => view.runtimeSource === selected.find(({ routePattern }) => routePattern === view.routePattern)?.runtimeSource), true);
  assert.equal(views.length, selected.length * 2);
  assert.ok(views.every(({ capture_id, captureType, captureTitle }) => capture_id && captureType && captureTitle));
  const annuaireMap = selectCaptureRoutes(screenCaptureRoutes, {
    families: [], routes: ["/sections/annuaire"], roles: [], subviews: ["map"], types: ["SUBVIEW"],
  });
  assert.equal(annuaireMap.length, 1);
  assert.equal(annuaireMap[0].captureTitle, "Carte & réseau");
  assert.throws(() => selectCaptureRoutes(screenCaptureRoutes, {
    families: [], routes: ["/sections/annuaire"], roles: [], subviews: ["map"], types: ["QA"],
  }), /match no capture surface/u);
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

test("capture subviews require matching DOM evidence, not only URL parameters", async () => {
  const active = {
    async count() { return 1; },
    async getAttribute(name) { return name === "href" ? "/dashboard?tab=notifications#notifications" : name === "aria-current" ? "page" : null; },
    async innerText() { return "Notifications"; },
    async isVisible() { return true; },
  };
  const page = {
    url: () => "http://localhost:3000/dashboard?tab=notifications#notifications",
    locator: () => ({ first: () => active }),
    async evaluate(_callback, id) { return id === "notifications"; },
  };
  const target = { expectedQuery: { tab: "notifications" }, expectedAnchor: "#notifications", activeSubview: { selector: 'a[aria-current="page"]', attribute: { attribute: "href", contains: "tab=notifications" }, text: "Notifications" } };
  assert.equal(await assertActiveSubview(page, target), true);
  await assert.rejects(assertActiveSubview({ ...page, locator: () => ({ first: () => ({ count: async () => 0 }) }) }, target), /Subview evidence selector/u);
});

test("capture subviews prove the selected control and its visible controlled panel", async () => {
  const active = { count: async () => 1, getAttribute: async (name) => name === "aria-selected" ? "true" : name === "aria-controls" ? "details-panel" : null, innerText: async () => "Messages privés", isVisible: async () => true };
  const visiblePanel = { count: async () => 1, isVisible: async () => true, innerText: async () => "Liste des messages privés" };
  const hiddenPanel = { ...visiblePanel, isVisible: async () => false };
  const makePage = (panel) => ({ locator: (selector) => ({ first: () => selector === "#details-panel" ? panel : active }), url: () => "http://localhost/sections/messagerie?tab=dm" });
  assert.equal(await assertActiveSubview(makePage(visiblePanel), { activeSubview: { selector: '#dm[aria-selected="true"]', text: "Messages privés" }, expectedQuery: { tab: "dm" } }), true);
  await assert.rejects(assertActiveSubview(makePage(hiddenPanel), { activeSubview: { selector: '#dm[aria-selected="true"]', text: "Messages privés" }, expectedQuery: { tab: "dm" } }), /panel is not visible/u);
  await assert.rejects(assertActiveSubview(makePage({ ...visiblePanel, innerText: async () => "Autre panneau" }), { activeSubview: { selector: '#dm[aria-selected="true"]', text: "Messages privés", panel: { selector: "#details-panel", text: "Messages privés" } } }), /panel does not include/u);
  const wrongPanel = { count: async () => 1, isVisible: async () => true, innerText: async () => "Panneau incorrect" };
  await assert.rejects(assertActiveSubview({ ...makePage(wrongPanel), locator: (selector) => ({ first: () => selector === "#details-panel" ? visiblePanel : selector === "#wrong-panel" ? wrongPanel : active }) }, { activeSubview: { selector: '#dm[aria-selected="true"]', text: "Messages privés", panel: { selector: "#wrong-panel", text: "Panneau incorrect" } } }), /panel does not include/u);
  await assert.rejects(assertActiveSubview({ ...makePage({ ...visiblePanel, isVisible: async () => false }), locator: (selector) => ({ first: () => selector === "#details-panel" ? { ...visiblePanel, isVisible: async () => false } : selector === "#wrong-panel" ? wrongPanel : active }) }, { activeSubview: { selector: '#dm[aria-selected="true"]', panel: { selector: "#wrong-panel", text: "Panneau incorrect" } } }), /panel is not visible/u);
  const uncontrolledActive = { ...active, getAttribute: async (name) => name === "aria-selected" ? "true" : null };
  await assert.rejects(assertActiveSubview({ ...makePage(visiblePanel), locator: (selector) => ({ first: () => selector === "main" ? visiblePanel : uncontrolledActive }) }, { activeSubview: { selector: '#dm[aria-selected="true"]', panel: { selector: "main" } } }), /generic main container/u);
});

test("capture plan generator rejects subviews without visible panel evidence", () => {
  const fence = String.fromCharCode(96).repeat(3);
  const plan = (dom) => `${fence}capture-plan\n${JSON.stringify({ views: [{ id: "missing-evidence", kind: "tab", query: { tab: "x" }, ...(dom ? { dom } : {}) }] })}\n${fence}`;
  assert.throws(() => parseCapturePlan(plan(null)), /observable active-control and visible-panel evidence/u);
  assert.throws(() => parseCapturePlan(plan({ selector: "a[href]", text: "X" })), /observable active-control and visible-panel evidence/u);
  assert.throws(() => parseCapturePlan(plan({ selector: '[role="tab"][aria-selected="true"]', text: "Tab active", panel: { selector: "main" } })), /observable active-control and visible-panel evidence/u);
  const parsed = parseCapturePlan(plan({ selector: '[role="tab"][aria-selected="true"]', text: "Tab active", panel: { selector: "#specific-panel" } }));
  assert.equal(parsed.views[0].dom.panel.selector, "#specific-panel");
});

test("LearnComprendre declares a tab click for each local subview", async () => {
  const ownerPath = path.join(repoRoot, "documentation/pages_site/routes/05-apprendre/learn-comprendre/learn-comprendre-README.md");
  const plan = parseCapturePlan(await fs.readFile(ownerPath, "utf8"), ownerPath);
  const localTabs = plan.views.filter((view) => view.kind === "tab" && !Object.keys(view.query ?? {}).length && !view.anchor);
  assert.equal(localTabs.length, 5);
  for (const view of localTabs) {
    assert.ok(view.actions?.some((action) => action.type === "click" && action.role === "tab" && action.name === view.dom.text), `${view.id} must be activated by its matching tab`);
  }
  assert.equal(plan.views.find((view) => view.id === "politiques")?.dom.panel.text, "Fiches publiques");
});

test("page identity requires its heading and effective role from rendered DOM", async () => {
  const makePage = (mainText, profileText = null, headingText = "Page actuelle") => ({
    locator(selector) {
      const visibleText = selector === "main" ? mainText : selector.includes("h1") ? headingText : profileText;
      return { first: () => ({ count: async () => (visibleText ?? null) === null ? 0 : 1, isVisible: async () => true, innerText: async () => visibleText ?? "" }) };
    },
  });
  assert.equal(await assertCaptureDomEvidence(makePage("World Cup", "Bénévole"), { expectedRole: "benevole" }), true);
  assert.equal(await assertCaptureDomEvidence(makePage("Setup", "Bénévole"), { expectedRole: "authenticated" }), true);
  assert.equal(await assertCaptureDomEvidence(makePage("Classement public"), { expectedRole: "anonymous" }), true);
  await assert.rejects(assertCaptureDomEvidence(makePage("Page attendue", "Administrateur"), { expectedRole: "benevole" }), /active role/u);
  await assert.rejects(assertCaptureDomEvidence(makePage("Page attendue"), { expectedRole: "admin" }), /profile-menu evidence/u);
  await assert.rejects(assertCaptureDomEvidence(makePage("Setup"), { expectedRole: "authenticated" }), /account-role evidence/u);
  await assert.rejects(assertCaptureDomEvidence(makePage("Page attendue", "Bénévole", "Mauvaise page"), { expectedRole: "benevole", pageIdentity: { dom: { selector: "main", headingText: "Page attendue" } } }), /heading does not match/u);
});

test("local QA targets require the visible harness marker before capture", async () => {
  const page = (bodyText) => ({
    locator(selector) {
      const text = selector === "main" ? "Outil QA Aperçu local" : selector.includes("h1") ? "Aperçu du formulaire bénévole" : selector === "body" ? bodyText : null;
      const locator = { count: async () => (text ?? null) === null ? 0 : 1, isVisible: async () => true, innerText: async () => text ?? "" };
      return { ...locator, first: () => locator };
    },
  });
  assert.equal(await assertCaptureDomEvidence(page("Outil QA Aperçu local"), { localQaOnly: true }), true);
  await assert.rejects(assertCaptureDomEvidence(page("Page introuvable"), { localQaOnly: true }), /harness marker/u);
});

test("mobile role evidence uses the selected role in the accessible account menu and closes it", async () => {
  let isMenuOpen = false;
  let triggerClicks = 0;
  const accountMenu = {
    async count() { return 1; },
    async isVisible() { return true; },
    async innerText() { return ""; },
    async click() { isMenuOpen = !isMenuOpen; triggerClicks += 1; },
  };
  const activeRole = {
    async count() { return isMenuOpen ? 1 : 0; },
    async waitFor() { assert.equal(isMenuOpen, true); },
    async isVisible() { return isMenuOpen; },
    async getAttribute(name) { return name === "aria-checked" && isMenuOpen ? "true" : null; },
    async innerText() { return isMenuOpen ? "Bénévole" : ""; },
  };
  const main = { async count() { return 1; }, async isVisible() { return true; }, async innerText() { return "Page attendue"; } };
  const heading = { async count() { return 1; }, async isVisible() { return true; }, async innerText() { return "Page attendue"; } };
  const page = {
    locator(selector) {
      const locator = selector === "main" ? main
        : selector.includes("h1") ? heading
          : selector.includes("Menu du compte") || selector.includes("Account menu") ? accountMenu
            : selector.includes("menuitemradio") ? activeRole
              : { async count() { return 0; } };
      return { first: () => locator };
    },
  };

  assert.equal(await assertCaptureDomEvidence(page, { viewport: "mobile", expectedRole: "benevole" }), true);
  assert.equal(isMenuOpen, false, "role evidence must not leave the menu open for the screenshot");
  assert.equal(triggerClicks, 2);

  activeRole.innerText = async () => isMenuOpen ? "Administrateur" : "";
  await assert.rejects(assertCaptureDomEvidence(page, { viewport: "mobile", expectedRole: "benevole" }), /active role/u);
  assert.equal(isMenuOpen, false, "failed role verification must also close the menu");
});

test("local fixture resolution admits only fully configured authorized views", () => {
  const manifest = { routes: [
    { route: "/spogomi/[eventSlug]", routePattern: "/spogomi/[eventSlug]", classification: "AUTOMATED", ownerFiche: "./routes/02-agir/spogomi-event/README.md", runtimeSource: "page.tsx", captureUrl: null, captureUrlTemplate: "/spogomi/[eventSlug]", fixture: { dynamicParams: { eventSlug: null }, businessRequirements: ["publishedPublicEvent"] }, captureViews: [{ id: "public-event", kind: "default", route: "/spogomi/[eventSlug]", expectedQuery: {}, expectedAnchor: "", sessionProfile: "anonymous", expectedRole: "anonymous", activeSubview: null }] },
    { route: "/prints/brigade-verte", routePattern: "/prints/brigade-verte", classification: "AUTOMATED", ownerFiche: "./routes/10-print-export/prints-brigade-verte/README.md", runtimeSource: "page.tsx", captureUrl: "/prints/brigade-verte", captureUrlTemplate: "/prints/brigade-verte", fixture: { dynamicParams: {}, businessRequirements: ["authenticatedOwner", "twoVerifiedActiveActions"] }, captureViews: [{ id: "record", kind: "business-precondition", route: "/prints/brigade-verte", expectedQuery: {}, expectedAnchor: "", sessionProfile: "benevole", expectedRole: "benevole", activeSubview: null }] },
  ] };
  assert.deepEqual(resolveCaptureRoutes(manifest), []);
  const configured = resolveCaptureRoutes(manifest, { version: 1, routes: {
    "/spogomi/[eventSlug]": { params: { eventSlug: "demo-clean" }, businessFixtures: { publishedPublicEvent: true } },
    "/prints/brigade-verte": { businessFixtures: { authenticatedOwner: true, twoVerifiedActiveActions: true } },
  } });
  assert.equal(configured.length, 2);
  assert.equal(configured[0].route, "/spogomi/demo-clean");
  assert.equal(configured[0].sessionProfile, "anonymous");
  assert.equal(configured[1].route, "/prints/brigade-verte");
  assert.throws(() => resolveCaptureRoutes(manifest, { routes: { "/spogomi/[eventSlug]": { params: { eventSlug: "../private" }, businessFixtures: { publishedPublicEvent: true } } } }), /unsafe path character/u);
  assert.throws(() => resolveCaptureRoutes(manifest, { routes: { "/spogomi/[eventSlug]": { params: { eventSlug: ".." }, businessFixtures: { publishedPublicEvent: true } } } }), /unsafe path character/u);
  assert.throws(() => resolveCaptureRoutes(manifest, { routes: { "/spogomi/[eventSlug]": { params: { eventSlug: "demo-clean" }, sessionProfile: "admin-root" } } }), /Unsupported local capture session profile/u);
  const perViewManifestRoute = { route: "/spogomi/[eventSlug]", routePattern: "/spogomi/[eventSlug]", classification: "AUTOMATED", ownerFiche: "./routes/02-agir/spogomi-event/README.md", runtimeSource: "page.tsx", captureUrlTemplate: "/spogomi/[eventSlug]", assertionPlan: {}, fixture: { dynamicParams: { eventSlug: "demo-clean" }, businessRequirements: [] }, captureViews: [
    { id: "public", route: "/spogomi/[eventSlug]", sessionProfile: "anonymous", expectedRole: "anonymous", fixture: { businessRequirements: [] } },
    { id: "authorized", route: "/spogomi/[eventSlug]", sessionProfile: "benevole", expectedRole: "benevole", fixture: { businessRequirements: ["verifiedOrganizerMandate"] } },
  ] };
  const perView = resolveCaptureRoutes({ routes: [perViewManifestRoute] });
  assert.deepEqual(perView.map(({ viewId }) => viewId), ["public"]);
  assert.deepEqual(resolveCaptureRoutes({ routes: [perViewManifestRoute] }, { routes: { "/spogomi/[eventSlug]": { businessFixtures: { verifiedOrganizerMandate: true } } } }).map(({ viewId }) => viewId), ["public", "authorized"]);
});

test("local session selection is limited to declared access scenarios and keeps capture keys canonical", () => {
  const onboarding = captureManifest.routes.find(({ route }) => route === "/onboarding");
  const resolvedOnboarding = resolveCaptureRoutes({ routes: [onboarding] }, {
    version: 1,
    routes: { "/onboarding": { sessionProfile: "benevole" } },
  });
  assert.equal(resolvedOnboarding.length, 4);
  assert.ok(resolvedOnboarding.every((target) => target.sessionProfile === "benevole"));
  assert.deepEqual(resolvedOnboarding.map(({ expectedRole }) => expectedRole), ["benevole", "authenticated", "authenticated", "authenticated"]);
  assert.ok(resolvedOnboarding.every((target) => target.assertionPlan.role.expectedProfile === target.expectedRole));

  const route = captureManifest.routes.find(({ route }) => route === "/spogomi/nouveau");
  const authorized = resolveCaptureRoutes({ routes: [route] }, {
    version: 1,
    routes: { "/spogomi/nouveau": { sessionProfile: "max" } },
  });
  assert.deepEqual(authorized.map(({ viewId, sessionProfile, expectedRole }) => ({ viewId, sessionProfile, expectedRole })), [
    { viewId: "creation-form-max", sessionProfile: "max", expectedRole: "max" },
  ]);
  const [runnerTarget] = expandCaptureTargets(authorized, ["mobile"]);
  const receptionView = route.captureViews.find(({ id }) => id === authorized[0].viewId);
  const receptionKey = buildCaptureKey({ routePattern: route.routePattern, viewId: authorized[0].viewId, sessionProfile: receptionView.sessionProfile, viewport: "mobile", captureId: receptionView.capture_id });
  assert.equal(runnerTarget.captureKey, receptionKey);

  assert.throws(() => resolveCaptureRoutes({ routes: [onboarding] }, {
    version: 1,
    routes: { "/onboarding": { sessionProfile: "admin" } },
  }), /not an authorized access scenario/u);
  const declaredWithoutView = {
    ...onboarding,
    accessScenarios: [...onboarding.accessScenarios, { sessionProfile: "max", expected: "explicitly allowed scenario" }],
  };
  assert.throws(() => resolveCaptureRoutes({ routes: [declaredWithoutView] }, {
    version: 1,
    routes: { "/onboarding": { sessionProfile: "max" } },
  }), /no canonical view/u);
});

test("local fixture loader accepts ignored fixture files and rejects unsafe configuration", async (t) => {
  const validationRoot = path.join(process.cwd(), "artifacts", "validation");
  await fs.mkdir(validationRoot, { recursive: true });
  const fixtureDirectory = await fs.mkdtemp(path.join(validationRoot, "pages-site-fixtures-"));
  try {
    const fixturePath = path.join(fixtureDirectory, "fixtures.json");
    const localFixtures = { version: 1, routes: { "/actions/invite/[token]": { params: { token: "synthetic-only" }, businessFixtures: { validSyntheticActionInvitation: true } } } };
    await fs.writeFile(fixturePath, JSON.stringify(localFixtures), "utf8");
    assert.deepEqual(loadLocalCaptureFixtures({ cwd: process.cwd(), env: { CMM_PAGES_SITE_FIXTURES_FILE: path.relative(process.cwd(), fixturePath) } }), localFixtures);
    assert.throws(() => loadLocalCaptureFixtures({ cwd: process.cwd(), env: { CMM_PAGES_SITE_FIXTURES_FILE: path.relative(process.cwd(), path.join(fixtureDirectory, "missing.json")) } }), /does not exist/u);
    await t.test("rejects linked fixture", async (subtest) => {
      const linkedFixture = path.join(fixtureDirectory, "linked.json");
      try { await fs.symlink(fixturePath, linkedFixture, "file"); }
      catch (error) {
        if (error.code !== "EPERM" && error.code !== "EACCES" && error.code !== "ENOSYS") throw error;
        subtest.skip(`symlink fixtures unavailable: ${error.message}`);
        return;
      }
      assert.throws(() => loadLocalCaptureFixtures({ cwd: process.cwd(), env: { CMM_PAGES_SITE_FIXTURES_FILE: path.relative(process.cwd(), linkedFixture) } }), /symbolic-link/u);
    });
    await fs.writeFile(fixturePath, " ".repeat(64 * 1024 + 1), "utf8");
    assert.throws(() => loadLocalCaptureFixtures({ cwd: process.cwd(), env: { CMM_PAGES_SITE_FIXTURES_FILE: path.relative(process.cwd(), fixturePath) } }), /exceeds/u);
  } finally { await fs.rm(fixtureDirectory, { recursive: true, force: true }); }
  assert.throws(() => loadLocalCaptureFixtures({ cwd: process.cwd(), env: { CMM_PAGES_SITE_FIXTURES_FILE: "documentation/private-fixtures.json" } }), /ignored artifacts\/validation/u);
  assert.throws(() => loadLocalCaptureFixtures({ cwd: process.cwd(), env: { CMM_PAGES_SITE_FIXTURES_FILE: "artifacts/validation/missing-capture-fixtures.json" } }), /does not exist/u);
});

test("capture-step actions allow safe navigation buttons and tabs only", async () => {
  const clicked = [];
  const page = { getByRole(role, options) { return { async click() { clicked.push({ role, ...options }); } }; } };
  assert.equal(await runCaptureActions(page, [{ type: "click", role: "button", name: "Suivant" }]), true);
  assert.deepEqual(clicked, [{ role: "button", name: "Suivant", exact: true }]);
  assert.equal(await runCaptureActions(page, [{ type: "click", role: "tab", name: "Badges" }]), true);
  assert.deepEqual(clicked.at(-1), { role: "tab", name: "Badges", exact: true });
  await assert.rejects(runCaptureActions(page, [{ type: "click", role: "button", name: "Enregistrer et continuer" }]), /non-mutating/u);
  await assert.rejects(runCaptureActions(page, [{ type: "click", role: "tab", name: "Publier les modifications" }]), /non-mutating/u);
});

test("run metadata and errors retain canonical paths without dynamic secrets", () => {
  const options = describeBrowserOptions({ baseUrl: "http://127.0.0.1:3000", families: [], roles: [], subviews: [], types: [], browser: "chromium", locale: "fr-FR", mode: "exhaustif", displayMode: "exhaustif", theme: "mixed", viewports: ["desktop"], concurrency: 1, retries: 0,
    routes: ["/invite/SECRET-TOKEN?token=hidden"] }, [{ routePattern: "/invite/[token]" }]);
  assert.deepEqual(options.routes, ["/invite/[token]"]);
  assert.doesNotMatch(JSON.stringify(options), /SECRET-TOKEN|hidden/u);
  const message = sanitizeMessage(new Error("navigation /invite/SECRET-TOKEN?token=hidden"), {
    routePattern: "/invite/[token]", route: "/invite/SECRET-TOKEN", expectedQuery: { token: "hidden" },
  });
  assert.doesNotMatch(message, /SECRET-TOKEN|hidden/u);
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

test("capture output stays in the verified source repository after candidate cleanup", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "pages-capture-root-"));
  const sourceRepository = path.join(directory, "source");
  const candidateRepository = path.join(directory, "candidate");
  try {
    await fs.mkdir(sourceRepository);
    await fs.mkdir(candidateRepository);
    const runRoot = getCaptureRunRoot(sourceRepository);
    assert.equal(runRoot, path.join(sourceRepository, "artifacts", "validation", "pages-site-captures"));
    await fs.mkdir(runRoot, { recursive: true });
    await fs.writeFile(path.join(runRoot, "proof"), "retained");
    await fs.rm(candidateRepository, { recursive: true });
    assert.equal(await fs.readFile(path.join(runRoot, "proof"), "utf8"), "retained");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("resume requires a coherent SHA-256 image and provenance sidecar, then retries safely", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "pages-capture-resume-"));
  try {
    const bytes = await sharp({ create: { width: 1440, height: 1100, channels: 4, background: "#23804c" } }).webp({ lossless: true }).toBuffer();
    const digest = createHash("sha256").update(bytes).digest("hex");
    const runtimeSha = "a".repeat(40);
    const runtimeAttestation = { runtimeAttested: true, checkoutSha: runtimeSha, runtimeSha,
      candidateTreeSha: "b".repeat(40), candidateAttestationMethod: "materialized-git-tree-v1",
      buildId: "test-build", buildManifestSha256: "e".repeat(64) };
    const runManifest = { repositorySha: runtimeSha, checkoutSha: runtimeSha, runtimeSha, runtimeAttestation };
    const sourceRoute = screenCaptureRoutes.find((route) => route.runtimeSource);
    assert.ok(sourceRoute);
    const runtimeSourceSha = await hashCaptureRuntimeSource(repoRoot, sourceRoute.runtimeSource);
    assert.ok(runtimeSourceSha);
    const runnerSha = createHash("sha256").update(await fs.readFile(new URL("./capture-pages.mjs", import.meta.url))).digest("hex");
    const target = { captureKey: "ok", capture_id: "capture-test-desktop", surfaceId: "surface-test", captureTitle: "Capture test", captureType: "PAGE", routePattern: sourceRoute.routePattern, viewId: "default", sessionProfile: "anonymous", viewport: "desktop", runtimeSource: sourceRoute.runtimeSource };
    const provenance = { schemaVersion: 1, captureKey: "ok", image: "ok.webp", imageSha256: digest,
      ...createCaptureRuntimeSidecarEvidence(runManifest),
      routePattern: sourceRoute.routePattern, capture_id: target.capture_id, surface_id: target.surfaceId, captureTitle: target.captureTitle, captureType: target.captureType, activeView: "default", role: "anonymous",
      viewport: { name: "desktop", width: 1440, height: 960, zoomPercent: 100, capturedPixelWidth: 1440, capturedPixelHeight: 1100 },
      lossless: true, fullPage: true,
      captureTool: CAPTURE_TOOL_NAME, captureToolSha256: runnerSha, runtimeSource: sourceRoute.runtimeSource, runtimeSourceSha256: runtimeSourceSha };
    const provenanceBytes = Buffer.from(JSON.stringify(provenance));
    const provenanceSha = createHash("sha256").update(provenanceBytes).digest("hex");
    await fs.writeFile(path.join(directory, "ok.webp"), bytes);
    await fs.writeFile(path.join(directory, "ok.provenance.json"), provenanceBytes);
    const targets = [target, { captureKey: "failed" }, { ...target, captureKey: "corrupt" }, { ...target, captureKey: "missing-sidecar" }];
    const captures = {
      ok: { status: "success", artifacts: [{ image: "ok.webp", provenance: "ok.provenance.json", sha256: digest, provenanceSha256: provenanceSha }] },
      failed: { status: "failed", attempts: 1 },
      corrupt: { status: "success", artifacts: [{ image: "ok.webp", provenance: "ok.provenance.json", sha256: "c".repeat(64), provenanceSha256: provenanceSha }] },
      "missing-sidecar": { status: "success", artifacts: [{ image: "ok.webp", sha256: digest }] },
    };
    runManifest.captures = captures;
    const remaining = await planResumeTargets(targets, captures, directory, runManifest, runtimeAttestation);
    assert.deepEqual(remaining.map(({ captureKey }) => captureKey), ["failed", "corrupt", "missing-sidecar"]);
    assert.equal(captures.corrupt.status, "failed");
    assert.equal(await verifyCaptureArtifact(directory, captures.ok.artifacts[0], target, runManifest, runtimeAttestation), true);
    assert.equal(await verifyCaptureArtifact(directory, captures.ok.artifacts[0], target, runManifest), false);
    assert.equal(await verifyCaptureArtifact(directory, captures.ok.artifacts[0], target, runManifest, { ...runtimeAttestation, buildId: "other-build" }), false);
    const staleRunManifest = { ...runManifest, runtimeAttestation: { ...runtimeAttestation, candidateTreeSha: "c".repeat(40) } };
    assert.equal(isRuntimeAttestationValid(staleRunManifest, runtimeAttestation.candidateTreeSha), false);
    const staleCapture = { status: "success", artifacts: captures.ok.artifacts };
    const staleCaptures = { ok: staleCapture };
    assert.deepEqual(await planResumeTargets([target], staleCaptures, directory, staleRunManifest, runtimeAttestation), [target]);
    assert.equal(staleCapture.status, "failed");
    const runnerRelativePath = { ...provenance, captureTool: "documentation/pages_site/screen/capture-pages.mjs" };
    const runnerPathBytes = Buffer.from(JSON.stringify(runnerRelativePath));
    await fs.writeFile(path.join(directory, "ok.provenance.json"), runnerPathBytes);
    captures.ok.artifacts[0].provenanceSha256 = createHash("sha256").update(runnerPathBytes).digest("hex");
    assert.equal(await verifyCaptureArtifact(directory, captures.ok.artifacts[0], target, runManifest, runtimeAttestation), true);
    const wrongSource = { ...provenance, runtimeSourceSha256: "b".repeat(64) };
    const wrongSourceBytes = Buffer.from(JSON.stringify(wrongSource));
    await fs.writeFile(path.join(directory, "ok.provenance.json"), wrongSourceBytes);
    captures.ok.artifacts[0].provenanceSha256 = createHash("sha256").update(wrongSourceBytes).digest("hex");
    assert.equal(await verifyCaptureArtifact(directory, captures.ok.artifacts[0], target, runManifest, runtimeAttestation), false);

    const textImageBytes = Buffer.from("synthetic-webp-evidence");
    const textImageSha = createHash("sha256").update(textImageBytes).digest("hex");
    const textProvenanceBytes = Buffer.from(JSON.stringify({ ...provenance, imageSha256: textImageSha }));
    await fs.writeFile(path.join(directory, "ok.webp"), textImageBytes);
    await fs.writeFile(path.join(directory, "ok.provenance.json"), textProvenanceBytes);
    const textArtifact = { image: "ok.webp", provenance: "ok.provenance.json", sha256: textImageSha,
      provenanceSha256: createHash("sha256").update(textProvenanceBytes).digest("hex") };
    assert.equal(await verifyCaptureArtifact(directory, textArtifact, target, runManifest, runtimeAttestation), false);
    assert.deepEqual(await planResumeTargets([target], { ok: { status: "success", artifacts: [textArtifact] } }, directory, runManifest, runtimeAttestation), [target]);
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
  await seedCapturePreferences(context);
  assert.equal(context.cookies.some(({ name, value }) => name === "__session" && value === "authorized-fixture"), true);
  const consent = context.scripts.find(({ argument }) => argument?.entries?.some(({ name }) => name === "cleanmymap_cookie_consent"));
  assert.ok(consent);
  const values = new Map([["cleanmymap.display_mode_pending_sync", "1"]]);
  const window = { location: { origin: "http://localhost:3000" }, localStorage: { setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) } };
  vm.runInNewContext(`(${consent.script.toString()})(argument)`, { argument: consent.argument, window });
  const preferences = context.scripts.at(-1);
  vm.runInNewContext(`(${preferences.script.toString()})(argument)`, { window, argument: preferences.argument });
  assert.equal(values.get("cleanmymap.theme"), "mixed");
  assert.equal(values.get("cleanmymap.display_mode"), "exhaustif");
  assert.equal(values.get("cleanmymap.locale"), "fr");
  assert.equal(values.has("cleanmymap.display_mode_pending_sync"), false);
  assert.equal(await installRejectedCookieConsent(context, "https://example.invalid"), false);
});

test("effective local preferences are verified without a remote account write", async () => {
  const state = { consent: "rejected", analytics: false, theme: "mixed", documentTheme: "mixed", displayMode: "exhaustif", documentDisplayMode: "exhaustif", locale: "fr", documentLocale: "fr", preferenceCookies: "cleanmymap.locale=fr; cleanmymap.display_mode=exhaustif" };
  const page = { async evaluate() { return state; } };
  assert.equal(await assertCapturePreferences(page, true, { locale: "fr-FR", theme: "mixed", displayMode: "exhaustif" }), undefined);
  await assert.rejects(assertCapturePreferences({ async evaluate() { return { ...state, documentDisplayMode: "sobre" }; } }, true,
    { locale: "fr-FR", theme: "mixed", displayMode: "exhaustif" }), /display mode is not active/u);
  await assert.rejects(assertCapturePreferences({ async evaluate() { return { ...state, documentLocale: "en" }; } }, true,
    { locale: "fr-FR", theme: "mixed", displayMode: "exhaustif" }), /locale is not active/u);
});

test("local QA preferences are asserted from the DOM without persisted state", async () => {
  const options = { locale: "fr-FR", theme: "mixed", displayMode: "exhaustif" };
  const state = { consent: null, analytics: null, theme: null, documentTheme: "mixed", displayMode: null,
    documentDisplayMode: "exhaustif", locale: null, documentLocale: "fr", preferenceCookies: "" };
  const page = { async evaluate() { return state; } };
  assert.equal(await assertCapturePreferences(page, false, options, true), undefined);
  await assert.rejects(assertCapturePreferences({ async evaluate() { return { ...state, preferenceCookies: "cleanmymap.locale=fr" }; } }, false, options, true), /persisted preferences/u);
  await assert.rejects(assertCapturePreferences({ async evaluate() { return { ...state, documentTheme: "light" }; } }, false, options, true), /DOM preferences/u);
});

test("candidate runtime attestation requires the exact served build manifest", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-capture-runtime-attestation-"));
  try {
    const sha = "a".repeat(40);
    const buildId = "candidate-build";
    const localPath = path.join(root, "apps/web/.next/static", buildId, "_buildManifest.js");
    await fs.mkdir(path.dirname(localPath), { recursive: true });
    await fs.mkdir(path.join(root, "apps/web/.next"), { recursive: true });
    await fs.writeFile(path.join(root, "apps/web/.next/BUILD_ID"), buildId);
    const manifestBytes = Buffer.from("window.__BUILD_PROOF__ = true;");
    await fs.writeFile(localPath, manifestBytes);
    const attestation = await attestCaptureRuntime({
      repositoryRoot: root,
      baseUrl: "http://127.0.0.1:31843",
      environment: { CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE", CMM_CANONICAL_REPO_ROOT: "C:/canonical", CMM_DYNAMIC_CANDIDATE_ROOT: root, CMM_DYNAMIC_CANDIDATE_SHA: sha },
      getCheckoutSha: () => sha,
      verifyCandidate: () => ({ verified: true, candidateSha: sha, candidateTreeSha: "b".repeat(40), method: "fixture-proof" }),
      fetchImpl: async (url) => ({ status: 200, url: String(url), async arrayBuffer() { return manifestBytes; } }),
    });
    assert.equal(attestation.checkoutSha, sha);
    assert.equal(attestation.runtimeSha, sha);
    assert.equal(attestation.runtimeAttested, true);
    await assert.rejects(attestCaptureRuntime({
      repositoryRoot: root, baseUrl: "http://127.0.0.1:31843", environment: {},
    }), /CAPTURE_RUNTIME_UNATTESTED/u);
    await assert.rejects(attestCaptureRuntime({
      repositoryRoot: root,
      baseUrl: "http://127.0.0.1:31843",
      environment: { CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE", CMM_CANONICAL_REPO_ROOT: "C:/canonical", CMM_DYNAMIC_CANDIDATE_ROOT: root, CMM_DYNAMIC_CANDIDATE_SHA: sha },
      getCheckoutSha: () => sha,
      verifyCandidate: () => ({ verified: true, candidateSha: sha, candidateTreeSha: "b".repeat(40), method: "fixture-proof" }),
      fetchImpl: async (url) => ({ status: 200, url: String(url), async arrayBuffer() { return Buffer.from("different build"); } }),
    }), /CAPTURE_RUNTIME_BUILD_MISMATCH/u);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

function makeReadinessNode(tagName, { visible = true, attrs = {}, parent = null } = {}) {
  return {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    hidden: !visible,
    parentElement: parent,
    style: { display: visible ? "block" : "none", visibility: "visible" },
    getClientRects() { return visible ? [{ width: 100, height: 40 }] : []; },
    getAttribute(name) { return attrs[name] ?? null; },
    closest(selector) { return selector === "[role='tabpanel']" ? parent : null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    childElementCount: 0,
  };
}

function makeReadinessPage({ loading = [], images = [], canvases = [], maps = [], svgs = [] } = {}) {
  const document = {
    fonts: { status: "loaded", ready: Promise.resolve() },
    images,
    documentElement: { lang: "fr", scrollHeight: 100 },
    body: { scrollHeight: 100 },
    querySelectorAll(selector) {
      if (selector === "[aria-busy='true'], [data-loading='true']") return loading;
      if (selector === "canvas") return canvases;
      if (selector === ".leaflet-container, .maplibregl-map, .mapboxgl-map, [data-map-container]") return maps;
      if (selector === "svg") return svgs;
      return [];
    },
  };
  const window = { getComputedStyle(element) { return element.style; } };
  const evaluate = (fn, nodes, arg) => vm.runInNewContext(`(${fn.toString()})(${nodes === undefined ? "" : "nodes"}${arg === undefined ? "" : ", arg"})`, { document, window, nodes, arg, Uint8Array, Uint8ClampedArray });
  const page = {
    async waitForLoadState() {},
    locator(selector) {
      const nodes = selector === "canvas" ? canvases
        : selector === "img" ? images
          : selector === "svg" ? svgs
            : selector.includes("leaflet-container") || selector.includes("maplibre") || selector.includes("mapbox") || selector.includes("data-map-container") ? maps
              : loading;
      return {
        first() { return { async waitFor() {} }; },
        async evaluateAll(fn, arg) { return evaluate(fn, nodes, arg); },
      };
    },
    async evaluate(fn) { return evaluate(fn); },
    async waitForFunction(fn, _arg, options = {}) {
      const end = Date.now() + Math.min(options.timeout ?? 100, 100);
      do {
        if (evaluate(fn)) return true;
        await new Promise((resolve) => setTimeout(resolve, 1));
      } while (Date.now() < end);
      throw new Error("waitForFunction timeout");
    },
  };
  return { page, document };
}

test("hidden tab panels do not block initial or final readiness", async () => {
  const hiddenPanel = makeReadinessNode("div", { visible: false, attrs: { role: "tabpanel", "aria-labelledby": "learn-tab-odd" } });
  const hiddenLoader = makeReadinessNode("div", { visible: false, attrs: { role: "status", "data-testid": "deferred-panel-loader" }, parent: hiddenPanel });
  const hiddenCanvas = makeReadinessNode("canvas", { visible: false, parent: hiddenPanel });
  hiddenCanvas.width = 0;
  hiddenCanvas.height = 0;
  const hiddenImage = makeReadinessNode("img", { visible: false, parent: hiddenPanel });
  hiddenImage.complete = false;
  hiddenImage.decode = async () => { throw new Error("hidden image should not be decoded"); };
  const hiddenMap = makeReadinessNode("div", { visible: false, attrs: { "data-map-container": "" }, parent: hiddenPanel });
  const { page } = makeReadinessPage({ loading: [hiddenLoader], images: [hiddenImage], canvases: [hiddenCanvas], maps: [hiddenMap] });
  await assert.doesNotReject(waitForPageReadiness(page, 25, true, "initial"));
  await assert.doesNotReject(waitForPageReadiness(page, 25, true));
});

test("visible deferred loading is awaited after it settles", async () => {
  const activePanel = makeReadinessNode("div", { attrs: { role: "tabpanel", "aria-labelledby": "learn-tab-climat-planete" } });
  const loadingNode = makeReadinessNode("div", { attrs: { role: "status", "data-testid": "climate-deferred-loader" }, parent: activePanel });
  const readiness = makeReadinessPage({ loading: [loadingNode] });
  await waitForPageReadiness(readiness.page, 100, false, "initial");
  let y = 0;
  const evaluate = readiness.page.evaluate.bind(readiness.page);
  readiness.page.evaluate = async (fn) => {
    const source = fn.toString();
    if (source.includes("Math.max(document.body.scrollHeight")) return { height: 1_000, y, viewport: 500 };
    if (source.includes("window.innerHeight")) return 500;
    if (source.includes("window.innerWidth")) return 800;
    if (source.includes("window.scrollY")) return y;
    return evaluate(fn);
  };
  readiness.page.mouse = {
    async move() {},
    async wheel(_x, delta) {
      y = Math.max(0, Math.min(500, y + delta));
      if (delta > 0) { loadingNode.hidden = true; loadingNode.style.display = "none"; }
    },
  };
  readiness.page.waitForTimeout = async () => {};
  await scrollPageWithInput(readiness.page, { settleMs: 0 });
  assert.equal(y, 0, "real input scroll should return to the top after activating deferred content");
  await assert.doesNotReject(waitForPageReadiness(readiness.page, 100, false));
});

test("visible loading timeout names sanitized rendered blockers", async () => {
  const activePanel = makeReadinessNode("div", { attrs: { role: "tabpanel", "aria-labelledby": "learn-tab-climat-planete" } });
  const loadingNode = makeReadinessNode("div", { attrs: { role: "status", "data-testid": "climate-loader", "aria-busy": "true", "data-private": "never-report-this" }, parent: activePanel });
  const { page } = makeReadinessPage({ loading: [loadingNode] });
  await assert.rejects(waitForPageReadiness(page, 15, false), (error) => {
    assert.match(error.message, /Rendered loading state did not settle/u);
    assert.match(error.message, /climate-loader/u);
    assert.match(error.message, /climat-planete/u);
    assert.doesNotMatch(error.message, /never-report-this/u);
    return true;
  });
});

test("QA map readiness accepts its local synthetic background without tiles", async () => {
  const syntheticBackground = makeReadinessNode("div", { attrs: { "aria-label": "Fond cartographique synthétique local" } });
  const localMap = makeReadinessNode("div", { attrs: { "data-map-container": "" } });
  localMap.querySelector = (selector) => {
    return selector === '[aria-label="Fond cartographique synthétique local"]' ? syntheticBackground : null;
  };
  const { page } = makeReadinessPage({ maps: [localMap] });
  await assert.doesNotReject(waitForPageReadiness(page, 25, true));
});

test("canvas dimensions alone do not satisfy deferred graphics readiness", async () => {
  const runWithPixels = async (pixelFactory) => {
    const canvas = makeReadinessNode("canvas");
    canvas.width = 32;
    canvas.height = 32;
    canvas.getContext = (kind) => kind === "2d"
      ? { getImageData(_x, _y, width, height) { return { data: pixelFactory(width * height * 4) }; } }
      : null;
    const { page } = makeReadinessPage({ canvases: [canvas] });
    return waitForPageReadiness(page, 25, true);
  };
  const blank = (length) => new Uint8ClampedArray(length).fill(255);
  const painted = (length) => {
    const data = new Uint8ClampedArray(length);
    for (let index = 0; index < length; index += 4) {
      data[index] = (index / 4) % 2 ? 20 : 240;
      data[index + 1] = 50;
      data[index + 2] = 80;
      data[index + 3] = 255;
    }
    return data;
  };
  await assert.rejects(runWithPixels(blank), /Rendered canvas graphics did not settle/u);
  await assert.doesNotReject(runWithPixels(painted));
});

test("scrolling back to the top is bounded when real input cannot move the page", async () => {
  let y = 0;
  const page = {
    async evaluate(fn) {
      const source = fn.toString();
        if (source.includes("Math.max(document.body.scrollHeight")) return { height: 1_000, y, viewport: 500 };
      if (source.includes("window.innerHeight")) return 500;
      if (source.includes("window.innerWidth")) return 800;
      if (source.includes("window.scrollY")) return y;
        return null;
    },
    mouse: { async move() {}, async wheel(_x, delta) { if (delta > 0) y = Math.min(500, y + delta); } },
    async waitForTimeout() {},
  };
  const started = Date.now();
  await assert.rejects(scrollPageWithInput(page, { maxDurationMs: 200, settleMs: 0 }), /could not return to the top/u);
  assert.ok(Date.now() - started < 1_000);
});

test("manifest generation remains canonical and captures every eligible view", () => {
  const generated = buildCaptureManifest();
  assert.deepEqual(generated, captureManifest);
  assert.equal(generated.routes.length, generated.summary.indexEntries);
  assert.equal(generated.routes.some(({ classification }) => classification === "MANUAL_OWNER"), false);
  const ownerSurfaces = generated.routes.filter(({ classification }) => classification === "AUTOMATED");
  assert.equal(ownerSurfaces.length, generated.summary.canonicalOwnedSurfaces);
  assert.equal(new Set(ownerSurfaces.map(({ surface_id }) => surface_id)).size, ownerSurfaces.length);
  assert.ok(ownerSurfaces.every(({ captureViews }) => captureViews?.length > 0), "every owner surface has an explicit page or subview capture plan");
  const captureIds = ownerSurfaces.flatMap(({ captureViews }) => captureViews.map(({ capture_id }) => capture_id));
  assert.equal(new Set(captureIds).size, captureIds.length, "capture ids are unique across all views");
  assert.ok(ownerSurfaces.every(({ captureViews }) => captureViews.every(({ type }) => ["PAGE", "SUBVIEW", "COMPATIBILITY_RENDER", "QA"].includes(type))));
  assert.ok(generated.expectedCaptures.every(({ viewport }) => ["desktop", "mobile"].includes(viewport)));
  assert.equal(generated.expectedCaptures.length, captureIds.length * 2, "every eligible view has desktop and mobile targets");
  assert.equal(new Set(generated.expectedCaptures.map(({ capture_id }) => capture_id)).size, generated.expectedCaptures.length);
  const readyCaptureKeys = [...new Set(generated.expectedCaptures.filter(({ readiness }) => readiness === "ready-for-authorized-view")
    .map(({ route, viewId, sessionProfile }) => `${route}|${viewId}|${sessionProfile}`))].sort();
  assert.deepEqual(screenCaptureRoutes.map(({ route, viewId, sessionProfile }) => `${route}|${viewId}|${sessionProfile}`).sort(), readyCaptureKeys,
    "manifest readiness and runner execution use the same per-view availability decision");
  assert.ok(generated.routes.filter(({ fixture }) => fixture?.status === "required-before-capture")
    .every(({ captureGaps }) => captureGaps.length > 0), "missing parameters and business harnesses remain explicit");
  assert.equal(generated.summary.automatedSurfaces, generated.routes.filter(({ classification }) => classification === "AUTOMATED").length);
  assert.equal(generated.summary.pureRedirects, generated.routes.filter(({ classification }) => classification === "PURE_REDIRECT").length);
  assert.equal(generated.routes.filter(({ classification, fixture }) => classification === "AUTOMATED" && fixture.status === "ready-for-authorized-view")
    .every(({ captureViews }) => Array.isArray(captureViews) && captureViews.length > 0), true);
  const targets = expandCaptureTargets(screenCaptureRoutes, ["desktop", "mobile"]);
  assert.equal(targets.length, screenCaptureRoutes.length * 2);
  assert.equal(screenCaptureRoutes.every((target) => {
    const record = generated.routes.find(({ route }) => route === target.routePattern);
    return record?.classification === "AUTOMATED"
      && !(record.fixture?.businessRequirements ?? []).length
      && !(target.businessRequirements ?? []).length;
  }), true);
  const elus = generated.routes.find(({ route }) => route === "/sections/elus");
  assert.equal(elus.classification, "AUTOMATED");
  assert.equal(screenCaptureRoutes.some(({ route }) => route === "/sections/elus"), true);
  assert.equal(screenCaptureRoutes.some(({ route }) => route === "/spogomi/reglements-documents#participants"), true);
  assert.equal(generated.routes.some(({ route, classification }) => route === "/explorer" && classification !== "MANUAL_OWNER"), true);
  assert.equal(generated.routes.some(({ route, classification }) => route === "/sections/feedback" && classification !== "MANUAL_OWNER"), true);
  assert.equal(generated.routes.find(({ route }) => route === "/admin/services").classification, "AUTOMATED");
  assert.equal(generated.routes.find(({ route }) => route === "/profil/[profile]").classification, "AUTOMATED");
  const spogomiCreation = generated.routes.find(({ route }) => route === "/spogomi/nouveau");
  assert.deepEqual(spogomiCreation.captureViews.map(({ sessionProfile }) => sessionProfile), ["admin", "admin", "max"]);
  assert.ok(spogomiCreation.accessScenarios.some(({ sessionProfile, expected }) => sessionProfile === "max" && /requireAdminAccess/u.test(expected)));
  const publicPreview = generated.routes.find(({ route }) => route === "/preview/actions/new");
  assert.equal(publicPreview.sessionProfile, "anonymous");
  assert.equal(publicPreview.sessionRequirement, "anonymous-required");
  assert.equal(publicPreview.captureViews[0].sessionProfile, "anonymous");
  assert.equal(publicPreview.captureViews[0].expectedRole, "anonymous");
  assert.equal(publicPreview.captureViews[0].type, "QA");
  assert.ok(publicPreview.captureViews[0].title);
  assert.ok(publicPreview.captureViews[0].requiredHarnesses.some((entry) => entry.includes("127.0.0.1")));
  assert.equal(screenCaptureRoutes.some(({ route, sessionProfile }) => route === "/preview/actions/new" && sessionProfile === "anonymous"), true);
  const qaPreview = screenCaptureRoutes.find(({ route }) => route === "/preview/actions/new");
  assert.equal(qaPreview?.captureType, "QA");
  assert.equal(qaPreview?.localQaOnly, true);
  assert.ok(qaPreview?.requiredHarnesses.some((entry) => entry.includes("CMM_QA_PREVIEWS=1")));
  assert.equal(generated.routes.find(({ route }) => route === "/onboarding").sessionProfile, "benevole");
  assert.deepEqual(generated.routes.find(({ route }) => route === "/onboarding").captureViews.map(({ expectedRole }) => expectedRole), ["benevole", "authenticated", "authenticated", "authenticated"]);
  for (const route of ["/parcours", "/parcours/[profile]"]) {
    const record = generated.routes.find((item) => item.route === route);
    assert.deepEqual(record.captureViews.map(({ sessionProfile }) => sessionProfile), ["anonymous"]);
    assert.ok(record.accessScenarios.some(({ sessionProfile, expected }) => sessionProfile === "authenticated" && /conditional redirect/u.test(expected)));
  }
  assert.equal(generated.routes.find(({ route }) => route === "/profil").captureViews.length, 7);
  assert.equal(generated.routes.find(({ route }) => route === "/profil/[profile]").captureViews.length, 5);
  const annuaire = generated.routes.find(({ route }) => route === "/sections/annuaire");
  assert.deepEqual(annuaire.captureViews.map(({ id }) => id), ["default", "directory", "map"]);
  assert.ok(annuaire.captureViews.every(({ activeSubview }) => activeSubview?.selector.includes("aria-selected=\"true\"")));
  assert.deepEqual(annuaire.captureViews.map(({ expectedQuery }) => expectedQuery.tab ?? null), [null, "directory", "map"]);
  assert.deepEqual(generated.routes.find(({ route }) => route === "/learn/comprendre").captureViews.map(({ id }) => id), ["default", "ordres-de-grandeur", "climat-planete", "odd", "politiques", "art"]);
  const learnTabs = generated.routes.find(({ route }) => route === "/learn/comprendre").captureViews.filter(({ id }) => id !== "default");
  assert.ok(learnTabs.every((view) => view.actions?.length === 1 && view.actions[0].role === "tab" && view.actions[0].name === view.title),
    "local learning subviews must activate their real tab before asserting the selected panel");
  assert.deepEqual(generated.routes.find(({ route }) => route === "/sections/messagerie").captureViews.map(({ id }) => id), ["default", "private-messages"]);
  const admin = generated.routes.find(({ route }) => route === "/admin");
  assert.equal(admin.captureViews.find(({ id }) => id === "advanced").expectedRole, "max");
  assert.equal(admin.captureViews.find(({ id }) => id === "advanced").sessionProfile, "max");
  for (const route of generated.routes.filter(({ accessDescription }) => accessDescription.includes("auth-disabled-gate"))) {
    const gate = route.captureViews.find(({ id }) => id === "anonymous-access-gate");
    assert.equal(gate?.expectedRole, "anonymous");
    assert.match(gate?.activeSubview?.panel?.selector ?? "", /data-auth-gate-card/u);
  }
  assert.ok(generated.routes.find(({ route }) => route === "/preview/actions/new").captureViews.every(({ type }) => type === "QA"));
  assert.ok(generated.routes.find(({ route }) => route === "/actions/new").captureViews.find(({ id }) => id === "default").requiredHarnesses.includes("authorized storage state: benevole") === false);
  const actionCreation = generated.routes.find(({ route }) => route === "/actions/new");
  assert.equal(actionCreation.captureViews.find(({ id }) => id === "default").fixture.status, "ready-for-authorized-view");
  assert.equal(actionCreation.captureViews.find(({ id }) => id === "day").fixture.status, "required-before-capture");
  assert.ok(actionCreation.accessScenarios.some(({ sessionProfile, expected }) => sessionProfile === "anonymous" && /mutations and persistence require authentication/u.test(expected)));
  const gamification = generated.routes.find(({ route }) => route === "/sections/gamification");
  assert.equal(gamification.captureViews.find(({ id }) => id === "default").fixture.status, "ready-for-authorized-view");
  assert.deepEqual(gamification.captureViews.find(({ id }) => id === "receipt-detail").fixture.queryParams, { receipt: "<fixture-required>" });
  assert.ok(gamification.captureViews.find(({ id }) => id === "receipt-detail").requiredHarnesses.includes("synthetic query fixture: receipt"));
  assert.ok(generated.routes.find(({ route }) => route === "/sections/elus").sommaireProfiles.includes("max"));
  assert.ok(generated.routes.find(({ route }) => route === "/spogomi/demonstration/cachan").captureViews.some(({ expectedQuery }) => expectedQuery.division === "world_cup"));
  assert.deepEqual(generated.routes.find(({ route }) => route === "/spogomi/mes-evenements").captureViews.map(({ expectedQuery }) => expectedQuery.parcours ?? null), [null, "volunteers", "referees", "organizers"]);
  assert.deepEqual(generated.routes.find(({ route }) => route === "/onboarding").captureViews.map(({ id }) => id), ["default", "identity", "usage", "location"]);
  assert.ok(generated.routes.find(({ route }) => route === "/dashboard").captureViews.some(({ id, route: target }) => id.startsWith("legacy-") && target.endsWith("#notifications")));
  assert.ok(generated.routes.find(({ route }) => route === "/profil").captureViews.some(({ type }) => type === "COMPATIBILITY_RENDER"));
  assert.ok(generated.routes.some(({ captureViews = [] }) => captureViews.some(({ type }) => type === "QA")));
  assert.ok(generated.expectedCaptures.every(({ capture_id, viewport }) => capture_id.endsWith(`-${viewport}`)));
  assert.equal(generated.expectedCaptures.some(({ route }) => generated.routes.find((entry) => entry.route === route)?.classification === "PURE_REDIRECT"), false);
  for (const route of ["/spogomi/[eventSlug]", "/spogomi/[eventSlug]/espace", "/spogomi/[eventSlug]/equipe", "/actions/invite/[token]", "/missions/[id]", "/admin/brigade-verte/[actionId]"]) {
    const record = generated.routes.find((item) => item.route === route);
    assert.ok(record.fixture.unresolvedParams.length > 0, `${route} should remain blocked without local sensitive fixtures`);
    assert.equal(record.captureUrl, null);
    assert.ok(generated.expectedCaptures.filter((capture) => capture.surface_id === record.surface_id)
      .every((capture) => capture.readiness === "required-before-capture"));
  }
  const prints = generated.routes.find(({ route }) => route === "/prints/brigade-verte");
  assert.deepEqual(prints.fixture.businessRequirements, ["authenticatedOwner", "twoVerifiedActiveActions"]);
  assert.equal(prints.fixture.status, "required-before-capture");
  assert.equal(prints.captureViews[0].fixture.status, "required-before-capture");
});
