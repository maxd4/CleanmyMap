#!/usr/bin/env node

/* global window: readonly, document: readonly, location: readonly, localStorage: readonly, requestAnimationFrame: readonly, getComputedStyle: readonly -- globals used inside browser-evaluated callbacks */

import os from "node:os";
import path from "node:path";
import process from "node:process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chromium, firefox, webkit } from "@playwright/test";
import { createRejectedCookieConsentStorageState } from "../../e2e/browser-validation-consent.mjs";
import { summarizeSamples, validateSample, didMapApiReachQuietPeriod, servedAssetsMatchBuildManifest } from "./measurement-quality.mjs";
import { isVerifiedDynamicCandidateEvidence, verifyDynamicCandidateMaterialization } from "../ci/validation-evidence.mjs";

const origin = process.env.CMM_PERF_BASE_URL ?? "http://localhost:3000";
const parsedOrigin = new URL(origin);
if (parsedOrigin.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(parsedOrigin.hostname)) {
  throw new Error("CMM_PERF_BASE_URL must be an HTTP localhost origin; remote sites are not benchmark targets.");
}

const allRoutes = ["/", "/actions/map", "/actions/new", "/reports"];
const allDisplayModes = ["exhaustif", "minimaliste", "sobre"];
const engines = { chromium, firefox, webkit };
const selectList = (name, allowed, fallback) => {
  const selected = (process.env[name] ?? fallback.join(",")).split(",").map((value) => value.trim()).filter(Boolean);
  if (selected.some((value) => !allowed.includes(value))) throw new Error(`${name} contains an unsupported value.`);
  return [...new Set(selected)];
};
const routes = selectList("CMM_PERF_ROUTES", allRoutes, allRoutes);
const displayModes = selectList("CMM_PERF_MODES", allDisplayModes, allDisplayModes);
const engineNames = selectList("CMM_PERF_ENGINES", Object.keys(engines), Object.keys(engines));
const repetitions = Number(process.env.CMM_PERF_REPETITIONS ?? 5);
if (!Number.isInteger(repetitions) || repetitions < 5 || repetitions > 20) {
  throw new Error("CMM_PERF_REPETITIONS must be an integer from 5 to 20.");
}
const mapFixtureMode = process.env.CMM_PERF_MAP_FIXTURE ?? "synthetic-200";
if (!["synthetic-200", "live-local"].includes(mapFixtureMode)) {
  throw new Error("CMM_PERF_MAP_FIXTURE must be synthetic-200 or live-local.");
}
const fixtureId = process.env.CMM_PERF_FIXTURE_ID ?? (mapFixtureMode === "synthetic-200" ? "synthetic-map-v1-200" : "live-local-dataset-unidentified");
if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/u.test(fixtureId)) {
  throw new Error("CMM_PERF_FIXTURE_ID must be a non-sensitive fixture identifier (3–80 safe characters).");
}
const settleMs = Math.max(500, Math.min(5000, Number(process.env.CMM_PERF_SETTLE_MS ?? 1500)));
const mapReadyTimeoutMs = Math.max(1000, Math.min(15000, Number(process.env.CMM_PERF_MAP_WAIT_MS ?? 8000)));
const runId = new Date().toISOString().replaceAll(":", "-");
const root = process.cwd();
const playwrightPackage = JSON.parse(await readFile(path.join(root, "node_modules", "@playwright", "test", "package.json"), "utf8"));
const gitSha = process.env.CMM_DYNAMIC_CANDIDATE_SHA;
const canonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
const candidateRoot = process.env.CMM_DYNAMIC_CANDIDATE_ROOT;
if (!gitSha || !canonicalRoot || !candidateRoot || path.resolve(candidateRoot) !== root) {
  throw new Error("Run measurements only inside an attested immutable DYNAMIC_CANDIDATE materialization.");
}
const candidateAttestation = verifyDynamicCandidateMaterialization({ repositoryRoot: canonicalRoot, candidateRoot, candidateSha: gitSha });
if (!candidateAttestation.verified || !isVerifiedDynamicCandidateEvidence(candidateAttestation, gitSha, candidateAttestation.candidateTreeSha)) {
  throw new Error(`Candidate attestation failed: ${candidateAttestation.reason ?? "invalid proof"}`);
}
const outputDirectory = path.join(canonicalRoot, "artifacts", "performance", runId);
const consentState = process.env.CMM_PERF_STORAGE_STATE
  ? JSON.parse(await readFile(path.resolve(process.env.CMM_PERF_STORAGE_STATE), "utf8"))
  : createRejectedCookieConsentStorageState(origin);

