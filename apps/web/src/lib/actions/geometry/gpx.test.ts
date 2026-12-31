import { describe, expect, it } from "vitest";
import {
  GpxImportError,
  MAX_GPX_FILE_BYTES,
  MAX_GPX_POINTS,
  MAX_GPX_RAW_POINTS,
  inferGpxTopology,
  parseGpxFile,
  parseGpxFiles,
  parseGpxText,
} from "./gpx";
import {
  MAX_GPX_LENGTH_LOSS_RATIO,
  MAX_GPX_POINT_ERROR_METERS,
  simplifyGpxSegment,
} from "./gpx-simplification";

function gpx(points: string, extra = ""): string {
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="CleanMyMap"><trk><name>Test</name><trkseg>${points}</trkseg></trk>${extra}</gpx>`;
}

function point(latitude: number, longitude: number): string {
  return `<trkpt lat="${latitude}" lon="${longitude}"><ele>10</ele></trkpt>`;
}

function timedPoint(latitude: number, longitude: number, timestamp: string): string {
  return `<trkpt lat="${latitude}" lon="${longitude}"><time>${timestamp}</time></trkpt>`;
}

describe("GPX track parsing", () => {
  it("produces a canonical polyline and ignores isolated waypoints", () => {
    const result = parseGpxText(
      gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`, `<wpt lat="0" lon="0"/>`),
      { fileName: "trace.gpx" },
    );

    expect(result.drawing).toEqual({
      kind: "polyline",
      coordinates: [
        [48.85, 2.35],
        [48.851, 2.351],
      ],
    });
    expect(result.metadata).toMatchObject({
      source: "gpx_import",
      fileName: "trace.gpx",
      pointCount: 2,
    });
    expect(result.metadata.observedDistanceKm).toBeGreaterThan(0);
  });

  it("detects a loop without rewriting its final point", () => {
    const result = parseGpxText(
      gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}${point(48.8502, 2.3501)}`),
    );

    expect(inferGpxTopology(result.drawing.coordinates)).toBe("loop");
    expect(result.metadata.inferredTopology).toBe("loop");
    expect(result.drawing.coordinates.at(-1)).toEqual([48.8502, 2.3501]);
  });

  it("keeps a departure-to-arrival trace open", () => {
    const result = parseGpxText(
      gpx(`${point(48.85, 2.35)}${point(48.87, 2.37)}`),
    );

    expect(result.metadata.inferredTopology).toBe("point_to_point");
    expect(result.drawing.coordinates[0]).toEqual([48.85, 2.35]);
    expect(result.drawing.coordinates.at(-1)).toEqual([48.87, 2.37]);
  });

  it("imports a short route across the antimeridian without inflating its distance", () => {
    const result = parseGpxText(gpx(`${point(0, 179.999)}${point(0, -179.999)}`));

    expect(result.drawing.coordinates).toEqual([[0, 179.999], [0, -179.999]]);
    expect(result.metadata.observedDistanceKm).toBeLessThan(0.3);
    expect(result.metadata.observedDistanceKm).toBeGreaterThan(0.2);
  });

  it("rejects malformed XML, external declarations and underspecified tracks", () => {
    expect(() => parseGpxText("<gpx><trk><trkseg></gpx>")).toThrow(GpxImportError);
    expect(() => parseGpxText("<!DOCTYPE gpx SYSTEM 'evil'><gpx />")).toThrow(
      /déclarations XML externes/i,
    );
    expect(() => parseGpxText(gpx(point(48.85, 2.35)))).toThrow(/au moins 2 points/i);
  });

  it("rejects excessively deep XML before growing the parser stack", () => {
    const nested = `<gpx>${"<x>".repeat(65)}${"</x>".repeat(65)}</gpx>`;
    expect(() => parseGpxText(nested)).toThrow(/profondeur XML maximale/i);
  });

  it("rejects a long unterminated attribute without regex backtracking", () => {
    const malformed = `<gpx><trk><trkseg><trkpt lat="${"9".repeat(200_000)}>`;
    expect(() => parseGpxText(malformed)).toThrow(GpxImportError);
  });

  it("rejects invalid coordinates and preserves multiple segments without inventing a link", async () => {
    expect(() => parseGpxText(gpx(`${point(95, 2.35)}${point(48.851, 2.351)}`))).toThrow(
      /latitude ou une longitude invalide/i,
    );
    const result = parseGpxText(
      `<?xml version="1.0"?><gpx><trk><trkseg>${point(48.85, 2.35)}${point(48.851, 2.351)}</trkseg><trkseg>${point(48.86, 2.36)}${point(48.861, 2.361)}</trkseg></trk></gpx>`,
    );
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]).toEqual([[48.85, 2.35], [48.851, 2.351]]);
    expect(result.segments[1]).toEqual([[48.86, 2.36], [48.861, 2.361]]);
    expect(result.drawing.coordinates).toEqual(result.segments[0]);
    expect(result.metadata).toMatchObject({
      segmentCount: 2,
      traceCount: 1,
      pointCount: 4,
      segmentPointCounts: [2, 2],
    });
    expect(result.drawing.coordinates).not.toContain([48.86, 2.36]);

    const files = await parseGpxFiles([
      { name: "valide.gpx", type: "application/gpx+xml", size: 100, text: async () => gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`) },
      { name: "invalide.gpx", type: "application/gpx+xml", size: 100, text: async () => "<gpx>" },
    ] as unknown as File[]);
    expect(files[0]).toMatchObject({ ok: true, fileName: "valide.gpx" });
    expect(files[1]).toMatchObject({ ok: false, fileName: "invalide.gpx" });
  });

  it("rejects consecutive duplicates and recognizes only the explicit planner marker", () => {
    expect(() => parseGpxText(gpx(`${point(48.85, 2.35)}${point(48.85, 2.35)}`))).toThrow(/identiques/i);

    const planned = parseGpxText(
      `<?xml version="1.0"?><gpx creator="CleanMyMap"><metadata><cmm:provenance version="1" intent="planned" /></metadata><trk><trkseg>${point(48.85, 2.35)}${point(48.851, 2.351)}</trkseg></trk></gpx>`,
    );
    expect(planned.provenance).toBe("planned");
    expect(planned.metadata.provenance).toBe("planned");
    expect(parseGpxText(gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`)).provenance).toBe("unknown");
  });

  it("keeps separate GPX traces separate even when they share a departure", () => {
    const result = parseGpxText(
      `<?xml version="1.0"?><gpx><trk><trkseg>${point(48.85, 2.35)}${point(48.851, 2.351)}</trkseg></trk><trk><trkseg>${point(48.85, 2.35)}${point(48.86, 2.36)}</trkseg></trk></gpx>`,
    );
    expect(result.tracks).toHaveLength(2);
    expect(result.segments).toHaveLength(2);
    expect(result.metadata.traceCount).toBe(2);
    expect(result.metadata.segmentDistancesKm).toHaveLength(2);
  });

  it("simplifies a dense trace before the persisted point limit without changing its endpoints", () => {
    const rawCoordinates: [number, number][] = Array.from({ length: 1_200 }, (_, index) => [
      Number((48.85 + index * 0.000009).toFixed(6)),
      Number((2.35 + index * 0.000009).toFixed(6)),
    ] as [number, number]);
    const parsed = parseGpxText(gpx(rawCoordinates.map(([latitude, longitude]) => point(latitude, longitude)).join("")), { fileName: "dense.gpx" });

    expect(parsed.metadata.pointCount).toBeLessThan(MAX_GPX_POINTS);
    expect(parsed.drawing.coordinates[0]).toEqual([48.85, 2.35]);
    expect(parsed.drawing.coordinates.at(-1)).toEqual([
      Number((48.85 + 1_199 * 0.000009).toFixed(6)),
      Number((2.35 + 1_199 * 0.000009).toFixed(6)),
    ]);
    expect(parsed.metadata.observedDistanceKm).toBeGreaterThan(0);
    expect(parsed.metadata.files?.[0]?.segments[0]?.sourceFingerprint).toBeTruthy();
    expect(new TextEncoder().encode(JSON.stringify(parsed.drawing.coordinates)).byteLength)
      .toBeLessThan(new TextEncoder().encode(JSON.stringify(rawCoordinates)).byteLength);
  });

  it("retains parsed thirty-second anchors in GPX timestamps", () => {
    const parsed = parseGpxText(gpx(Array.from({ length: 91 }, (_, index) => {
      const timestamp = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
      return timedPoint(48.85 + index * 0.000001, 2.35, timestamp);
    }).join("")));

    expect(parsed.drawing.coordinates).toContainEqual([48.85003, 2.35]);
    expect(parsed.drawing.coordinates).toContainEqual([48.85006, 2.35]);
  });

  it("uses valid time anchors and falls back to geometry when timestamps are absent or invalid", () => {
    const points = Array.from({ length: 91 }, (_, index) => ({
      coordinate: [48.85 + index * 0.000001, 2.35] as [number, number],
      timestampMs: Date.parse(new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()),
    }));
    const timed = simplifyGpxSegment(points);
    const withoutTimes = simplifyGpxSegment(points.map(({ coordinate }) => ({ coordinate })));
    const withInvalidTime = simplifyGpxSegment(points.map((point, index) => ({
      coordinate: point.coordinate,
      timestampMs: index === 20 ? Number.NaN : point.timestampMs,
    })));

    expect(timed.strategy).toBe("time_and_geometry");
    expect(timed.sourceIndices).toContain(30);
    expect(timed.sourceIndices).toContain(60);
    expect(timed.maxDeviationMeters).toBeLessThanOrEqual(MAX_GPX_POINT_ERROR_METERS);
    expect(timed.lengthLossRatio).toBeLessThanOrEqual(MAX_GPX_LENGTH_LOSS_RATIO);
    expect(withoutTimes.strategy).toBe("geometry_only");
    expect(withInvalidTime.strategy).toBe("geometry_only");
  });

  it("keeps measured deviation and segment length loss inside the local fidelity bounds", () => {
    const points = Array.from({ length: 319 }, (_, index) => {
      const progress = index / 318;
      return {
        coordinate: [
          48.85 + progress * 0.0015 + Math.sin(progress * Math.PI * 3) * 0.00002,
          2.35 + progress * 0.0018 + Math.sin(progress * Math.PI * 2) * 0.00003,
        ] as [number, number],
      };
    });
    const result = simplifyGpxSegment(points);

    expect(result.coordinates.length).toBeLessThan(points.length);
    expect(result.coordinates[0]).toEqual(points[0]?.coordinate);
    expect(result.coordinates.at(-1)).toEqual(points.at(-1)?.coordinate);
    expect(result.maxDeviationMeters).toBeLessThanOrEqual(MAX_GPX_POINT_ERROR_METERS);
    expect(result.lengthLossRatio).toBeLessThanOrEqual(MAX_GPX_LENGTH_LOSS_RATIO);
  });

  it("preserves a significant loop and does not connect simplified segments", () => {
    const loop = Array.from({ length: 401 }, (_, index) => {
      const angle = 2 * Math.PI * index / 400;
      return point(48.85 + Math.sin(angle) * 0.0008, 2.35 + Math.cos(angle) * 0.0008);
    }).join("");
    const separated = [
      Array.from({ length: 250 }, (_, index) => point(48.85 + index * 0.000009, 2.35)).join(""),
      Array.from({ length: 250 }, (_, index) => point(48.86 + index * 0.000009, 2.36)).join(""),
    ];
    const loopResult = parseGpxText(gpx(loop));
    const separatedResult = parseGpxText(
      `<?xml version="1.0"?><gpx><trk><trkseg>${separated[0]}</trkseg><trkseg>${separated[1]}</trkseg></trk></gpx>`,
    );

    expect(loopResult.metadata.inferredTopology).toBe("loop");
    expect(loopResult.drawing.coordinates[0]).toEqual(loopResult.drawing.coordinates.at(-1));
    expect(separatedResult.segments).toHaveLength(2);
    expect(separatedResult.segments[0]?.at(-1)).not.toEqual(separatedResult.segments[1]?.[0]);
  });

  it("assigns distinct candidate identities and fingerprints to homonymous files", async () => {
    const files = await parseGpxFiles([
      { name: "terrain.gpx", type: "application/gpx+xml", size: 100, text: async () => gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`) },
      { name: "terrain.gpx", type: "application/gpx+xml", size: 100, text: async () => gpx(`${point(48.86, 2.36)}${point(48.861, 2.361)}`) },
    ] as unknown as File[]);

    expect(files.every((file) => file.ok)).toBe(true);
    if (files[0]?.ok && files[1]?.ok) {
      const first = files[0].parsed.metadata.files?.[0];
      const second = files[1].parsed.metadata.files?.[0];
      expect(first?.fileId).toBeTruthy();
      expect(second?.fileId).toBeTruthy();
      expect(first?.fileId).not.toBe(second?.fileId);
      expect(first?.segments[0]?.sourceFingerprint).not.toBe(second?.segments[0]?.sourceFingerprint);
    }
  });

  it("keeps successive imports distinct while preserving the technical retry fingerprint", async () => {
    const xml = gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`);
    const makeFile = () => ({
      name: "terrain.gpx",
      type: "application/gpx+xml",
      size: 100,
      text: async () => xml,
    }) as unknown as File;

    const firstImport = await parseGpxFiles([makeFile()]);
    const secondImport = await parseGpxFiles([makeFile()]);

    expect(firstImport[0]?.ok).toBe(true);
    expect(secondImport[0]?.ok).toBe(true);
    if (firstImport[0]?.ok && secondImport[0]?.ok) {
      const firstFile = firstImport[0].parsed.metadata.files?.[0];
      const secondFile = secondImport[0].parsed.metadata.files?.[0];
      expect(firstFile?.fileId).toBeTruthy();
      expect(secondFile?.fileId).toBeTruthy();
      expect(firstFile?.fileId).not.toBe(secondFile?.fileId);
      expect(firstFile?.segments[0]?.sourceFingerprint).toBe(secondFile?.segments[0]?.sourceFingerprint);
    }
  });

  it("keeps the persisted point ceiling and independently bounds raw bytes and points", async () => {
    const difficultGeometry = Array.from({ length: 401 }, (_, index) =>
      point(48.85 + (index % 2 === 0 ? 0.000018 : -0.000018), 2.35 + index * 0.000001),
    ).join("");
    expect(() => parseGpxText(gpx(difficultGeometry))).toThrow(/sous 400 points/i);
    expect(MAX_GPX_POINTS).toBe(400);
    expect(MAX_GPX_RAW_POINTS).toBe(50_000);

    const overRawLimit = Array.from({ length: MAX_GPX_RAW_POINTS + 1 }, (_, index) =>
      point(40 + index / 1_000_000, 2),
    ).join("");
    expect(() => parseGpxText(gpx(overRawLimit))).toThrow(/limite brute/i);
    expect(() => parseGpxText(gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`).padEnd(MAX_GPX_FILE_BYTES + 1, " ")))
      .toThrow(/5 Mo/i);

    const oversizedFile = {
      name: "trop-grand.gpx",
      type: "application/gpx+xml",
      size: MAX_GPX_FILE_BYTES + 1,
      text: async () => gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`),
    } as unknown as File;
    await expect(parseGpxFile(oversizedFile)).rejects.toThrow(/5 Mo/i);

    const htmlFile = {
      name: "masque.gpx",
      type: "text/html",
      size: 100,
      text: async () => gpx(`${point(48.85, 2.35)}${point(48.851, 2.351)}`),
    } as unknown as File;
    await expect(parseGpxFile(htmlFile)).rejects.toThrow(/type MIME/i);
  });

  it("keeps dense-source retry fingerprints stable while storing only simplified coordinates", async () => {
    const xml = gpx(Array.from({ length: 1_200 }, (_, index) =>
      point(48.85 + index * 0.000009, 2.35 + index * 0.000009),
    ).join(""));
    const makeFile = () => ({
      name: "dense.gpx",
      type: "application/gpx+xml",
      size: new TextEncoder().encode(xml).byteLength,
      text: async () => xml,
    }) as unknown as File;
    const first = await parseGpxFiles([makeFile()]);
    const second = await parseGpxFiles([makeFile()]);

    expect(first[0]?.ok).toBe(true);
    expect(second[0]?.ok).toBe(true);
    if (first[0]?.ok && second[0]?.ok) {
      const firstSegment = first[0].parsed.metadata.files?.[0]?.segments[0];
      const secondSegment = second[0].parsed.metadata.files?.[0]?.segments[0];
      expect(firstSegment?.pointCount).toBeLessThan(1_200);
      expect(firstSegment?.sourceFingerprint).toBe(secondSegment?.sourceFingerprint);
    }
  });
});
