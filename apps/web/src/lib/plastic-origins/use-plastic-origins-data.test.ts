import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useSWRMock = vi.hoisted(() => vi.fn());
vi.mock("swr/immutable", () => ({ default: useSWRMock }));

import { PLASTIC_ORIGINS_LAYER_ENABLED } from "./contract";
import { usePlasticOriginsData } from "./use-plastic-origins-data";

function Probe({ enabled }: { enabled: boolean }) {
  const state = usePlasticOriginsData(enabled);
  return React.createElement("output", {
    "data-loading": String(state.isLoading),
    "data-error": String(Boolean(state.error)),
    "data-count": String(state.data?.observations.length ?? 0),
  });
}

describe("Plastic Origins static layer loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSWRMock.mockReturnValue({ data: undefined, error: undefined, isLoading: false, mutate: vi.fn() });
  });

  it("does not request the external export until the full-map layer is activated", () => {
    renderToStaticMarkup(React.createElement(Probe, { enabled: false }));

    expect(useSWRMock).toHaveBeenCalledWith(null, expect.any(Function), expect.any(Object));
  });

  it("keeps the static export disabled while source reuse rights remain unresolved", () => {
    renderToStaticMarkup(React.createElement(Probe, { enabled: true }));
    const [key] = useSWRMock.mock.calls[0] as [string | null];

    expect(key).toBeNull();
    expect(PLASTIC_ORIGINS_LAYER_ENABLED).toBe(false);
  });

  it("does not contact the static file even when an old caller requests the layer", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderToStaticMarkup(React.createElement(Probe, { enabled: true }));

    expect(useSWRMock.mock.calls[0]?.[0]).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