const syntheticMapPayload = {
  status: "ok",
  count: 200,
  daysWindow: null,
  items: Array.from({ length: 200 }, (_, index) => ({
    id: `perf-fixture-${String(index + 1).padStart(3, "0")}`,
    action_date: new Date(Date.UTC(2026, 0, 1 + (index % 300))).toISOString().slice(0, 10),
    location_label: `Zone synthétique ${String(index + 1).padStart(3, "0")}, Paris`,
    latitude: 48.80 + (index % 20) * 0.006,
    longitude: 2.25 + Math.floor(index / 20) * 0.01,
    waste_kg: 1 + (index % 50),
    cigarette_butts: index * 13,
    status: "approved",
    created_by_clerk_id: null,
    record_type: "action",
    source: "actions",
  })),
  isTruncated: false,
  partialSource: false,
  sourceHealth: { partial: false, failedSources: [], availableSources: ["actions"], warnings: [] },
};
const syntheticMapFixtureBytes = Buffer.byteLength(JSON.stringify(syntheticMapPayload));

const requireAuth = process.env.CMM_PERF_REQUIRE_AUTH === "1";
const buildDirectory = path.resolve(process.env.CMM_PERF_BUILD_DIR ?? path.join(root, "apps/web/.next"));
const serverBuildId = (await readFile(path.join(buildDirectory, "BUILD_ID"), "utf8")).trim();
const buildAssetPaths = new Set();
for (const filename of ["build-manifest.json", "app-build-manifest.json", "server/app-build-manifest.json"]) {
  const contents = await readFile(path.join(buildDirectory, filename), "utf8").catch(() => null);
  if (!contents) continue;
  const manifest = JSON.parse(contents);
  const collectAssets = (value) => {
    if (Array.isArray(value)) {
      for (const entry of value) collectAssets(entry);
    } else if (typeof value === "string" && value.startsWith("static/")) {
      buildAssetPaths.add(`/_next/${value}`);
    } else if (value && typeof value === "object") {
      for (const entry of Object.values(value)) collectAssets(entry);
    }
  };
  collectAssets(manifest);
}
const collectStaticAssets = async (directory, relativePath = "") => {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const childRelativePath = path.join(relativePath, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) await collectStaticAssets(absolutePath, childRelativePath);
    else if (entry.isFile()) buildAssetPaths.add(`/_next/static/${childRelativePath.replaceAll("\\", "/")}`);
  }
};
await collectStaticAssets(path.join(buildDirectory, "static"));
if (buildAssetPaths.size === 0) throw new Error("Attested build manifests contain no static assets to verify served pages.");
const buildAssetDigests = new Map();
for (const assetPath of buildAssetPaths) {
  const relativeAssetPath = assetPath.replace(/^\/_next\//u, "");
  const contents = await readFile(path.join(buildDirectory, relativeAssetPath));
  buildAssetDigests.set(assetPath, createHash("sha256").update(contents).digest("hex"));
}
const fingerprintBuild = async () => {
  const fingerprint = createHash("sha256");
  for (const filename of ["BUILD_ID", "build-manifest.json", "app-build-manifest.json", "server/app-build-manifest.json", "app-path-routes-manifest.json", "prerender-manifest.json", "routes-manifest.json", "required-server-files.json"]) {
    const contents = await readFile(path.join(buildDirectory, filename)).catch(() => null);
    if (contents) { fingerprint.update(filename); fingerprint.update(contents); }
  }
  const addStaticFiles = async (directory, relativePath = "") => {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const childRelativePath = path.join(relativePath, entry.name);
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) await addStaticFiles(absolutePath, childRelativePath);
      else if (entry.isFile()) {
        fingerprint.update(childRelativePath.replaceAll("\\", "/"));
        fingerprint.update(await readFile(absolutePath));
      }
    }
  };
  await addStaticFiles(path.join(buildDirectory, "static"));
  return fingerprint.digest("hex");
};
const buildFingerprintSha256 = await fingerprintBuild();
if (process.env.CMM_PERF_SERVER_PROFILE !== "next-start-candidate-build") {
  throw new Error("CMM_PERF_SERVER_PROFILE must identify next-start-candidate-build for candidate-attributed measurements.");
}

