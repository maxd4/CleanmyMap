// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { LearnTriContextSection } from "./learn-tri-context-section";

describe("LearnTriContextSection", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it("adapts the decision and fallback to each selected place", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => root?.render(<LearnTriContextSection locale="fr" />));

    const select = container.querySelector<HTMLSelectElement>("#learn-tri-context-select");
    expect(select).not.toBeNull();
    expect(container.textContent).toContain("Action terrain");

    for (const [value, title] of [
      ["plage", "Plage"],
      ["ville", "Ville"],
      ["evenement", "Événement"],
      ["compost", "Compost domestique"],
    ]) {
      act(() => {
        select!.value = value;
        select!.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.textContent).toContain(title);
    }

    act(() => root?.render(<LearnTriContextSection locale="en" />));
    expect(container.textContent).toContain("What is your situation?");
    expect(container.textContent).toContain("Field action");
  });
});
