#!/usr/bin/env node

import os from "node:os";
import path from "node:path";
import process from "node:process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium, firefox, webkit } from "@playwright/test";
import { createRejectedCookieConsentStorageState } from "../../e2e/browser-validation-consent.mjs";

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
const repetitions = Math.max(1, Math.min(5, Number(process.env.CMM_PERF_REPETITIONS ?? 1)));
const settleMs = Math.max(500, Math.min(5000, Number(process.env.CMM_PERF_SETTLE_MS ?? 1500)));
const mapReadyTimeoutMs = Math.max(1000, Math.min(15000, Number(process.env.CMM_PERF_MAP_WAIT_MS ?? 8000)));
const runId = new Date().toISOString().replaceAll(":", "-");
const root = process.cwd();
const outputDirectory = path.join(root, "artifacts", "performance", runId);
const gitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const dirtyPaths = execFileSync("git", ["status", "--short"], { cwd: root, encoding: "utf8" })
  .split(/\r?\n/u).filter(Boolean).map((line) => line.slice(3));
const consentState = process.env.CMM_PERF_STORAGE_STATE
  ? JSON.parse(await readFile(path.resolve(process.env.CMM_PERF_STORAGE_STATE), "utf8"))
  : createRejectedCookieConsentStorageState(origin);

const instrumentation = (mode) => {
  localStorage.setItem("cleanmymap.display_mode", mode);
  localStorage.setItem("cleanmymap.display_mode_pending_sync", "1");
  window.__cmmPerf = { lcp: null, cls: 0, longTasks: [], eventDurations: [] };
  for (const [type, callback] of [
    ["largest-contentful-paint", (entry) => { window.__cmmPerf.lcp = entry.startTime; }],
    ["layout-shift", (entry) => { if (!entry.hadRecentInput) window.__cmmPerf.cls += entry.value; }],
    ["longtask", (entry) => { window.__cmmPerf.longTasks.push(entry.duration); }],
    ["event", (entry) => { if (entry.interactionId) window.__cmmPerf.eventDurations.push(entry.duration); }],
  ]) {
    try { new PerformanceObserver((list) => list.getEntries().forEach(callback)).observe({ type, buffered: true, ...(type === "event" ? { durationThreshold: 16 } : {}) }); }
    catch { /* unsupported entry type is reported as unavailable below */ }
  }
};