const instrumentation = (mode) => {
  localStorage.setItem("cleanmymap.display_mode", mode);
  localStorage.setItem("cleanmymap.display_mode_pending_sync", "1");
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  window.__cmmPerf = { lcp: null, cls: supported.includes("layout-shift") ? 0 : null,
    longTasks: supported.includes("longtask") ? [] : null, eventDurations: supported.includes("event") ? [] : null,
    supportedEntryTypes: supported, activeObservers: [] };
  for (const [type, callback] of [
    ["largest-contentful-paint", (entry) => { window.__cmmPerf.lcp = entry.startTime; }],
    ["layout-shift", (entry) => { if (!entry.hadRecentInput && window.__cmmPerf.cls !== null) window.__cmmPerf.cls += entry.value; }],
    ["longtask", (entry) => { window.__cmmPerf.longTasks?.push(entry.duration); }],
    ["event", (entry) => { if (entry.interactionId) window.__cmmPerf.eventDurations?.push(entry.duration); }],
  ]) {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(callback)).observe({ type, buffered: true, ...(type === "event" ? { durationThreshold: 16 } : {}) });
      window.__cmmPerf.activeObservers.push(type);
    }
    catch {
      if (type === "layout-shift") window.__cmmPerf.cls = null;
      if (type === "longtask") window.__cmmPerf.longTasks = null;
      if (type === "event") window.__cmmPerf.eventDurations = null;
    }
  }
};

