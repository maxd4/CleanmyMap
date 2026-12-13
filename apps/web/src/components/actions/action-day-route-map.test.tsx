import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { ActionDayBriefing } from "@/lib/actions/day-briefing-http";

vi.mock("react-leaflet", () => {
  const Surface = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const CircleMarker = ({ children, center }: { children?: ReactNode; center: [number, number] }) => <div data-center={center.join(",")}>{children}</div>;
  return {
    CircleMarker,
    MapContainer: Surface,
    Polyline: Surface,
    TileLayer: Surface,
    Tooltip: Surface,
    useMap: () => ({ fitBounds: vi.fn() }),
  };
});

import { ActionDayRouteMap } from "./action-day-route-map";

describe("ActionDayRouteMap", () => {
  it("renders one intermediate rendezvous marker and printable group detail for each active group", () => {
    const groups: ActionDayBriefing["action"]["route"]["groups"] = [
      {
        routeId: "active-route-1",
        groupIndex: 1,
        coordinates: [[48.85, 2.35], [48.86, 2.36]],
        meetingPoint: { coordinates: [48.855, 2.355], cumulativeDistanceKm: 0.67, progress: 0.5, estimatedDurationMinutes: 18, provenance: "final_geometry_midpoint" },
      },
      {
        routeId: "active-route-2",
        groupIndex: 2,
        coordinates: [[48.85, 2.37], [48.86, 2.38]],
        meetingPoint: null,
      },
    ];

    const markup = renderToStaticMarkup(<ActionDayRouteMap groups={groups} />);

    expect(markup).toContain("data-center=\"48.855,2.355\"");
    expect(markup).toContain("Rendez-vous · groupe 1");
    expect(markup).toContain("Rendez-vous intermédiaire 48.85500, 2.35500");
    expect(markup).toContain("Groupe 2");
    expect(markup).not.toContain("Rendez-vous · groupe 2");
  });
});
