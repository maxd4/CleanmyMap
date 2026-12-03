const encode = (value) => encodeURIComponent(String(value));

export function buildCaptureKey({ routePattern, viewId, sessionProfile, viewport }) {
  const parts = [routePattern, viewId, sessionProfile, viewport];
  if (parts.some((part) => typeof part !== "string" || !part.length)) {
    throw new TypeError("Capture key parts must be non-empty strings.");
  }
  return parts.map(encode).join("|");
}

export function parseCaptureKey(key) {
  if (typeof key !== "string") return null;
  const parts = key.split("|");
  if (parts.length !== 4) return null;
  try {
    const [routePattern, viewId, sessionProfile, viewport] = parts.map(decodeURIComponent);
    if (![routePattern, viewId, sessionProfile, viewport].every(Boolean)) return null;
    const parsed = { routePattern, viewId, sessionProfile, viewport };
    return buildCaptureKey(parsed) === key ? parsed : null;
  } catch {
    return null;
  }
}
