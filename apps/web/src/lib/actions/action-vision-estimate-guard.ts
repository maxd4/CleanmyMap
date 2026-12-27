const META_PREFIX = "[cmm-meta]";

export function containsCigaretteButtsEstimate(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsCigaretteButtsEstimate);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, nested]) =>
    /cigarette|butts|m[eé]gots/i.test(key) || containsCigaretteButtsEstimate(nested),
  );
}

function parseVisionEstimate(line: string): unknown {
  if (!line.trim().startsWith(META_PREFIX)) return null;
  try {
    const metadata = JSON.parse(line.trim().slice(META_PREFIX.length)) as {
      visionEstimate?: unknown;
    };
    return metadata?.visionEstimate;
  } catch {
    return null;
  }
}

export function hasUnsupportedCigaretteButtsVisionEstimate(
  notes: string | null | undefined,
): boolean {
  return (notes ?? "").split(/\r?\n/).some((line) => {
    const estimate = parseVisionEstimate(line);
    return estimate != null && containsCigaretteButtsEstimate(estimate);
  });
}
