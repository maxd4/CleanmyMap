import { createHash } from "node:crypto";

const encode = (value) => encodeURIComponent(String(value));

export function createDerivedCaptureId(routePattern, viewId) {
  if (typeof routePattern !== "string" || !routePattern || typeof viewId !== "string" || !viewId) {
    throw new TypeError("Derived capture ids require a route pattern and view id.");
  }
  return `capture-derived-${createHash("sha256").update(`${routePattern}::${viewId}`).digest("hex").slice(0, 16)}`;
}

export function buildCaptureKey({ routePattern, viewId, sessionProfile, viewport, captureId }) {
  const parts = [routePattern, viewId, sessionProfile, viewport, captureId ?? createDerivedCaptureId(routePattern, viewId)];
  if (parts.some((part) => typeof part !== "string" || !part.length)) {
    throw new TypeError("Capture key parts must be non-empty strings.");
  }
  return parts.map(encode).join("|");
}

export function parseCaptureKey(key) {
  if (typeof key !== "string") return null;
  const parts = key.split("|");
  if (parts.length !== 5) return null;
  try {
    const [routePattern, viewId, sessionProfile, viewport, captureId] = parts.map(decodeURIComponent);
    if (![routePattern, viewId, sessionProfile, viewport, captureId].every(Boolean)) return null;
    const parsed = { routePattern, viewId, sessionProfile, viewport, captureId };
    return buildCaptureKey(parsed) === key ? parsed : null;
  } catch {
    return null;
  }
}
