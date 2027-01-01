// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionsMapCanvasView } from "./actions-map-canvas-view";

const reloadMock = vi.hoisted(() => vi.fn());
const toggleLayerMock = vi.hoisted(() => vi.fn());
const setBasemapModeMock = vi.hoisted(() => vi.fn());
const heatmapModuleLoadMock = vi.hoisted(() => vi.fn());
const leafletMapMock = vi.hoisted(() => ({
  setMaxBounds: vi.fn(),
  setMinZoom: vi.fn(),
  getBoundsZoom: vi.fn(() => 8),
  panInsideBounds: vi.fn(),
}));

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children, ...props }: { children: React.ReactNode; center: unknown }) => <div data-testid="map-container" data-center={JSON.stringify(props.center)}>{children}</div>,
  LayerGroup: ({ children }: { children: React.ReactNode }) => <div data-testid="layer-group">{children}</div>,
  TileLayer: () => <div data-testid="tile-layer" />,
  useMap: () => leafletMapMock,
}));
vi.mock("./map/controls/map-controls", () => ({
  MapControls: () => <div data-testid="map-controls" />,
}));
vi.mock("./map/controls/map-score-scope-control", () => ({
  MapScoreScopeControl: () => <div data-testid="score-scope-control" />,
}));
vi.mock("./map/selection/action-selection-panel", () => ({
  ActionSelectionPanel: () => <div data-testid="selection-panel" />,
}));
vi.mock("./map/layers/map-geometry-legend", () => ({
  MapGeometryLegend: ({ locale, worldViewEnabled, onWorldViewToggle }: { locale?: "fr" | "en"; worldViewEnabled: boolean; onWorldViewToggle: () => void }) => (
    <button data-testid="geometry-legend" aria-pressed={worldViewEnabled} onClick={onWorldViewToggle}>
      {locale === "en"
        ? worldViewEnabled ? "Return to territory" : "View world"
        : worldViewEnabled ? "Revenir au territoire" : "Voir le monde"}
    </button>
  ),
}));
vi.mock("./map/filters/actions-map-filter-controls", () => ({
  ActionsMapFilterControls: () => <div data-testid="filter-controls" />,
}));
vi.mock("./map/layers/map-layers", () => ({
  SignalementMarkers: () => <div data-testid="signalement-markers" />,
  ShapeLayers: ({ visible }: { visible?: boolean }) => visible ? <div data-testid="shape-layers" /> : null,
  InfrastructureMarkers: ({ visible, selectedActionId }: { visible?: boolean; selectedActionId?: string | null }) => visible ? <div data-testid="infrastructure-markers" data-selected-action={selectedActionId ?? ""} /> : null,
  TrashSpotterMarkers: () => <div data-testid="trash-spotter-markers" />,
  PlasticOriginsLayer: ({ visible }: { visible?: boolean }) => visible ? <div data-testid="plastic-origins-layer" /> : null,
}));
vi.mock("./map/layers/paris-heatmap-pilot-layer", () => {
  heatmapModuleLoadMock();
  return { ParisHeatmapPilotLayer: () => <div data-testid="predictive-heatmap-layer" /> };
});
vi.mock("./actions-map-canvas-styles", () => ({ ActionsMapCanvasStyles: () => null }));
vi.mock("./actions-map-canvas-viewport", () => ({ ActionsMapCanvasViewport: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const baseProps = {
  isHomepagePreview: false,
  isMinimalPreview: false,
  mapCenter: [48.85, 2.35] as [number, number],
  mapZoom: 12,
  fullViewport: false,
  mapShellClasses: "shell",
  mapCanvasClass: "canvas",
  activePanel: "display" as const,
  setActivePanel: vi.fn(),
  controls: {
    categoryCounts: {},
    scoreScope: "global" as const,
    onScoreScopeChange: vi.fn(),
    displayMode: "observed" as const,
    onDisplayModeChange: vi.fn(),
  scoreMethod: "maximum" as const,
  onScoreMethodChange: vi.fn(),
    visibleLayers: {
      points: true,
      shapes: true,
      infrastructure: false,
      trashSpotter: true,
      plasticOrigins: true,
      predictiveHeatmap: false,
    },
    toggleLayer: toggleLayerMock,
    layerButtonClasses: { active: "active", inactive: "inactive" },
    basemapMode: "light" as const,
    setBasemapMode: setBasemapModeMock,
    plasticOriginsData: { data: null, error: new Error("offline"), isLoading: false, reload: reloadMock },
    predictiveHeatmapMode: "mixed" as const,
    setPredictiveHeatmapMode: vi.fn(),
  },
  logicalRecenterViewport: {
    center: [48.85, 2.35] as [number, number],
    zoom: 12,
    bounds: { south: 48.8, west: 2.2, north: 48.9, east: 2.4 },
  },
  tone: "sky" as const,
  viewportRequest: null,
  viewportRequestKey: 0,
  basemapMode: "light" as const,
  mainItems: [],
  trashSpotterItems: [],
  visibleLayers: {
    points: true,
    shapes: true,
    infrastructure: false,
    trashSpotter: true,
    plasticOrigins: true,
    predictiveHeatmap: false,
  },
  selectedActionId: null,
  currentPlaceStateViews: [],
  selectedItem: null,
  frameSelectedActionId: null,
  displayMode: "observed" as const,
  scoreScope: "global" as const,
  scoreMethod: "maximum" as const,
  isEmerald: false,
  plasticOriginsData: { data: null, error: new Error("offline"), isLoading: false, reload: reloadMock },
  predictiveHeatmapMode: "mixed" as const,
  setPredictiveHeatmapMode: vi.fn(),
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(props: Record<string, unknown> = {}) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<ActionsMapCanvasView {...baseProps} {...props} />));
  return host;
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.clearAllMocks();
  leafletMapMock.getBoundsZoom.mockReturnValue(8);
});

