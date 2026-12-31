import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import { DEFAULT_VISIBLE_CATEGORIES } from "@/components/actions/map-marker-categories";
import { normalizeMapFeedViewport, useMapFeedData } from "./use-map-feed-data";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

const useSWRMock = vi.hoisted(() => vi.fn());
vi.mock("swr", () => ({ default: useSWRMock }));

const firstViewport: MapViewportState = {
  center: [48.85661, 2.35221],
  zoom: 12.02,
  bounds: { south: 48.8, west: 2.2, north: 48.9, east: 2.4 },
};
const secondViewport: MapViewportState = {
  center: [45.764, 4.8357],
  zoom: 13,
  bounds: { south: 45.7, west: 4.7, north: 45.9, east: 5 },
};

type ProbeProps = {
  viewport: MapViewportState | null;
  statusFilter?: "approved" | "all";
};

function Probe({ viewport, statusFilter = "approved" }: ProbeProps) {
  useMapFeedData({
    types: "all",
    days: 365,
    dateScope: "current_year",
    statusFilter,
    impactFilter: "all",
    qualityMin: 0,
    contextFilter: "all",
    visibleCategories: DEFAULT_VISIBLE_CATEGORIES,
    viewport,
  });
  return null;
}

function currentKey(): unknown {
  const calls = useSWRMock.mock.calls as unknown[][];
  const lastCall = calls.at(-1);
  return lastCall?.[0] ?? null;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

afterEach(() => {
  vi.useRealTimers();
  useSWRMock.mockReset();
});

describe("useMapFeedData request scheduling", () => {
  it("normalizes equivalent viewport precision while preserving wrapped bounds", () => {
    expect(normalizeMapFeedViewport(firstViewport)).toEqual({
      center: [48.9, 2.4],
      zoom: 12,
      bounds: { south: 48.8, west: 2.2, north: 48.9, east: 2.4 },
    });
    expect(normalizeMapFeedViewport({
      ...firstViewport,
      bounds: { south: 0, west: 179.999991, north: 1, east: -179.999991 },
    })?.bounds).toEqual({ south: 0, west: 179.99999, north: 1, east: -179.99999 });
  });

  it("groups quick viewport and filter changes into the final request key", async () => {
    vi.useFakeTimers();
    useSWRMock.mockImplementation(() => ({
      data: undefined,
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    }));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<Probe viewport={firstViewport} />); });
    const initialKey = currentKey();
    expect(initialKey).not.toBeNull();

    act(() => { renderer.update(<Probe viewport={secondViewport} />); });
    expect(currentKey()).toBeNull();
    await advance(100);
    act(() => { renderer.update(<Probe viewport={firstViewport} statusFilter="all" />); });
    expect(currentKey()).toBeNull();
    await advance(179);
    expect(currentKey()).toBeNull();
    await advance(1);

    expect(currentKey()).not.toBeNull();
    expect(currentKey()).not.toEqual(initialKey);
    expect(useSWRMock.mock.calls.filter(([key]) => key !== null).length).toBe(2);

    act(() => { renderer.update(<Probe viewport={firstViewport} />); });
    expect(currentKey()).toBeNull();
    await advance(180);
    expect(currentKey()).toEqual(initialKey);
    renderer.unmount();
  });
});
