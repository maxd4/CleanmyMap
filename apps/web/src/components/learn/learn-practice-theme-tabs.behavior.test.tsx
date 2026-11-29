// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearnPracticeThemeTabs } from "./learn-practice-theme-tabs";

describe("LearnPracticeThemeTabs keyboard behavior", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it("moves focus and requests each adjacent or boundary theme", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const onThemeChange = vi.fn();

    act(() => {
      root?.render(
        <LearnPracticeThemeTabs locale="fr" activeTheme="tri" onThemeChange={onThemeChange} />,
      );
    });

    const tabs = [...container.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    expect(tabs).toHaveLength(4);

    const press = (index: number, key: string) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      tabs[index].dispatchEvent(event);
      return event;
    };

    expect(press(0, "ArrowRight").defaultPrevented).toBe(true);
    expect(onThemeChange).toHaveBeenLastCalledWith("compost");
    expect(document.activeElement).toBe(tabs[1]);

    press(1, "ArrowDown");
    expect(onThemeChange).toHaveBeenLastCalledWith("reduire");
    expect(document.activeElement).toBe(tabs[2]);

    press(0, "ArrowLeft");
    expect(onThemeChange).toHaveBeenLastCalledWith("numerique");
    expect(document.activeElement).toBe(tabs[3]);

    press(2, "ArrowUp");
    expect(onThemeChange).toHaveBeenLastCalledWith("compost");
    expect(document.activeElement).toBe(tabs[1]);

    press(2, "Home");
    expect(onThemeChange).toHaveBeenLastCalledWith("tri");
    expect(document.activeElement).toBe(tabs[0]);

    press(0, "End");
    expect(onThemeChange).toHaveBeenLastCalledWith("numerique");
    expect(document.activeElement).toBe(tabs[3]);

    const previousCalls = onThemeChange.mock.calls.length;
    expect(press(0, "Tab").defaultPrevented).toBe(false);
    expect(onThemeChange).toHaveBeenCalledTimes(previousCalls);

    act(() => tabs[2].click());
    expect(onThemeChange).toHaveBeenLastCalledWith("reduire");
  });
});
