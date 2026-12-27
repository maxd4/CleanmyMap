import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import type { RouteStop } from "@/lib/route/route-contract";
import { RouteList } from "./route-list";

const stop: RouteStop = {
  id: "stop-1",
  label: "Canal Saint-Martin",
  latitude: 48.8738,
  longitude: 2.3646,
  segmentKm: 1.2,
  estimatedMinutes: 18,
  priorityReason: "Accumulation visible",
  score: 8.4,
};

describe("RouteList keyboard semantics", () => {
  it("separates the native selection button from the GPS link", () => {
    const markup = renderToStaticMarkup(
      <RouteList
        hasRoute
        picks={[stop]}
        fr
        selectedStopId={stop.id}
        onSelectStop={vi.fn()}
      />,
    );

    expect(markup).toContain('<button type="button"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-label="Sélectionner Canal Saint-Martin"');
    expect(markup).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=48.8738,2.3646"');
    expect(markup).not.toContain('<li role="button"');
    expect(markup).not.toContain('tabindex="0"');

    const buttonStart = markup.indexOf("<button");
    const buttonEnd = markup.indexOf("</button>", buttonStart);
    expect(markup.slice(buttonStart, buttonEnd)).not.toContain("Ouvrir GPS");
  });

  it("keeps the empty state non-interactive", () => {
    const markup = renderToStaticMarkup(
      <RouteList hasRoute={false} picks={[]} fr />,
    );

    expect(markup).toContain("Aucun point de collecte");
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain('role="button"');
  });

  it("shows numbered steps, segment details and GPS links without internal priority reasons", () => {
    const secondStop = { ...stop, id: "stop-2", label: "Jardin des Plantes", priorityReason: "score interne" };
    const thirdStop = { ...stop, id: "stop-3", label: "Place des Fêtes", segmentKm: 0.75, estimatedMinutes: 11 };
    const markup = renderToStaticMarkup(
      <RouteList hasRoute picks={[stop, secondStop, thirdStop]} fr />,
    );

    expect(markup).toContain(">1</span>");
    expect(markup).toContain(">2</span>");
    expect(markup).toContain(">3</span>");
    expect(markup).toContain("1.20 km • 18 min");
    expect(markup).toContain("0.75 km • 11 min");
    expect(markup.match(/Ouvrir GPS/g)).toHaveLength(3);
    expect(markup).not.toContain("Accumulation visible");
    expect(markup).not.toContain("score interne");
  });

  it("selects the second step and reflects the controlled selection state", () => {
    const onSelectStop = vi.fn();
    let tree: ReturnType<typeof create> | undefined;
    act(() => {
      tree = create(<RouteList hasRoute picks={[stop, { ...stop, id: "stop-2", label: "Jardin des Plantes" }, { ...stop, id: "stop-3", label: "Place des Fêtes" }]} fr onSelectStop={onSelectStop} />);
    });
    const secondButton = tree!.root.findByProps({ "aria-label": "Sélectionner Jardin des Plantes" });
    act(() => secondButton.props.onClick());

    expect(onSelectStop).toHaveBeenCalledWith("stop-2");
    expect(secondButton.props["aria-pressed"]).toBe(false);
    act(() => tree!.update(<RouteList hasRoute picks={[stop, { ...stop, id: "stop-2", label: "Jardin des Plantes" }, { ...stop, id: "stop-3", label: "Place des Fêtes" }]} fr selectedStopId="stop-2" onSelectStop={onSelectStop} />));
    expect(tree!.root.findByProps({ "aria-label": "Sélectionner Jardin des Plantes" }).props["aria-pressed"]).toBe(true);
    act(() => tree?.unmount());
  });
});
