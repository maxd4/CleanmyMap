export function classifyResourceTransfer({ transferSize, encodedBodySize, decodedBodySize }) {
  const finite = (value) => Number.isFinite(value) && value >= 0 ? value : null;
  const transfer = finite(transferSize);
  const encoded = finite(encodedBodySize);
  const decoded = finite(decodedBodySize);
  let observation = "network-transfer";
  if (transfer === null) observation = "unavailable";
  else if (transfer === 0) observation = encoded > 0 ? "zero-transfer-ambiguous-cache-or-tao" : "zero-transfer-ambiguous";
  else if (encoded !== null && transfer > encoded) observation = "network-transfer-or-revalidation";
  return { transferSizeBytes: transfer, encodedBodySizeBytes: encoded, decodedBodySizeBytes: decoded, transferObservation: observation };
}

export function validateSample(sample, { route, mode, requireAuth = false } = {}) {
  const reasons = [];
  if (sample.httpStatus !== 200 && !(sample.httpStatus === 304 && sample.cacheState === "same-context-reload")) {
    reasons.push("navigation-status-not-200-or-valid-cache-304");
  }
  if (sample.navigationError) reasons.push("navigation-failed");
  if (sample.finalPath !== route) reasons.push("final-url-does-not-match-route");
  if (sample.modeApplied !== mode) reasons.push("display-mode-not-applied");
  const reportsSurfacePresent = route !== "/reports" || (sample.reportsSurface?.headingVisible === true
    && sample.reportsSurface?.tabsVisible === true && sample.reportsSurface?.tabContentVisible === true);
  if (!sample.characteristicContentPresent || !reportsSurfacePresent) reasons.push("route-content-missing");
  if (requireAuth && sample.authenticated !== true) reasons.push("effective-authentication-missing");
  if (route === "/actions/map") {
    if (!(sample.mapItemCount > 0)) reasons.push("map-data-missing");
    if (sample.mapApiQuietPeriodReached !== true) reasons.push("map-api-did-not-stabilize");
    if (sample.interaction?.status !== "measured") reasons.push("map-interaction-unavailable");
  }
  return { valid: reasons.length === 0, exclusionReasons: reasons };
}

export function didMapApiReachQuietPeriod({ sawActivity, pendingRequests, lastActivityAt, now, quietMs = 500 }) {
  return sawActivity === true && pendingRequests === 0 && Number.isFinite(lastActivityAt)
    && Number.isFinite(now) && now - lastActivityAt >= quietMs;
}

export function servedAssetsMatchBuildManifest(observedAssets, expectedAssetDigests, minimumMatches = 2) {
  if (!Array.isArray(observedAssets) || !(expectedAssetDigests instanceof Map)) return false;
  const unique = new Map(observedAssets.map(({ path, sha256 }) => [path, sha256]));
  return unique.size >= minimumMatches && [...unique].every(([assetPath, sha256]) => expectedAssetDigests.get(assetPath) === sha256);
}

export function summarizeSamples(samples, metricNames, quantile) {
  const valid = samples.filter((sample) => sample?.validity?.valid === true);
  const excluded = samples.filter((sample) => sample?.validity?.valid !== true);
  const exclusionReasons = {};
  for (const sample of excluded) for (const reason of sample?.validity?.exclusionReasons ?? ["sample-invalid"]) {
    exclusionReasons[reason] = (exclusionReasons[reason] ?? 0) + 1;
  }
  return {
    sampleCount: valid.length,
    excludedSampleCount: excluded.length,
    exclusionReasons,
    metrics: Object.fromEntries(metricNames.map((metric) => {
      const values = valid.map((sample) => sample?.[metric]).filter(Number.isFinite);
      return [metric, values.length ? {
        median: quantile(values, 0.5), q1: quantile(values, 0.25), q3: quantile(values, 0.75),
        min: Math.min(...values), max: Math.max(...values), sampleCount: values.length,
        unavailableSampleCount: valid.length - values.length,
        availability: values.length === valid.length ? "available" : "partially-unavailable",
      } : { availability: "unavailable", sampleCount: 0, unavailableSampleCount: valid.length }];
    })),
  };
}