async function sample(browser, engineName, route, mode, iteration) {
  const context = await browser.newContext({
    storageState: consentState,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    ...(route === "/actions/map" && mapFixtureMode === "synthetic-200"
      ? { geolocation: { latitude: 48.8566, longitude: 2.3522 }, permissions: ["geolocation"] }
      : {}),
  });
  await context.addCookies([{ name: "cleanmymap.display_mode", value: mode, url: `${origin}/` }]);
  await context.addInitScript(instrumentation, mode);
  const page = await context.newPage();
  const requests = [];
  const verifiedBuildAssets = new Map();
  const assetVerificationTasks = [];
  let currentNavigationBuildAssetsSeen = false;
  const mapResponses = [];
  let latestMapItemCount = null;
  const inFlightMapRequests = new Set();
  let lastMapNetworkActivityAt = 0;
  const seenApiRequestKeys = new Set();
  let mapApiResponseCount = 0;
  page.on("request", (request) => {
    requests.push(request);
    const url = new URL(request.url());
    if (url.origin === origin && url.pathname.startsWith("/api/actions/map")) {
      inFlightMapRequests.add(request);
      lastMapNetworkActivityAt = Date.now();
    }
  });
  page.on("requestfinished", (request) => {
    if (inFlightMapRequests.delete(request)) lastMapNetworkActivityAt = Date.now();
  });
  page.on("requestfailed", (request) => {
    if (inFlightMapRequests.delete(request)) lastMapNetworkActivityAt = Date.now();
  });
  if (route === "/actions/map" && mapFixtureMode === "synthetic-200") {
    await page.route("**/api/actions/map/initial-nearest**", async (requestRoute) => {
      const requestedUrl = new URL(requestRoute.request().url());
      if (requestedUrl.origin === origin && requestedUrl.pathname === "/api/actions/map/initial-nearest") {
        await requestRoute.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ item: null }) });
      } else {
        await requestRoute.continue();
      }
    });
    await page.route("**/api/actions/map**", async (requestRoute) => {
      const requestedUrl = new URL(requestRoute.request().url());
      if (requestedUrl.origin !== origin || requestedUrl.pathname !== "/api/actions/map") {
        await requestRoute.continue();
        return;
      }
      await requestRoute.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(syntheticMapPayload) });
    });
  }
  page.on("response", (response) => {
    const url = new URL(response.url());
    const expectedAssetDigest = url.origin === origin ? buildAssetDigests.get(url.pathname) : undefined;
    if (expectedAssetDigest) {
      assetVerificationTasks.push((async () => {
        const body = await response.body();
        const actualDigest = createHash("sha256").update(body).digest("hex");
        if (actualDigest === expectedAssetDigest) verifiedBuildAssets.set(url.pathname, actualDigest);
      })().catch(() => {}));
    }
    if (url.origin === origin && url.pathname.startsWith("/api/actions/map")) lastMapNetworkActivityAt = Date.now();
    if (url.origin !== origin || !url.pathname.startsWith("/api/")) return;
    if (url.pathname === "/api/actions/map") mapApiResponseCount += 1;
    const requestKey = `${url.pathname}${url.search}`;
    const duplicateRequest = seenApiRequestKeys.has(requestKey);
    seenApiRequestKeys.add(requestKey);
    const mapBounds = ["south", "west", "north", "east"].every((key) => url.searchParams.has(key));
    const observation = {
      path: url.pathname,
      status: response.status(),
      duplicateRequest,
      requestShape: url.pathname === "/api/actions/map" ? {
        limit: Number(url.searchParams.get("limit")) || null,
        hasViewportBounds: mapBounds,
        hasDateFloor: url.searchParams.has("floorDate"),
      } : null,
      contentLength: Number(response.headers()["content-length"]) || null,
      itemCount: null,
      itemIds: null,
    };
    mapResponses.push((async () => {
      if (url.pathname === "/api/actions/map" && response.ok()) {
        try {
          const payload = await response.json();
          if (Array.isArray(payload?.items)) {
            observation.itemCount = payload.items.length;
            latestMapItemCount = payload.items.length;
            observation.itemIds = payload.items.map((item) => item?.id).filter((id) => typeof id === "string");
          }
        } catch { /* Keep only safe response metadata when payload parsing fails. */ }
      }
      return observation;
    })());
  });

  const measureMapInteraction = async () => {
    if (route !== "/actions/map") return { status: "not-applicable" };
    const startedAt = performance.now();
    let phase = "open filter control";
    try {
      const filterButton = page.getByRole("button", { name: "Filtrer", exact: true });
      await filterButton.waitFor({ state: "visible", timeout: 5000 });
      await filterButton.click();
      const zone = page.getByRole("searchbox", { name: "Filtrer les éléments de cette vue" });
      await zone.waitFor({ state: "visible", timeout: 3000 });
      const eventStart = await page.evaluate(() => window.__cmmPerf?.eventDurations?.length ?? null);
      phase = "apply filter and await persisted state";
      await zone.fill("Paris");
      await page.waitForFunction(() => {
        const raw = localStorage.getItem("cmm_actions_map_filters");
        return raw ? JSON.parse(raw).zoneQuery === "Paris" : false;
      }, undefined, { timeout: 3000 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const eventDurations = await page.evaluate((offset) => offset === null || !window.__cmmPerf?.eventDurations
        ? null : window.__cmmPerf.eventDurations.slice(offset), eventStart);
      const result = {
        status: "measured",
        operation: "open map filters and enter Paris zone filter",
        automationRoundTripMs: Math.round((performance.now() - startedAt) * 10) / 10,
        browserEventTimingCount: eventDurations?.length ?? null,
        browserEventTimingMaxMs: eventDurations?.length ? Math.max(...eventDurations) : null,
        browserEventTimingAvailability: eventDurations === null ? "unavailable" : "available",
        reliability: "automation round-trip includes Playwright transport; Event Timing is browser-observed but is not INP",
      };
      phase = "reset filter";
      await page.getByRole("button", { name: "Réinitialiser" }).last().click();
      await page.waitForFunction(() => {
        const raw = localStorage.getItem("cmm_actions_map_filters");
        return raw ? JSON.parse(raw).zoneQuery === "" : false;
      }, undefined, { timeout: 3000 });
      return result;
    } catch (error) {
      return { status: "unavailable", phase, error: error instanceof Error ? error.name : "unknown" };
    }
  };

  const readSample = async (cacheState) => {
    latestMapItemCount = null;
    currentNavigationBuildAssetsSeen = false;
    let navigationResponse = null;
    let navigationError = null;
    const navigationStartedAt = performance.now();
    let navigationDurationMs = null;
    let stabilizationDurationMs = null;
    let mapApiQuietPeriodReached = null;
    const requestStart = requests.length;
    const mapResponseStart = mapResponses.length;
    const mapRequestStart = mapApiResponseCount;
    try {
      navigationResponse = await page.goto(new URL(route, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
      navigationDurationMs = Math.round((performance.now() - navigationStartedAt) * 10) / 10;
      const stabilizationStartedAt = performance.now();
      if (route === "/actions/map") {
        const deadline = Date.now() + mapReadyTimeoutMs;
        let sawMapActivity = mapApiResponseCount > mapRequestStart || inFlightMapRequests.size > 0;
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          sawMapActivity ||= mapApiResponseCount > mapRequestStart || inFlightMapRequests.size > 0;
          if (didMapApiReachQuietPeriod({ sawActivity: sawMapActivity, pendingRequests: inFlightMapRequests.size,
            lastActivityAt: lastMapNetworkActivityAt, now: Date.now() })) {
            mapApiQuietPeriodReached = true;
            break;
          }
        }
        if (mapApiQuietPeriodReached !== true) mapApiQuietPeriodReached = false;
      }
      await page.waitForTimeout(settleMs);
      stabilizationDurationMs = Math.round((performance.now() - stabilizationStartedAt) * 10) / 10;
    } catch (error) {
      navigationError = error instanceof Error ? error.name : "unknown";
    }
    const apiResponses = await Promise.allSettled(mapResponses.slice(mapResponseStart));
    let previousMapItemIds = new Set();
    const apiResponseSummary = apiResponses.filter((entry) => entry.status === "fulfilled").map((entry) => {
      const { itemIds, ...safeMetadata } = entry.value;
      const currentMapItemIds = new Set(itemIds ?? []);
      const overlapWithPreviousItemCount = entry.value.path === "/api/actions/map"
        ? [...currentMapItemIds].filter((id) => previousMapItemIds.has(id)).length
        : null;
      if (entry.value.path === "/api/actions/map") previousMapItemIds = currentMapItemIds;
      return { ...safeMetadata, overlapWithPreviousItemCount };
    });
    const metrics = await page.evaluate(() => {
      const visible = (selector) => [...document.querySelectorAll(selector)].some((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
      const nav = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const scripts = resources.filter((entry) => entry.initiatorType === "script" || /\.m?js(?:\?|$)/u.test(entry.name));
      const media = resources.filter((entry) => ["img", "audio", "video"].includes(entry.initiatorType)
        || /\.(?:avif|gif|jpe?g|png|svg|webp|mp3|m4a|ogg|wav|mp4|webm)(?:\?|$)/iu.test(entry.name));
      const scriptResources = scripts.map((entry) => {
        const finite = (value) => Number.isFinite(value) && value >= 0 ? value : null;
        const transferSizeBytes = finite(entry.transferSize);
        const encodedBodySizeBytes = finite(entry.encodedBodySize);
        const decodedBodySizeBytes = finite(entry.decodedBodySize);
        const transferObservation = transferSizeBytes === null ? "unavailable"
          : transferSizeBytes === 0 ? encodedBodySizeBytes > 0 ? "zero-transfer-ambiguous-cache-or-tao" : "zero-transfer-ambiguous"
            : encodedBodySizeBytes !== null && transferSizeBytes > encodedBodySizeBytes ? "network-transfer-or-revalidation" : "network-transfer";
        const orderBytes = decodedBodySizeBytes ?? encodedBodySizeBytes ?? transferSizeBytes ?? 0;
        return { path: new URL(entry.name).pathname, transferSizeBytes, encodedBodySizeBytes, decodedBodySizeBytes, transferObservation, orderBytes };
      });
      const memory = performance.memory;
      const state = window.__cmmPerf;
      return {
        finalPath: `${location.pathname}${location.search ? "?query-redacted" : ""}`,
        title: document.title,
        modeApplied: document.documentElement.getAttribute("data-display-mode"),
        characteristicContentPresent: (() => {
          if (location.pathname === "/") return visible("main h1, main [data-testid]");
          if (location.pathname === "/actions/map") return visible('[aria-label="Carte des actions"]');
          if (location.pathname === "/actions/new") return visible("[data-rubrique-report-root], form");
          if (location.pathname === "/reports") return visible('main h1') && visible('[data-testid="reports-page-tabs"]') && visible('[data-testid="reports-tab-content"]');
          return false;
        })(),
        reportsSurface: location.pathname === "/reports" ? {
          headingVisible: [...document.querySelectorAll("main h1")].some((element) => element.getClientRects().length > 0
            && /rapports d['’]impact/iu.test(element.textContent ?? "")),
          tabsVisible: [...document.querySelectorAll('[data-testid="reports-page-tabs"]')].some((element) => element.getClientRects().length > 0),
          tabContentVisible: visible('[data-testid="reports-tab-content"]'),
        } : null,
        reportsPublicSummaryPresent: location.pathname === "/reports" && visible('[data-testid="reports-public-summary"]'),
        authenticated: Boolean(window.Clerk?.user?.id && window.Clerk?.session?.status === "active"),
        authenticationEvidence: window.Clerk?.user?.id && window.Clerk?.session?.status === "active" ? "clerk-active-browser-session" : "not-authenticated",
        lcpMs: state?.lcp ?? null,
        lcpAvailability: state?.activeObservers?.includes("largest-contentful-paint") ? state.lcp === null ? "no-entry" : "available" : "unavailable",
        cls: state?.cls ?? null,
        clsAvailability: state?.cls === null || state?.cls === undefined ? "unavailable" : "available",
        navigation: nav ? { domContentLoadedMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd, transferBytes: nav.transferSize } : null,
        requestCount: resources.length,
        mediaResourceCount: media.length,
        mediaTransferSizeReportedBytes: media.reduce((sum, entry) => sum + (Number.isFinite(entry.transferSize) ? entry.transferSize : 0), 0),
        mediaEncodedBodySizeReportedBytes: media.reduce((sum, entry) => sum + (Number.isFinite(entry.encodedBodySize) ? entry.encodedBodySize : 0), 0),
        mediaTransferSizeUnavailableCount: media.filter((entry) => !Number.isFinite(entry.transferSize)).length,
        mediaTransferSizeAmbiguousCount: media.filter((entry) => entry.transferSize === 0).length,
        scriptResourceCount: scripts.length,
        scriptTransferSizeReportedBytes: scripts.reduce((sum, entry) => sum + (Number.isFinite(entry.transferSize) ? entry.transferSize : 0), 0),
        scriptEncodedBodySizeReportedBytes: scripts.reduce((sum, entry) => sum + (Number.isFinite(entry.encodedBodySize) ? entry.encodedBodySize : 0), 0),
        scriptDecodedBodySizeReportedBytes: scripts.reduce((sum, entry) => sum + (Number.isFinite(entry.decodedBodySize) ? entry.decodedBodySize : 0), 0),
        scriptZeroTransferCount: scripts.filter((entry) => entry.transferSize === 0).length,
        scriptTransferSizeUnavailableCount: scripts.filter((entry) => !Number.isFinite(entry.transferSize)).length,
        scriptTransferSizeAmbiguousCount: scripts.filter((entry) => entry.transferSize === 0).length,
        largestScriptResources: scriptResources.sort((left, right) => right.orderBytes - left.orderBytes).slice(0, 10),
        longTaskCount: state?.longTasks === null ? null : state?.longTasks?.length ?? null,
        longTaskTotalMs: state?.longTasks === null ? null : state?.longTasks?.reduce((sum, duration) => sum + duration, 0) ?? null,
        longestTaskMs: state?.longTasks?.length ? Math.max(...state.longTasks) : null,
        longTaskAvailability: state?.longTasks === null || state?.longTasks === undefined ? "unavailable" : "available",
        eventTimingEntries: state?.eventDurations === null ? null : state?.eventDurations?.length ?? null,
        maxEventDurationMs: state?.eventDurations?.length ? Math.max(...state.eventDurations) : null,
        eventTimingAvailability: state?.eventDurations === null || state?.eventDurations === undefined ? "unavailable" : "available",
        supportedEntryTypes: state?.supportedEntryTypes ?? [],
        jsHeapUsedBytes: memory?.usedJSHeapSize ?? null,
        jsHeapLimitBytes: memory?.jsHeapSizeLimit ?? null,
      };
    }).catch(() => null);
    await Promise.all(assetVerificationTasks);
    currentNavigationBuildAssetsSeen = servedAssetsMatchBuildManifest([...verifiedBuildAssets].map(([assetPath, sha256]) => ({ path: assetPath, sha256 })), buildAssetDigests);
    const interactionStartedAt = performance.now();
    const interaction = await measureMapInteraction();
    const interactionDurationMs = route === "/actions/map" ? Math.round((performance.now() - interactionStartedAt) * 10) / 10 : null;
    const sampleRecord = {
      cacheState,
      httpStatus: navigationResponse?.status() ?? null,
      navigationDurationMs,
      stabilizationDurationMs,
      interactionDurationMs,
      navigationError,
      ...metrics,
      reportsDataAvailability: metrics?.reportsPublicSummaryPresent === true ? "public-summary" : route === "/reports" ? "summary-unavailable-shell-measured" : "not-applicable",
      mapItemCount: latestMapItemCount,
      mapApiQuietPeriodReached,
      interaction,
      servedBuildAssetsMatchManifest: currentNavigationBuildAssetsSeen,
    };
    const validity = validateSample(sampleRecord, { route, mode, requireAuth });
    if (!sampleRecord.servedBuildAssetsMatchManifest) {
      validity.valid = false;
      validity.exclusionReasons.push("served-static-assets-do-not-match-attested-build-manifests");
    }
    return {
      cacheState,
      navigationDurationMs,
      stabilizationDurationMs,
      interactionDurationMs,
      httpStatus: navigationResponse?.status() ?? null,
      navigationError,
      servedBuildAssetsMatchManifest: currentNavigationBuildAssetsSeen,
      requestsStarted: requests.length - requestStart,
      apiRequestCount: apiResponses.length,
      apiResponseSummary,
      mapApiResponseCount: route === "/actions/map" ? mapApiResponseCount - mapRequestStart : null,
      mapApiQuietPeriodReached,
      interaction,
      ...metrics,
      validity,
      reliability: {
        inp: "not-measured: no representative user interaction was triggered",
        cpu: "not-measured: browser process CPU sampling is not comparable across installed engines",
        memory: engineName === "chromium" ? "Chromium JS heap estimate only; excludes browser/GPU/native memory" : "unavailable through a comparable cross-engine API",
        display: "desktop viewport on the current host; virtualization status unverified; no mobile/device emulation",
      },
    };
  };

  const cold = await readSample("fresh-context");
  const hot = await readSample("same-context-reload");
  await context.close();
  return { engine: engineName, route, displayMode: mode, iteration, cold, hot };
}

await mkdir(outputDirectory, { recursive: true });
const results = [];
const browserVersions = {};
for (const engineName of engineNames) {
  const engine = engines[engineName];
  const browser = await engine.launch({ headless: true });
  try {
    browserVersions[engineName] = browser.version();
    console.log(`PERF_ENGINE_START: ${engineName} version=${browser.version()}`);
    for (const route of routes) for (const mode of displayModes) for (let iteration = 1; iteration <= repetitions; iteration += 1) {
      const result = await sample(browser, engineName, route, mode, iteration);
      results.push(result);
      console.log(`PERF_SAMPLE: ${engineName} ${route} ${mode} ${iteration}/${repetitions} status=${result.cold.httpStatus ?? result.cold.navigationError ?? "NO_RESPONSE"} final=${result.cold.finalPath ?? "unavailable"} valid=${result.cold.validity.valid} excluded=${result.cold.validity.exclusionReasons.join(",") || "none"} coldLcp=${result.cold.lcpMs ?? "NA"} coldCLS=${result.cold.cls ?? "NA"}`);
    }
  } finally {
    await browser.close();
  }
}

const numericMetrics = ["navigationDurationMs", "stabilizationDurationMs", "interactionDurationMs", "lcpMs", "cls", "scriptTransferSizeReportedBytes", "scriptEncodedBodySizeReportedBytes", "scriptDecodedBodySizeReportedBytes", "mediaResourceCount", "mediaTransferSizeReportedBytes", "mediaEncodedBodySizeReportedBytes", "mediaTransferSizeUnavailableCount", "mediaTransferSizeAmbiguousCount", "requestCount", "longTaskTotalMs", "longestTaskMs", "maxEventDurationMs", "jsHeapUsedBytes"];
const quantile = (values, probability) => {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = (sorted.length - 1) * probability;
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
};
const grouped = new Map();
for (const result of results) for (const cacheState of ["cold", "hot"]) {
  const groupKey = `${result.engine}|${result.route}|${result.displayMode}|${cacheState}`;
  const group = grouped.get(groupKey) ?? { engine: result.engine, route: result.route, displayMode: result.displayMode, cacheState, samples: [] };
  group.samples.push(result[cacheState]);
  grouped.set(groupKey, group);
}
const summary = [...grouped.values()].map((group) => ({
  engine: group.engine, route: group.route, displayMode: group.displayMode,
  cacheState: group.cacheState, repetitions: group.samples.length,
  httpCacheComparable: group.route !== "/actions/map" || mapFixtureMode === "live-local",
  ...summarizeSamples(group.samples, numericMetrics, quantile),
}));

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  runId,
  candidate: { gitSha, gitTreeSha: candidateAttestation.candidateTreeSha, attestation: candidateAttestation,
    runnerGitBlobSha: execFileSync("git", ["hash-object", "scripts/performance/measure-browser-routes.mjs"], { cwd: root, encoding: "utf8" }).trim() },
  environment: {
    nodeVersion: process.version,
    playwrightVersion: playwrightPackage.version,
    platform: process.platform,
    release: os.release(),
    architecture: os.arch(),
    cpuCount: os.availableParallelism?.() ?? os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    viewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
    displayModeSource: "localStorage cleanmymap.display_mode + runtime data-display-mode verification",
    server: process.env.CMM_PERF_SERVER_PROFILE ?? "unspecified local server profile",
    serverBuildId,
    serverBuildDirectory: path.relative(root, buildDirectory).replaceAll("\\", "/"),
    serverBuildFingerprintSha256: buildFingerprintSha256,
    browserCache: mapFixtureMode === "synthetic-200"
      ? "not-comparable: Playwright page.route disables HTTP cache; synthetic map readings measure UI rendering only"
      : "fresh browser context versus same-context reload; server, OS, filesystem and network caches are not cold",
    repetitions,
    fixture: {
      id: fixtureId,
      mapMode: mapFixtureMode,
      mapItemCount: mapFixtureMode === "synthetic-200" ? syntheticMapPayload.items.length : null,
      syntheticMapFixtureBytes: mapFixtureMode === "synthetic-200" ? syntheticMapFixtureBytes : null,
      deterministic: mapFixtureMode === "synthetic-200",
    note: mapFixtureMode === "synthetic-200" ? "Map endpoint responses are Playwright-intercepted synthetic data; measures UI/rendering only. Route interception disables HTTP cache, so fresh/reload samples are not cache-comparable." : "Map requests use the local application API and its current local dataset; identify and preserve this dataset for comparable runs.",
    },
    settleMs,
    mapReadyTimeoutMs,
    routes,
    displayModes,
    engineNames,
  },
  browserEngines: browserVersions,
  summary,
  results,
};
const finalAttestation = verifyDynamicCandidateMaterialization({ repositoryRoot: canonicalRoot, candidateRoot, candidateSha: gitSha });
if (!finalAttestation.verified || finalAttestation.proofSha !== candidateAttestation.proofSha) {
  throw new Error("Candidate source tree changed during the performance run; discarding measurements.");
}
if (await fingerprintBuild() !== buildFingerprintSha256) throw new Error("Candidate build changed during measurement; discarding results.");
const insufficientGroups = summary.filter((group) => group.sampleCount < 5);
const reportPath = path.join(outputDirectory, "route-performance.json");
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
console.log(`PERF_REPORT: ${path.relative(canonicalRoot, reportPath).replaceAll("\\", "/")}`);
if (insufficientGroups.length) {
  console.error(`PERF_INVALID_CELLS: ${JSON.stringify(insufficientGroups.map(({ engine, route, displayMode, cacheState, sampleCount, excludedSampleCount, exclusionReasons }) => ({ engine, route, displayMode, cacheState, sampleCount, excludedSampleCount, exclusionReasons })))}`);
  process.exitCode = 1;
}
