// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionMapItem } from "@/lib/actions/types";
import { buildDefaultActionsMapFilters, matchesZoneQuery } from "@/components/actions/map/filters/actions-map-filters.utils";
import { useActionsMapFilters } from "@/components/actions/map/filters/use-actions-map-filters";
import type { ActionsMapCanvasComponent, ActionsMapLayoutCommonProps } from "../map-feed.types";
import { ImmersiveLayoutIntro, ImmersiveLayoutMapFrame } from "./immersive-layout-sections";

const emptyProps: ActionsMapLayoutCommonProps = {
  items: [],
  allItems: [],
  hasPartialSource: false,
  isTruncated: false,
  partialSourcesLabel: "inconnues",
  freshnessLabel: null,
  isValidating: false,
  isLoading: false,
  mapCanvasError: null,
  MapCanvas: null,
  selectedActionId: null,
  onSelectAction: vi.fn(),
  onResetFilters: vi.fn(),
  onReload: vi.fn(),
  filters: buildDefaultActionsMapFilters(30),
  onZoneQueryChange: vi.fn(),
  onDateScopeChange: vi.fn(),
  onCategoryToggle: vi.fn(),
  onContextFilterChange: vi.fn(),
};

function StatefulCanvas({ items, filters, onZoneQueryChange }: React.ComponentProps<ActionsMapCanvasComponent>) {
  const [panelOpen, setPanelOpen] = React.useState(false);
  const [zoom, setZoom] = React.useState(11);
  return <div>
    <button type="button" aria-expanded={panelOpen} onClick={() => setPanelOpen((value) => !value)}>Filtrer</button>
    {panelOpen ? <input aria-label="Filtre zone" value={filters?.zoneQuery ?? ""} onChange={(event) => onZoneQueryChange?.(event.target.value)} /> : null}
    <button type="button" onClick={() => setZoom((value) => value + 1)}>Zoom</button>
    <output aria-label="Zoom carte">{zoom}</output>
    <ul>{items.map((item) => <li key={item.id}>{item.id}</li>)}</ul>
  </div>;
}

const MapCanvas: ActionsMapCanvasComponent = StatefulCanvas;

function renderFrame(root: Root, props: ActionsMapLayoutCommonProps) {
  act(() => root.render(<ImmersiveLayoutMapFrame
    layoutProps={{ ...props, MapCanvas }}
    emptyMode="empty"
    fullViewport
    isEmerald={false}
  />));
}

function FilterResetHarness() {
  const { filters, setZoneQuery, resetFilters } = useActionsMapFilters(30);
  const allItems = [{ id: "restored-action", location_label: "Paris" } as ActionMapItem];
  const items = allItems.filter((item) => matchesZoneQuery(item, filters.zoneQuery));
  const props: ActionsMapLayoutCommonProps = {
    ...emptyProps,
    items,
    allItems,
    MapCanvas,
    filters,
    onZoneQueryChange: setZoneQuery,
    onResetFilters: resetFilters,
  };
  return <ImmersiveLayoutMapFrame layoutProps={props} emptyMode="empty" fullViewport isEmerald={false} />;
}

describe("ImmersiveLayoutMapFrame lifecycle", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    container?.remove();
    container = null;
  });

  it("keeps filters and viewport mounted through data → loading → empty → refreshed data", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const first = { id: "first-action" } as ActionMapItem;
    const refreshed = { id: "refreshed-action" } as ActionMapItem;
    let props = { ...emptyProps, items: [first], allItems: [first], MapCanvas };
    renderFrame(root, props);

    act(() => container?.querySelector<HTMLButtonElement>("button")?.click());
    act(() => container?.querySelectorAll<HTMLButtonElement>("button")[1]?.click());
    expect(container.querySelector("input[aria-label='Filtre zone']")).not.toBeNull();

    props = { ...props, items: [], allItems: [], isLoading: true, filters: { ...props.filters!, zoneQuery: "Paris" } };
    renderFrame(root, props);
    expect(container.querySelector("li")).toBeNull();
    expect(container.querySelector("button[aria-expanded='true']")).not.toBeNull();
    expect(container.querySelector("input[aria-label='Filtre zone']")).not.toBeNull();
    expect(container.querySelector("output")?.textContent).toBe("12");
    expect(container.querySelector("[aria-label='Chargement des actions de la carte']")).not.toBeNull();

    props = { ...props, isLoading: false };
    renderFrame(root, props);
    expect(container.textContent).toContain("Carte vide");
    expect(container.querySelector("button[aria-expanded='true']")).not.toBeNull();
    expect(container.querySelector("output")?.textContent).toBe("12");
    act(() => {
      [...(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
        .find((button) => button.textContent?.includes("Réinitialiser"))
        ?.click();
    });
    expect(emptyProps.onResetFilters).toHaveBeenCalledTimes(1);

    props = { ...props, items: [refreshed], allItems: [refreshed], filters: { ...props.filters!, zoneQuery: "Paris" } };
    renderFrame(root, props);
    expect(container.textContent).toContain("refreshed-action");
    expect(container.textContent).not.toContain("first-action");
    expect((container.querySelector("input[aria-label='Filtre zone']") as HTMLInputElement | null)?.value).toBe("Paris");
    expect(container.querySelector("output")?.textContent).toBe("12");

    props = { ...props, filters: { ...props.filters!, zoneQuery: "" } };
    renderFrame(root, props);
    expect((container.querySelector("input[aria-label='Filtre zone']") as HTMLInputElement | null)?.value).toBe("");
    expect(container.querySelector("button[aria-expanded='true']")).not.toBeNull();
  });

  it("resets the actual empty map filter and restores its filtered results", () => {
    container = document.createElement("div");
    document.body.append(container);
    window.localStorage.clear();
    root = createRoot(container);
    act(() => root?.render(<FilterResetHarness />));

    act(() => container?.querySelector<HTMLButtonElement>("button")?.click());
    const zoneInput = container.querySelector<HTMLInputElement>("input[aria-label='Filtre zone']");
    expect(zoneInput?.value).toBe("");
    if (!zoneInput) throw new Error("Expected the map zone filter");
    const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setInputValue?.call(zoneInput, "Lyon");
    act(() => zoneInput.dispatchEvent(new Event("input", { bubbles: true })));
    expect(zoneInput.value).toBe("Lyon");
    expect(container.textContent).toContain("Carte vide");

    const reset = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("Réinitialiser"));
    if (!reset) throw new Error("Expected the map reset action while the filter has no results");
    act(() => reset.click());

    expect(container.textContent).toContain("restored-action");
    expect(container.textContent).not.toContain("Carte vide");
    expect(container.querySelector<HTMLInputElement>("input[aria-label='Filtre zone']")?.value).toBe("");
  });
});

describe("ImmersiveLayoutIntro status", () => {
  it("shows partial source, truncation, freshness and refresh state only when supplied", () => {
    const onReload = vi.fn();
    const props = {
      hasPartialSource: true,
      partialSourcesLabel: "actions",
      freshnessLabel: "Mis à jour maintenant",
      isValidating: true,
      onReload,
      isEmerald: false,
      isTruncated: true,
      showIntro: true,
      tone: "sky" as const,
    };
    const html = renderToStaticMarkup(<ImmersiveLayoutIntro {...props} />);
    expect(html).toContain("Sources partielles: actions");
    expect(html).toContain("Mis à jour maintenant");
    expect(html).toContain("Actualisation...");
    expect(html).not.toContain("hidden");

    expect(renderToStaticMarkup(<ImmersiveLayoutIntro {...props} showIntro={false} />)).toBe("");
    expect(onReload).not.toHaveBeenCalled();
  });
});
