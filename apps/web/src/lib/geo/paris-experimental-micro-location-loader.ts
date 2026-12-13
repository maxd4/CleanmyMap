import "server-only";
import snapshot from "@/../data/geospatial/paris-micro-locations-experimental.json";
import { isParisExperimentalMicroLocationSnapshot, type ParisExperimentalMicroLocationSnapshot } from "./paris-experimental-micro-location-contract";

/** Experimental records are available to server-side research owners, never the active scorer. */
export function loadParisExperimentalMicroLocationSnapshot(): ParisExperimentalMicroLocationSnapshot | null {
  return isParisExperimentalMicroLocationSnapshot(snapshot) ? snapshot : null;
}
