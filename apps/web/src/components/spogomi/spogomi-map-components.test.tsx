/** @vitest-environment jsdom */

import * as React from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mapState = vi.hoisted(() => ({
  handlers: {} as Record<string, (event: { latlng: { lat: number; lng: number } }) => void>,
  setView: vi.fn(),
  fitBounds: vi.fn(),
}));
vi.mock("leaflet", () => ({ default: { divIcon: vi.fn(() => ({ kind: "icon" })) } }));
vi.mock("react-leaflet", () => ({
  MapContainer: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("div", { ...props, "data-map-container": true }, children),
  Marker: (props: Record<string, unknown>) => React.createElement("span", { "data-map-marker": true, position: props.position, draggable: props.draggable, eventHandlers: props.eventHandlers }),
  Polyline: (props: Record<string, unknown>) => React.createElement("span", { "data-map-polyline": true, mapProps: JSON.stringify(props) }),
  TileLayer: (props: Record<string, unknown>) => React.createElement("span", { "data-map-tile": true, mapProps: JSON.stringify(props) }),
  useMap: () => ({ setView: mapState.setView, fitBounds: mapState.fitBounds, getZoom: () => 11 }),
  useMapEvents: (handlers: typeof mapState.handlers) => { mapState.handlers = handlers; return null; },
}));
vi.mock("next/dynamic", () => ({ default: (loader: () => Promise<unknown>) => ({ coordinates }: { coordinates: [number, number][] }) => { void loader(); return React.createElement("div", { "data-dynamic-route": JSON.stringify(coordinates) }); } }));

import { SpogomiLocationMap } from "./spogomi-location-map";
import { SpogomiOfficialRouteMap } from "./spogomi-official-route-map";
import { SpogomiPublicRouteMap } from "./spogomi-public-route-map";

beforeEach(() => {
  mapState.handlers = {};
  mapState.setView.mockReset();
  mapState.fitBounds.mockReset();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });
});

describe("SPOGOMI maps", () => {
  it("passes a blank location map through and converts map clicks into coordinates", () => {
    const onSelect = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiLocationMap coordinates={null} onSelect={onSelect} />); });
    const container = renderer.root.findByProps({ "data-map-container": true });
    expect(container.props.zoom).toBe(5);
    expect(renderer.root.findAllByProps({ "data-map-marker": true })).toHaveLength(0);
    act(() => { mapState.handlers.click({ latlng: { lat: 48.85, lng: 2.35 } }); });
    expect(onSelect).toHaveBeenCalledWith({ latitude: 48.85, longitude: 2.35 });
    act(() => { renderer.update(<SpogomiLocationMap coordinates={{ latitude: 48.86, longitude: 2.36 }} onSelect={onSelect} />); });
    expect(mapState.setView).toHaveBeenCalledWith([48.86, 2.36], 15, { animate: false });
    const marker = renderer.root.findByProps({ "data-map-marker": true });
    const markerProps = marker.props as { position: number[]; draggable: boolean };
    expect(markerProps).toMatchObject({ position: [48.86, 2.36], draggable: true });
    const markerEvent = (marker.props.eventHandlers as { dragend: (event: { target: { getLatLng: () => { lat: number; lng: number } } }) => void }).dragend;
    act(() => { markerEvent({ target: { getLatLng: () => ({ lat: 48.87, lng: 2.37 }) } }); });
    expect(onSelect).toHaveBeenLastCalledWith({ latitude: 48.87, longitude: 2.37 });
    act(() => { renderer.unmount(); });
  });

  it("renders an optional official route and fits bounds only when points exist", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiOfficialRouteMap coordinates={[]} />); });
    expect(renderer.root.findByProps({ "data-map-container": true }).props.center).toEqual([48.8566, 2.3522]);
    expect(mapState.fitBounds).not.toHaveBeenCalled();
    act(() => { renderer.update(<SpogomiOfficialRouteMap coordinates={[[48.8, 2.2], [48.9, 2.4]]} />); });
    expect(mapState.fitBounds).toHaveBeenCalledWith([[48.8, 2.2], [48.9, 2.4]], { padding: [24, 24], maxZoom: 16, animate: false });
    expect(JSON.stringify(renderer.toJSON())).toContain("data-map-polyline");
    act(() => { renderer.unmount(); });
  });

  it("forwards public route coordinates to its client-only map wrapper", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicRouteMap coordinates={[[48.8, 2.3]]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(renderer.root.findByProps({ "data-dynamic-route": "[[48.8,2.3]]" }).props["data-dynamic-route"]).toBe("[[48.8,2.3]]");
    act(() => { renderer.unmount(); });
  });
});
