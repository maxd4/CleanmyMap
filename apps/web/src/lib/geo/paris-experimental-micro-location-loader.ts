import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isParisExperimentalMicroLocationSnapshot, type ParisExperimentalMicroLocationSnapshot } from "./paris-experimental-micro-location-contract";

/** Experimental records are available to server-side research owners, never the active scorer. */
export function loadParisExperimentalMicroLocationSnapshot(): ParisExperimentalMicroLocationSnapshot | null {
  const snapshotPath = join(process.cwd(), "data", "geospatial", "paris-micro-locations-experimental.json");
  const parsed: unknown = JSON.parse(readFileSync(snapshotPath, "utf8"));
  return isParisExperimentalMicroLocationSnapshot(parsed) ? parsed : null;
}
