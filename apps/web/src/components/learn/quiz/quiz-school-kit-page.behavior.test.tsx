// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import { QuizSchoolKitPage } from "./quiz-school-kit-page";

describe("QuizSchoolKitPage interactions", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
  });

  async function mount(hash = "#choisir-niveau") {
    window.history.replaceState(null, "", `/learn/ecole?source=bonnes-pratiques${hash}`);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <SitePreferencesProvider initialLocale="fr" initialDisplayMode="exhaustif">
          <QuizSchoolKitPage />
        </SitePreferencesProvider>,
      );
    });
  }

  function tab(anchor: string): HTMLButtonElement {
    const button = container?.querySelector<HTMLButtonElement>(`#${anchor}[role=tab]`);
    if (!button) throw new Error(`School tab not found: ${anchor}`);
    return button;
  }

  it("preserves class and format selection across tabs while keeping URL and storage free of answers", async () => {
    await mount();
    const mountedContainer = container;
    if (!mountedContainer) throw new Error("Quiz school kit did not mount");
    const [levelGroup, formatGroup] = mountedContainer.querySelectorAll<HTMLElement>('[role="group"]');
    if (!levelGroup || !formatGroup) throw new Error("Quiz level and format groups were not rendered");
    const levels = ["6e", "5e", "4e", "3e"];

    for (const level of levels) {
      const classButton = [...levelGroup.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim().startsWith(level));
      expect(classButton, `class ${level}`).toBeDefined();
      if (!classButton) throw new Error(`Class button not found: ${level}`);
      act(() => classButton.click());

      for (const [formatLabel, format] of [["Quiz 30 min", "quiz-30"], ["Atelier 60 min", "atelier-60"]] as const) {
        const formatButton = [...formatGroup.querySelectorAll<HTMLButtonElement>("button")]
          .find((button) => button.textContent?.includes(formatLabel));
        expect(formatButton, formatLabel).toBeDefined();
        if (!formatButton) throw new Error(`Format button not found: ${formatLabel}`);
        act(() => formatButton.click());

        const launch = mountedContainer.querySelector<HTMLAnchorElement>('a[href^="/learn/s-entrainer?mode=ecole"]');
        expect(launch?.getAttribute("href")).toBe(`/learn/s-entrainer?mode=ecole&level=${level}&format=${format}`);
        expect(launch?.getAttribute("href")).not.toMatch(/answer|response|student|name/i);
      }
    }

    act(() => tab("fiche-enseignant").click());
    expect(window.location.search).toBe("?source=bonnes-pratiques");
    expect(window.location.hash).toBe("#fiche-enseignant");
    expect(tab("fiche-enseignant").getAttribute("aria-selected")).toBe("true");
    expect(mountedContainer.querySelector<HTMLElement>("#school-panel-launch")?.hidden).toBe(true);

    act(() => tab("choisir-niveau").click());
    expect(tab("choisir-niveau").getAttribute("aria-selected")).toBe("true");
    expect([...levelGroup.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim().startsWith("3e"))?.getAttribute("aria-pressed")).toBe("true");
    expect([...formatGroup.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Atelier 60 min"))?.getAttribute("aria-pressed")).toBe("true");

    const persisted = Object.keys(window.localStorage).concat(Object.keys(window.sessionStorage)).join(" ");
    expect(persisted).not.toMatch(/school.*(answer|response|student)|(?:answer|response|student).*school/i);
    expect(window.location.href).not.toMatch(/answer|response|student|name/i);
  });

  it("supports the legacy deep links and keyboard navigation across all four views", async () => {
    await mount("#fiche-eleve");
    expect(tab("fiche-eleve").getAttribute("aria-selected")).toBe("true");

    const press = (anchor: string, key: string) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      act(() => { tab(anchor).dispatchEvent(event); });
      return event;
    };

    expect(press("fiche-eleve", "ArrowRight").defaultPrevented).toBe(true);
    expect(window.location.hash).toBe("#banque-questions");
    expect(tab("banque-questions").getAttribute("aria-selected")).toBe("true");
    press("banque-questions", "ArrowLeft");
    expect(tab("fiche-eleve").getAttribute("aria-selected")).toBe("true");
    press("fiche-eleve", "Home");
    expect(tab("choisir-niveau").getAttribute("aria-selected")).toBe("true");
    press("choisir-niveau", "End");
    expect(tab("banque-questions").getAttribute("aria-selected")).toBe("true");
  });
});
