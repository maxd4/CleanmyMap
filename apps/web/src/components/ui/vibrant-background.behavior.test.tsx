// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let mockPathname = "/dashboard";
const preferences = vi.hoisted(() => ({ displayMode: "exhaustif" as "exhaustif" | "minimaliste" | "sobre", hasResolvedClientPreferences: true }));
vi.mock("@/components/ui/site-preferences-provider", () => ({ useSitePreferences: () => preferences }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

import { VibrantBackground } from "./vibrant-background";
import { PagePaletteInitializer } from "./page-palette-initializer";

describe("VibrantBackground palette lifecycle", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    mockPathname = "/dashboard";
    preferences.displayMode = "exhaustif";
    preferences.hasResolvedClientPreferences = true;
    delete document.body.dataset.cmmPagePalette;
    document.body.removeAttribute("style");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    delete document.body.dataset.cmmPagePalette;
    document.body.removeAttribute("style");
  });

  it("renders a neutral page canvas and exposes source family colors on body for standard routes", () => {
    act(() => {
      root?.render(<><PagePaletteInitializer /><VibrantBackground /></>);
    });

    expect(container?.querySelector(".cmm-page-canvas")).not.toBeNull();
    expect(document.body.dataset.cmmPagePalette).toBe("pilotage");
    expect(document.body.style.getPropertyValue("--cmm-page-family-primary")).toBe("#9A3412");
    expect(document.body.style.getPropertyValue("--cmm-page-family-deep")).toBe("#431407");
    expect(document.body.style.getPropertyValue("--cmm-page-family-soft")).toBe("#FFF1E6");
    expect(document.body.style.getPropertyValue("--cmm-page-family-tint")).toBe("#FED7AA");
    expect(document.body.style.getPropertyValue("--cmm-page-family-accent")).toBe("#B88736");
    expect(document.body.style.getPropertyValue("--cmm-page-family-dark")).toBe("#382016");
  });

  it("updates family variables when navigating between families and cleans up on standalone routes", () => {
    act(() => {
      root?.render(<><PagePaletteInitializer /><VibrantBackground /></>);
    });
    expect(document.body.dataset.cmmPagePalette).toBe("pilotage");

    mockPathname = "/sections/rejoindre-un-formulaire";
    act(() => {
      root?.render(<><PagePaletteInitializer /><VibrantBackground /></>);
    });
    expect(container?.querySelector(".cmm-page-canvas")).not.toBeNull();
    expect(document.body.dataset.cmmPagePalette).toBe("agir");
    expect(document.body.style.getPropertyValue("--cmm-page-family-primary")).toBe("#047857");

    for (const exceptionRoute of ["/", "/accueil", "/explorer", "/sign-in", "/sign-up", "/impressions/rapport"]) {
      mockPathname = "/dashboard";
      act(() => {
        root?.render(<><PagePaletteInitializer /><VibrantBackground /></>);
      });
      expect(document.body.dataset.cmmPagePalette).toBe("pilotage");

      mockPathname = exceptionRoute;
      act(() => {
        root?.render(<><PagePaletteInitializer /><VibrantBackground /></>);
      });
      expect(container?.querySelector(".cmm-page-canvas")).toBeNull();
      expect(document.body.dataset.cmmPagePalette).toBeUndefined();
      expect(document.body.style.getPropertyValue("--cmm-page-family-primary")).toBe("");
    }
  });

  it("keeps family variables in reduced modes and omits only the legacy decorative backdrop", () => {
    for (const mode of ["minimaliste", "sobre"] as const) {
      preferences.displayMode = mode;
      mockPathname = "/dashboard";
      act(() => { root?.render(<><PagePaletteInitializer /><VibrantBackground /></>); });
      expect(container?.querySelector(".cmm-page-canvas")).not.toBeNull();
      expect(document.body.dataset.cmmPagePalette).toBe("pilotage");
      mockPathname = "/";
      act(() => { root?.render(<><PagePaletteInitializer /><VibrantBackground initialToneKey="home" /></>); });
      expect(container?.querySelector("[data-cmm-decorative-backdrop]")).toBeNull();
    }
    preferences.displayMode = "exhaustif";
    preferences.hasResolvedClientPreferences = false;
    act(() => { root?.render(<><PagePaletteInitializer /><VibrantBackground initialToneKey="home" /></>); });
    expect(container?.querySelector("[data-cmm-decorative-backdrop]")).toBeNull();
    preferences.hasResolvedClientPreferences = true;
    act(() => { root?.render(<><PagePaletteInitializer /><VibrantBackground initialToneKey="home" /></>); });
    expect(container?.querySelector("[data-cmm-decorative-backdrop]")).not.toBeNull();
  });

  it("cleans up body palette attributes and CSS variables on unmount", () => {
    act(() => {
      root?.render(<><PagePaletteInitializer /><VibrantBackground /></>);
    });
    expect(document.body.dataset.cmmPagePalette).toBe("pilotage");

    act(() => {
      root?.unmount();
    });
    root = null;
    expect(document.body.dataset.cmmPagePalette).toBeUndefined();
    expect(document.body.style.getPropertyValue("--cmm-page-family-primary")).toBe("");
  });
});