async function sample(browser, engineName, route, mode, iteration) {
  const context = await browser.newContext({
    storageState: consentState,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  await context.addCookies([{ name: "cleanmymap.display_mode", value: mode, url: `${origin}/` }]);
  await context.addInitScript(instrumentation, mode);
  const page = await context.newPage();
  const requests = [];
  const mapResponses = [];
  const seenApiRequestKeys = new Set();
  let mapApiResponseCount = 0;
  page.on("request", (request) => requests.push(request));
  page.on("response", (response) => {
    const url = new URL(response.url());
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
            observation.itemIds = payload.items.map((item) => item?.id).filter((id) => typeof id === "string");
          }
        } catch { /* Keep only safe response metadata when payload parsing fails. */ }
      }
      return observation;
    })());
  });

  const readSample = async (cacheState) => {
    let navigationResponse = null;
    let navigationError = null;
    const started = performance.now();
    const requestStart = requests.length;
    const mapResponseStart = mapResponses.length;
    const mapRequestStart = mapApiResponseCount;
    try {
      navigationResponse = await page.goto(new URL(route, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
      if (route === "/actions/map") {
        const deadline = Date.now() + mapReadyTimeoutMs;
        let lastCount = mapApiResponseCount;
        let quietSince = lastCount > mapRequestStart ? Date.now() : null;
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (mapApiResponseCount !== lastCount) {
            lastCount = mapApiResponseCount;
            quietSince = Date.now();
          } else if (lastCount > mapRequestStart && quietSince !== null && Date.now() - quietSince >= 500) {
            break;
          }
        }
      }
      await page.waitForTimeout(settleMs);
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
      const nav = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const scripts = resources.filter((entry) => entry.initiatorType === "script" || /\.m?js(?:\?|$)/u.test(entry.name));
      const scriptResources = scripts.map((entry) => ({
        path: new URL(entry.name).pathname,
        bytes: entry.transferSize || entry.encodedBodySize || 0,
        cached: entry.transferSize === 0,
      }));
      const memory = performance.memory;
      const state = window.__cmmPerf;
      return {
        finalPath: `${location.pathname}${location.search ? "?query-redacted" : ""}`,
        title: document.title,
        modeApplied: document.documentElement.getAttribute("data-display-mode"),
        lcpMs: state?.lcp ?? null,
        cls: state?.cls ?? null,
        navigation: nav ? { domContentLoadedMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd, transferBytes: nav.transferSize } : null,
        requestCount: resources.length,
        scriptResourceCount: scripts.length,
        scriptTransferredBytes: scripts.reduce((sum, entry) => sum + (entry.transferSize || entry.encodedBodySize || 0), 0),
        largestScriptResources: scriptResources.sort((left, right) => right.bytes - left.bytes).slice(0, 10),
        longTaskCount: state?.longTasks?.length ?? null,
        longTaskTotalMs: state?.longTasks?.reduce((sum, duration) => sum + duration, 0) ?? null,
        longestTaskMs: state?.longTasks?.length ? Math.max(...state.longTasks) : null,
        eventTimingEntries: state?.eventDurations?.length ?? null,
        maxEventDurationMs: state?.eventDurations?.length ? Math.max(...state.eventDurations) : null,
        jsHeapUsedBytes: memory?.usedJSHeapSize ?? null,
        jsHeapLimitBytes: memory?.jsHeapSizeLimit ?? null,
      };
    }).catch(() => null);
    return {
      cacheState,
      elapsedMs: Math.round((performance.now() - started) * 10) / 10,
      httpStatus: navigationResponse?.status() ?? null,
      navigationError,
      requestsStarted: requests.length - requestStart,
      apiRequestCount: apiResponses.length,
      apiResponseSummary,
      mapApiResponseCount: route === "/actions/map" ? mapApiResponseCount - mapRequestStart : null,
      mapApiQuietPeriodReached: route === "/actions/map" ? mapApiResponseCount > mapRequestStart : null,
      ...metrics,
      reliability: {
        inp: "not-measured: no representative user interaction was triggered",
        cpu: "not-measured: browser process CPU sampling is not comparable across installed engines",
        memory: engineName === "chromium" ? "Chromium JS heap estimate only; excludes browser/GPU/native memory" : "unavailable through a comparable cross-engine API",
        display: "desktop viewport on the current host; virtualization status unverified; no mobile/device emulation",
      },
    };
  };

  const cold = await readSample("cold-browser-context");
  const hot = await readSample("warm-same-context-reload");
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
      console.log(`PERF_SAMPLE: ${engineName} ${route} ${mode} ${iteration}/${repetitions} status=${result.cold.httpStatus ?? result.cold.navigationError ?? "NO_RESPONSE"} final=${result.cold.finalPath ?? "unavailable"} coldLcp=${result.cold.lcpMs ?? "NA"} coldCLS=${result.cold.cls ?? "NA"}`);
    }
  } finally {
    await browser.close();
  }
}

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  runId,
  candidate: { gitSha, dirty: dirtyPaths.length > 0, dirtyPaths },
  environment: {
    platform: process.platform,
    release: os.release(),
    architecture: os.arch(),
    cpuCount: os.availableParallelism?.() ?? os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    viewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
    displayModeSource: "localStorage cleanmymap.display_mode + runtime data-display-mode verification",
    server: process.env.CMM_PERF_SERVER_PROFILE ?? "unspecified local server profile",
    browserCache: "cold means a fresh Playwright browser context; server, OS and filesystem caches are not cold",
    repetitions,
    settleMs,
    mapReadyTimeoutMs,
    routes,
    displayModes,
    engineNames,
  },
  browserEngines: browserVersions,
  results,
};
const reportPath = path.join(outputDirectory, "route-performance.json");
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
console.log(`PERF_REPORT: ${path.relative(root, reportPath).replaceAll("\\", "/")}`);
