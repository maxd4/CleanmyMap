import { describe, expect, it, vi } from "vitest";
import { fetchActions, fetchPublicCompletedActionRouteGeometries } from "../store";

vi.mock("server-only", () => ({}));

describe("public recommendation query scope", () => {
  it("applies normalized territorial and future pre-action filters before paginating", async () => {
    const imatchCalls: unknown[][] = [];
    const statusInCalls: unknown[][] = [];
    const eqCalls: unknown[][] = [];
    const gteCalls: unknown[][] = [];
    const orCalls: unknown[][] = [];
    const rangeCalls: unknown[][] = [];
    const query = {
      select: () => query,
      order: () => query,
      range: (...args: unknown[]) => {
        rangeCalls.push(args);
        return query;
      },
      limit: () => query,
      eq: (...args: unknown[]) => {
        eqCalls.push(args);
        return query;
      },
      in: (...args: unknown[]) => {
        statusInCalls.push(args);
        return query;
      },
      imatch: (...args: unknown[]) => {
        imatchCalls.push(args);
        return query;
      },
      or: (...args: unknown[]) => {
        orCalls.push(args);
        return query;
      },
      gte: (...args: unknown[]) => {
        gteCalls.push(args);
        return query;
      },
      not: () => query,
      then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
    };

    await fetchActions({ from: () => query } as never, {
      limit: null,
      status: "approved",
      includeFuturePublicActions: true,
      futurePublicPreActionsOnly: true,
      futureOnly: true,
      locationLabelPattern: "^[[:space:]]*(?:11e|12e)[[:space:]]*$",
    });

    expect(imatchCalls).toEqual([["location_label", "^[[:space:]]*(?:11e|12e)[[:space:]]*$"]]);
    expect(statusInCalls).toContainEqual(["status", ["approved", "pending"]]);
    expect(eqCalls).toContainEqual(["action_phase", "pre_action"]);
    const expectedStart = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/);
    expect(gteCalls).toEqual([["event_start_at", expectedStart]]);
    expect(orCalls).not.toContainEqual([expect.stringContaining("action_phase.neq.pre_action")]);
    expect(rangeCalls).toEqual([[0, 999]]);
  });

  it("loads only the narrow geometry projection for public completed action routes", async () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const query = {
      select: (value: string) => { calls.push(["select", value]); return query; },
      order: (...args: unknown[]) => { calls.push(["order", ...args]); return query; },
      range: () => query,
      limit: (...args: unknown[]) => { calls.push(["limit", ...args]); return query; },
      eq: (...args: unknown[]) => { calls.push(["eq", ...args]); return query; },
      in: (...args: unknown[]) => { calls.push(["in", ...args]); return query; },
      imatch: () => query,
      or: (...args: unknown[]) => { calls.push(["or", ...args]); return query; },
      gte: (...args: unknown[]) => { calls.push(["gte", ...args]); return query; },
      lt: (...args: unknown[]) => { calls.push(["lt", ...args]); return query; },
      not: (...args: unknown[]) => { calls.push(["not", ...args]); return query; },
      then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
    };

    const result = await fetchPublicCompletedActionRouteGeometries(
      { from: () => query } as never,
      { floorDate: "2026-11-27", ceilingDate: "2026-12-28", limit: 250 },
    );

    expect(result).toEqual({ rows: [], isTruncated: false });
    expect(calls).toContainEqual(["eq", "status", "approved"]);
    expect(calls).toContainEqual(["eq", "action_phase", "post_action_complete"]);
    expect(calls).toContainEqual(["eq", "access_mode", "public"]);
    expect(calls).toContainEqual(["eq", "moderation_visibility", "visible"]);
    expect(calls).toContainEqual(["in", "geometry_source", ["gpx_import", "gps_tracking"]]);
    const projection = calls.find(([name]) => name === "select")?.[1];
    expect(projection).toBe("id, action_date, derived_geometry_kind, derived_geometry_geojson, geometry_source");
    expect(projection).not.toContain("preparation_data");
    expect(projection).not.toContain("notes");
    expect(calls).toContainEqual(["limit", 251]);
  });
});
