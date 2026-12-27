import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  isParisExperimentalMicroLocationSnapshot,
  PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS,
  PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION,
  type ParisExperimentalMicroLocationSnapshot,
} from "./paris-experimental-micro-location-contract";

const now = Date.parse("2026-12-13T12:00:00.000Z");
const experimentalSnapshot: unknown = JSON.parse(readFileSync(new URL("../../../data/geospatial/paris-micro-locations-experimental.json", import.meta.url), "utf8"));
const sourceFamilies = ["velib", "markets", "events", "greenSpaces"] as const;
const snapshot = {
  schemaVersion: PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION,
  generatedAt: "2026-12-13T11:00:00.000Z",
  refreshedAt: "2026-12-13T11:00:00.000Z",
  rankingContribution: "inactive",
  territorialCoverage: { country: "FR", sourceScope: "catalogue-defined", spatialFilter: "broad_bbox_guard_only", exactCommuneAttribution: false, sourceGeometryPreserved: true },
  sources: sourceFamilies.map((family) => ({
    family,
    publisher: "Ville de Paris",
    dataset: family,
    url: "https://opendata.paris.fr/dataset/",
    license: "ODbL",
    datasetVersion: "catalogue-modified:2026-12-13T10:00:00Z",
    observedAt: null,
    refreshedAt: "2026-12-13T11:00:00.000Z",
    geographicLevel: "feature",
    status: "available",
    notes: [],
  })),
  records: [{ source: "velib", id: "1", label: null, category: null, geometry: { type: "Point", coordinates: [2.35, 48.85] }, temporal: null, attributes: {}, rankingContribution: "inactive" }],
} satisfies ParisExperimentalMicroLocationSnapshot;

describe("experimental micro-location snapshot freshness contract", () => {
  it("accepts the checked-in snapshot only under its honest, inactive coverage contract", () => {
    expect(isParisExperimentalMicroLocationSnapshot(experimentalSnapshot, Date.parse("2026-12-14T00:00:00.000Z"))).toBe(true);
    if (isParisExperimentalMicroLocationSnapshot(experimentalSnapshot, Date.parse("2026-12-14T00:00:00.000Z"))) {
      expect(experimentalSnapshot.rankingContribution).toBe("inactive");
      expect(experimentalSnapshot.records).toHaveLength(7_024);
      expect(experimentalSnapshot.records.every((record) => record.geometry !== null)).toBe(true);
      expect(new Set(experimentalSnapshot.records.map((record) => `${record.source}:${record.id}`)).size).toBe(7_024);
      expect(experimentalSnapshot.records.every((record) => record.rankingContribution === "inactive")).toBe(true);
    }
  });

  it("accepts a current Paris snapshot only while every signal remains inactive", () => {
    expect(isParisExperimentalMicroLocationSnapshot(snapshot, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...snapshot.records[0], rankingContribution: "active" }] }, now)).toBe(false);
  });

  it("rejects a missing, future-dated, or expired source snapshot", () => {
    expect(isParisExperimentalMicroLocationSnapshot(null, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, refreshedAt: new Date(now + 1).toISOString() }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, refreshedAt: new Date(now - PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS - 1).toISOString() }, now)).toBe(false);
  });

  it("rejects incomplete or duplicate source families and stale source metadata", () => {
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, sources: snapshot.sources.slice(1) }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, sources: [...snapshot.sources, snapshot.sources[0]] }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, sources: [{ ...snapshot.sources[0], refreshedAt: new Date(now - PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS - 1).toISOString() }, ...snapshot.sources.slice(1)] }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, sources: [{ ...snapshot.sources[0], refreshedAt: new Date(now + 1).toISOString() }, ...snapshot.sources.slice(1)] }, now)).toBe(false);
  });

  it.each(["https://", "http://example.com", "https://%"])("rejects an invalid HTTPS source URL: %s", (url) => {
    expect(isParisExperimentalMicroLocationSnapshot({
      ...snapshot,
      sources: snapshot.sources.map((source, index) => index === 0 ? { ...source, url } : source),
    }, now)).toBe(false);
  });

  it("requires unique composite identities, valid source availability, and bounded GeoJSON", () => {
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [...snapshot.records, snapshot.records[0]] }, now)).toBe(false);
    const sameIdAcrossFamilies = { source: "events", id: "1", label: "Événement", category: null, geometry: { type: "Point", coordinates: [2.35, 48.85] }, temporal: { state: "date_unknown", startsAt: null, endsAt: null, occurrences: null }, attributes: {}, rankingContribution: "inactive" };
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [snapshot.records[0], sameIdAcrossFamilies] }, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, sources: snapshot.sources.map((source) => source.family === "velib" ? { ...source, status: "unavailable" } : source) }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...snapshot.records[0], geometry: { type: "Point", coordinates: [181, 48.85] } }] }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...snapshot.records[0], geometry: { type: "Polygon", coordinates: [[[2.35, 48.85], [2.36, 48.85], [2.36, 48.86], [2.35, 48.86]]] } }] }, now)).toBe(false);
  });

  it("validates event dates and market calendars while preserving their unknown states", () => {
    const event = { source: "events", id: "event-1", label: "Événement", category: null, geometry: { type: "Point", coordinates: [2.35, 48.85] }, temporal: { state: "date_unknown", startsAt: null, endsAt: null, occurrences: null }, attributes: {}, rankingContribution: "inactive" };
    const market = { source: "markets", id: "market-1", label: "Marché", category: null, geometry: { type: "Polygon", coordinates: [[[2.35, 48.85], [2.36, 48.85], [2.36, 48.86], [2.35, 48.85]]] }, temporal: { state: "unknown", weekdays: { lundi: null, mardi: null, mercredi: null, jeudi: null, vendredi: null, samedi: null, dimanche: null }, hours: { weekdayStart: null, weekdayEnd: null, saturdayStart: null, saturdayEnd: null, sundayStart: null, sundayEnd: null }, exceptions: "unknown" }, attributes: {}, rankingContribution: "inactive" };
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [event, market] }, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...event, temporal: { ...event.temporal, startsAt: "not-a-date" } }] }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...event, temporal: {
      state: "current", startsAt: "2026-12-13T10:00:00.000Z", endsAt: "2026-12-13T10:00:00.000Z", occurrences: null,
    } }] }, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...event, temporal: {
      state: "current", startsAt: "2026-12-13T10:00:00.000Z", endsAt: "2026-12-13T11:00:00.000Z", occurrences: null,
    } }] }, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...event, temporal: {
      state: "date_unknown", startsAt: null, endsAt: "2026-12-13T11:00:00.000Z", occurrences: null,
    } }] }, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...event, temporal: {
      state: "recurrence_unknown", startsAt: "2026-12-13T10:00:00.000Z", endsAt: null, occurrences: null,
    } }] }, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...event, temporal: {
      state: "current", startsAt: "2026-12-13T11:00:00.000Z", endsAt: "2026-12-13T10:00:00.000Z", occurrences: null,
    } }] }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...market, temporal: { ...market.temporal, hours: { ...market.temporal.hours, weekdayStart: "25:00" } } }] }, now)).toBe(false);
  });

  it("rejects the retired snapshot version that asserted an unverified commune", () => {
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, schemaVersion: "paris-experimental-micro-locations-v1", territorialCoverage: { country: "FR", department: "75", commune: "75056", sourceGeometryPreserved: true } }, now)).toBe(false);
  });
});