describe("ActionsMapCanvasView behavior", () => {
  it("releases and restores the territory bounds from the legend toggle", () => {
    const mounted = mount({ activePanel: "legend", territoryReference: null });
    const button = mounted.querySelector<HTMLButtonElement>('[data-testid="geometry-legend"]');
    expect(button?.textContent).toBe("Voir le monde");
    expect(button?.getAttribute("aria-pressed")).toBe("false");
    expect(leafletMapMock.setMaxBounds).toHaveBeenLastCalledWith([[48.1, 1.4], [49.25, 3.6]]);

    act(() => button?.click());
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    expect(button?.textContent).toBe("Revenir au territoire");
    expect(leafletMapMock.setMaxBounds).toHaveBeenLastCalledWith([[-85, -180], [85, 180]]);

    act(() => button?.click());
    expect(button?.getAttribute("aria-pressed")).toBe("false");
    expect(leafletMapMock.setMaxBounds).toHaveBeenLastCalledWith([[48.1, 1.4], [49.25, 3.6]]);
  });

  it("uses the English world-view labels when the map locale is English", () => {
    const mounted = mount({ locale: "en", activePanel: "legend", territoryReference: null });
    const button = mounted.querySelector<HTMLButtonElement>('[data-testid="geometry-legend"]');

    expect(button?.textContent).toBe("View world");
    act(() => button?.click());
    expect(button?.textContent).toBe("Return to territory");
  });

  it("keeps Plastic Origins suspended in the display panel and does not activate the layer", () => {
    const mounted = mount();
    expect(mounted.textContent).toContain("Calque historique Plastic Origins désactivé.");
    expect(mounted.textContent).toContain("CC BY-NC 3.0 France");
    const plasticLayerButton = [...mounted.querySelectorAll("button")].find((button) => button.textContent?.includes("Plastic Origins"));
    expect(plasticLayerButton?.disabled).toBe(true);
    act(() => plasticLayerButton?.click());
    expect(toggleLayerMock).not.toHaveBeenCalledWith("plasticOrigins");
    expect(mounted.querySelector('[data-testid="plastic-origins-layer"]')).toBeNull();
  });

  it("defaults to action-day coloring and keeps projection optional", () => {
    const mounted = mount();
    const infrastructure = [...mounted.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Infrastructures");
    const methodGroup = mounted.querySelector('[aria-label="Méthode de coloration du score"]');
    const methods = [...(methodGroup?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const projection = [...mounted.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
      .find((input) => input.parentElement?.textContent?.includes("Score projeté aujourd’hui"));

    expect(methods.map((button) => button.textContent?.trim())).toEqual([
      "Maximum", "Moyenne", "Mégots", "Déchets",
    ]);
    expect(methods[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(projection?.checked).toBe(false);
    expect(projection?.disabled).toBe(false);
    expect(infrastructure?.getAttribute("aria-pressed")).toBe("false");
    expect(infrastructure?.className).toContain("min-h-11");
    expect(infrastructure?.className).toContain("focus-visible:ring-2");
    act(() => infrastructure?.click());
    expect(toggleLayerMock).toHaveBeenCalledWith("infrastructure");
  });

  it("keeps a selected projection preference while it is incompatible with the method", () => {
    const mounted = mount({
      controls: {
        ...baseProps.controls,
        scoreScope: "global",
        scoreMethod: "average",
        displayMode: "projected_today",
      },
    });
    const projection = [...mounted.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
      .find((input) => input.parentElement?.textContent?.includes("Score projeté aujourd’hui"));

    expect(projection?.checked).toBe(true);
    expect(projection?.disabled).toBe(true);
    expect(mounted.textContent).toContain("Jour de l’action");
  });

  it("removes interactive overlays and optional layers from minimal previews", () => {
    const mounted = mount({ isMinimalPreview: true, activePanel: "display" });
    expect(mounted.querySelector('[role="toolbar"]')).toBeNull();
    expect(mounted.querySelector('[data-testid="infrastructure-markers"]')).toBeNull();
    expect(mounted.querySelector('[data-testid="plastic-origins-layer"]')).toBeNull();
    expect(mounted.querySelector('[data-testid="map-container"]')).not.toBeNull();
  });

  it("masks action geometries while infrastructures are visible and restores them without losing selection", () => {
    const mounted = mount({ selectedActionId: "action-1" });
    expect(mounted.querySelector('[data-testid="shape-layers"]')).not.toBeNull();
    expect(mounted.querySelector('[data-testid="infrastructure-markers"]')).toBeNull();

    const infrastructureLayers = { ...baseProps.visibleLayers, infrastructure: true };
    act(() => root?.render(
      <ActionsMapCanvasView
        {...baseProps}
        selectedActionId="action-1"
        visibleLayers={infrastructureLayers}
        controls={{ ...baseProps.controls, visibleLayers: infrastructureLayers }}
      />,
    ));
    expect(mounted.querySelector('[data-testid="shape-layers"]')).toBeNull();
    expect(mounted.querySelector('[data-testid="infrastructure-markers"]')?.getAttribute("data-selected-action")).toBe("action-1");
    expect(mounted.querySelector('[data-testid="signalement-markers"]')).not.toBeNull();

    act(() => root?.render(<ActionsMapCanvasView {...baseProps} selectedActionId="action-1" />));
    expect(mounted.querySelector('[data-testid="shape-layers"]')).not.toBeNull();
    expect(mounted.querySelector('[data-testid="infrastructure-markers"]')).toBeNull();
  });

  it("loads the predictive layer only when it becomes visible", async () => {
    mount();
    expect(heatmapModuleLoadMock).not.toHaveBeenCalled();

    const visibleLayers = { ...baseProps.visibleLayers, predictiveHeatmap: true };
    const controls = { ...baseProps.controls, visibleLayers };
    await act(async () => {
      root?.render(<ActionsMapCanvasView {...baseProps} controls={controls} visibleLayers={visibleLayers} />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(heatmapModuleLoadMock).toHaveBeenCalledTimes(1);
    expect(host?.querySelector('[data-testid="predictive-heatmap-layer"]')).not.toBeNull();
  });
});
