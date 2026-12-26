import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/geo/cleanwalk-public-snapshots.mjs", () => ({
  logisticsSnapshot: null,
  parisDataSnapshot: null,
}));

vi.mock("react-leaflet", () => ({
  CircleMarker: () => null,
  MapContainer: () => null,
  TileLayer: () => null,
  Tooltip: () => null,
}));

vi.mock("react-leaflet-cluster", () => ({ default: () => null }));

import { CleanwalkLogisticsMap } from "./cleanwalk-logistics-map";

describe("CleanwalkLogisticsMap", () => {
  it("shows a plain unavailable message when its local data is unusable", () => {
    const markup = renderToStaticMarkup(<CleanwalkLogisticsMap />);

    expect(markup).toContain("Carte logistique temporairement indisponible.");
    expect(markup).not.toMatch(/snapshot|contrat/i);
  });
});
