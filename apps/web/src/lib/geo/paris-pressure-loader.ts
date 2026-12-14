import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ParisPressureSnapshot } from "./paris-pressure-contract";
import { PARIS_PRESSURE_SNAPSHOT_SCHEMA_VERSION } from "./paris-pressure-contract";

function isSnapshot(value: unknown): value is ParisPressureSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ParisPressureSnapshot>;
  return (
    candidate.schemaVersion === PARIS_PRESSURE_SNAPSHOT_SCHEMA_VERSION &&
    Array.isArray(candidate.zones) &&
    candidate.coverage?.department === "75" &&
    candidate.coverage?.commune === "75056" &&
    Array.isArray(candidate.sources)
  );
}
let cachedSnapshot: ParisPressureSnapshot | null | undefined;

export function loadParisPressureSnapshot(): ParisPressureSnapshot | null {
  if (cachedSnapshot !== undefined) return cachedSnapshot;
  try {
    const snapshot: unknown = JSON.parse(readFileSync(join(process.cwd(), "data/geospatial/paris-pressure-snapshot.json"), "utf8"));
    cachedSnapshot = isSnapshot(snapshot) ? snapshot : null;
  } catch {
    cachedSnapshot = null;
  }
  return cachedSnapshot;
}
