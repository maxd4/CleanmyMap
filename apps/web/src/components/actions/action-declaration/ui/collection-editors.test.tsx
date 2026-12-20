// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { UNKNOWN_COLLECTION_ROUTING } from "@/lib/waste/collection-declaration";
import { CollectionRoutingEditor } from "./collection-routing-editor";
import { CollectionPrivatePrice } from "./collection-private-price";
import type { PrivatePriceDraft } from "../collection-draft";

function Harness() {
  const [routing, setRouting] = useState({ ...UNKNOWN_COLLECTION_ROUTING });
  const [price, setPrice] = useState<PrivatePriceDraft>({ status: "unknown", euros: "" });
  return <><CollectionRoutingEditor label="Orientation" value={routing} onChange={setRouting} />
    <CollectionPrivatePrice value={price} onChange={setPrice} /></>;
}
let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});
function select(element: HTMLSelectElement, value: string) {
  act(() => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function typeValue(element: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
describe("collection editors", () => {
  it("explains private price loading and access failures without offering an unsafe edit", () => {
    const renderPrice = (loadState: PrivatePriceDraft["loadState"]) => renderToStaticMarkup(
      <CollectionPrivatePrice value={{ status: "unknown", euros: "", loadState }} onChange={() => undefined} />,
    );
    expect(renderPrice("loading")).toContain("Chargement du prix privé");
    expect(renderPrice("forbidden")).toContain("Accès au prix privé refusé");
    expect(renderPrice("error")).toContain("Lecture du prix privé indisponible");
    expect(renderPrice("forbidden")).toContain("disabled");
    expect(renderPrice("loaded")).not.toContain("disabled");
  });

  it("reveals destination, treatment evidence and paid price only for their states", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root?.render(<Harness />));
    let selects = container.querySelectorAll("select");
    expect(selects).toHaveLength(2);
    select(selects[0]!, "verified");
    selects = container.querySelectorAll("select");
    select(selects[1]!, "provider");
    expect(container.textContent).toContain("Référence du justificatif");
    expect(container.textContent).toContain("ne prouve pas");
    selects = container.querySelectorAll("select");
    select(selects[selects.length - 1]!, "paid");
    expect(container.querySelector('input[type="number"]')).not.toBeNull();
    select(container.querySelector("select")!, "unknown");
    expect(container.textContent).not.toContain("Référence du justificatif");
    select(container.querySelectorAll("select")[1]!, "free");
    expect(container.querySelector('input[type="number"]')).toBeNull();
  });
  it("keeps independent routing details through state changes and records the paid amount", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root?.render(<Harness />));
    const selects = () => container.querySelectorAll("select");
    const inputs = () => container.querySelectorAll("input");
    select(selects()[0]!, "planned");
    select(selects()[1]!, "other");
    typeValue(inputs()[0]!, "Centre local");
    select(selects()[2]!, "material");
    select(selects()[0]!, "declared");
    expect(inputs()[0]!.value).toBe("Centre local");
    expect(selects()[2]!.value).toBe("material");
    select(selects()[0]!, "verified");
    typeValue(inputs()[1]!, "Ticket 42");
    select(selects()[0]!, "planned");
    expect(inputs()).toHaveLength(1);
    select(selects()[0]!, "not_planned");
    select(selects()[1]!, "paid");
    typeValue(inputs()[0]!, "12.50");
    expect(inputs()[0]!.value).toBe("12.50");
  });
});
