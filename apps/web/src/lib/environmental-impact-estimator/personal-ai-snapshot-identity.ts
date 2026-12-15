import type { PersonalAiFootprintEstimate } from "./personal-ai-estimator";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

/** Ignore calculation time only. Every scientific result and qualification participates. */
export async function personalAiSnapshotIdentity(snapshot: PersonalAiFootprintEstimate): Promise<string> {
  const scientific = Object.fromEntries(Object.entries(snapshot).filter(([key]) => key !== "generatedAt"));
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(scientific)));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
