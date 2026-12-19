// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CmmCard } from "./cmm-card";

describe("CmmCard keyboard behavior", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClick = vi.fn();

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    onClick.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<CmmCard clickable onClick={onClick}><input aria-label="Identité" /></CmmCard>));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("preserves Space key input in nested fields without activating the card", () => {
    const input = container.querySelector("input")!;
    const keydown = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(keydown); });

    // The browser inserts the character after an uncancelled keydown.
    if (!keydown.defaultPrevented) input.value += " ";
    expect(keydown.defaultPrevented).toBe(false);
    expect(input.value).toBe(" ");
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps Enter and Space activation when the card itself has focus", () => {
    const card = container.querySelector('[role="button"]')!;
    for (const key of ["Enter", " "]) {
      act(() => { card.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
    }
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
