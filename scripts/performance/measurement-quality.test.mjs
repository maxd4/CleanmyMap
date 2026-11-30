import test from "node:test";
import assert from "node:assert/strict";
import { classifyResourceTransfer, didMapApiReachQuietPeriod, servedAssetsMatchBuildManifest, summarizeSamples, validateSample } from "./measurement-quality.mjs";

test("resource timing keeps transfer, encoded and decoded byte counts independent", () => {
  assert.deepEqual(classifyResourceTransfer({ transferSize: 0, encodedBodySize: 820, decodedBodySize: 1600 }), {
    transferSizeBytes: 0,
    encodedBodySizeBytes: 820,
    decodedBodySizeBytes: 1600,
    transferObservation: "zero-transfer-ambiguous-cache-or-tao",
  });
  assert.equal(classifyResourceTransfer({ transferSize: 900, encodedBodySize: 820, decodedBodySize: 1600 }).transferObservation, "network-transfer-or-revalidation");
  assert.equal(classifyResourceTransfer({ transferSize: null, encodedBodySize: null, decodedBodySize: null }).transferObservation, "unavailable");
});

test("sample acceptance checks route, mode, métier content, map data and effective auth", () => {
  const valid = { httpStatus: 200, finalPath: "/actions/map", modeApplied: "sobre", characteristicContentPresent: true,
    mapItemCount: 200, mapApiQuietPeriodReached: true, interaction: { status: "measured" }, authenticated: true };
  assert.deepEqual(validateSample(valid, { route: "/actions/map", mode: "sobre", requireAuth: true }), { valid: true, exclusionReasons: [] });
  assert.deepEqual(validateSample({ ...valid, finalPath: "/sign-in", modeApplied: null, mapItemCount: 0, mapApiQuietPeriodReached: false, interaction: { status: "unavailable" }, authenticated: false }, { route: "/actions/map", mode: "sobre", requireAuth: true }), {
    valid: false,
    exclusionReasons: ["final-url-does-not-match-route", "display-mode-not-applied", "effective-authentication-missing", "map-data-missing", "map-api-did-not-stabilize", "map-interaction-unavailable"],
  });
});

test("304 is accepted only for a hot same-context navigation", () => {
  const sample = { httpStatus: 304, cacheState: "same-context-reload", finalPath: "/", modeApplied: "sobre", characteristicContentPresent: true };
  assert.deepEqual(validateSample(sample, { route: "/", mode: "sobre" }), { valid: true, exclusionReasons: [] });
  assert.deepEqual(validateSample({ ...sample, cacheState: "fresh-context" }, { route: "/", mode: "sobre" }), {
    valid: false,
    exclusionReasons: ["navigation-status-not-200-or-valid-cache-304"],
  });
});

test("reports shell is measurable without inventing a public data summary", () => {
  const sample = { httpStatus: 200, finalPath: "/reports", modeApplied: "sobre", characteristicContentPresent: true,
    reportsSurface: { headingVisible: true, tabsVisible: true, tabContentVisible: true }, reportsPublicSummaryPresent: false };
  assert.deepEqual(validateSample(sample, { route: "/reports", mode: "sobre" }), { valid: true, exclusionReasons: [] });
  assert.equal(validateSample({ ...sample, reportsSurface: { ...sample.reportsSurface, headingVisible: false } }, { route: "/reports", mode: "sobre" }).valid, false);
});

test("map quiet period requires completed requests and elapsed inactivity", () => {
  assert.equal(didMapApiReachQuietPeriod({ sawActivity: false, pendingRequests: 0, lastActivityAt: 0, now: 1000 }), false);
  assert.equal(didMapApiReachQuietPeriod({ sawActivity: true, pendingRequests: 1, lastActivityAt: 0, now: 2000 }), false);
  assert.equal(didMapApiReachQuietPeriod({ sawActivity: true, pendingRequests: 0, lastActivityAt: 1000, now: 1499 }), false);
  assert.equal(didMapApiReachQuietPeriod({ sawActivity: true, pendingRequests: 0, lastActivityAt: 1000, now: 1500 }), true);
});

test("served build assets must belong to its attested manifests", () => {
  const a = { path: "/_next/static/chunks/a.js", sha256: "hash-a" };
  const b = { path: "/_next/static/chunks/b.js", sha256: "hash-b" };
  const manifest = new Map([[a.path, a.sha256], [b.path, b.sha256]]);
  assert.equal(servedAssetsMatchBuildManifest([a, b], manifest), true);
  assert.equal(servedAssetsMatchBuildManifest([a], manifest), false);
  assert.equal(servedAssetsMatchBuildManifest([a, b, { ...b, sha256: "foreign-content" }], manifest), false);
});

test("summary excludes invalid samples and preserves zero versus unavailable", () => {
  const result = summarizeSamples([
    { validity: { valid: true }, cls: 0, longTaskTotalMs: 0 },
    { validity: { valid: true }, cls: null, longTaskTotalMs: null },
    { validity: { valid: false, exclusionReasons: ["route-content-missing", "display-mode-not-applied"] }, cls: 5, longTaskTotalMs: 80 },
  ], ["cls", "longTaskTotalMs"], (values, probability) => values[Math.round((values.length - 1) * probability)]);
  assert.equal(result.sampleCount, 2);
  assert.equal(result.excludedSampleCount, 1);
  assert.deepEqual(result.exclusionReasons, { "route-content-missing": 1, "display-mode-not-applied": 1 });
  assert.equal(result.metrics.cls.median, 0);
  assert.equal(result.metrics.cls.sampleCount, 1);
  assert.equal(result.metrics.cls.unavailableSampleCount, 1);
  assert.equal(result.metrics.cls.availability, "partially-unavailable");
  assert.equal(result.metrics.longTaskTotalMs.median, 0);
  assert.equal(result.metrics.longTaskTotalMs.sampleCount, 1);
});
