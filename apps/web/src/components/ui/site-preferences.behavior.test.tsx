import * as React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { SitePreferencesControls } from "./site-preferences-controls";
import { SitePreferencesProvider, useSitePreferences } from "./site-preferences-provider";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type BrowserFixture = {
  memory: Map<string, string>;
  documentElement: { lang: string; setAttribute: ReturnType<typeof vi.fn> };
  refresh: Mock<() => void>;
};

function click(node: ReactTestInstance): void {
  const handler = node.props.onClick as (() => void) | undefined;
  if (typeof handler !== "function") throw new Error("Expected a click handler.");
  handler();
}

function changeDraft(node: ReactTestInstance, value: string): void {
  const handler = node.props.onChange as ((event: { currentTarget: { value: string } }) => void) | undefined;
  if (typeof handler !== "function") throw new Error("Expected a draft change handler.");
  handler({ currentTarget: { value } });
}

function installBrowser(seed: Record<string, string> = {}, cookie = ""): BrowserFixture {
  const memory = new Map(Object.entries(seed));
  const localStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
    removeItem: (key: string) => { memory.delete(key); },
  };
  const documentElement = { lang: "fr", setAttribute: vi.fn() };
  const refresh = vi.fn<() => void>();
  vi.stubGlobal("window", { localStorage, setTimeout, clearTimeout });
  vi.stubGlobal("document", { cookie, documentElement });
  return { memory, documentElement, refresh };
}

afterEach(() => vi.useRealTimers());

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function PreferenceProbe() {
  const preferences = useSitePreferences();
  return (
    <div>
      <button type="button" data-action="locale" onClick={() => preferences.setLocale(preferences.locale === "fr" ? "en" : "fr")}>{preferences.locale}</button>
      <button type="button" data-action="set-theme-dark" onClick={() => preferences.setTheme("dark")}>dark</button>
      <button type="button" data-action="set-theme-mixed" onClick={() => preferences.setTheme("mixed")}>mixed</button>
      <button type="button" data-action="toggle-theme" onClick={preferences.toggleTheme}>toggle</button>
      <button type="button" data-action="display-sobre" onClick={() => preferences.setDisplayMode("sobre")}>sobre</button>
      <button type="button" data-action="display-minimaliste" onClick={() => preferences.setDisplayMode("minimaliste")}>minimaliste</button>
      <output data-state="summary">{`${preferences.locale}|${preferences.theme}|${preferences.displayMode}|${preferences.isDisplayModeExplicitlySet}`}</output>
    </div>
  );
}

function StatefulDraftProbe() {
  const [value, setValue] = React.useState("");
  return (
    <input
      data-state="draft-input"
      value={value}
      onChange={(event) => setValue(event.currentTarget.value)}
    />
  );
}

type ProviderProps = Omit<React.ComponentProps<typeof SitePreferencesProvider>, "children">;

function renderProvider(children: React.ReactNode, props: ProviderProps = {}) {
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(<SitePreferencesProvider {...props}>{children}</SitePreferencesProvider>);
  });
  return renderer;
}

function PreferencesOutsideProvider() {
  useSitePreferences();
  return null;
}

class PreferenceErrorBoundary extends React.Component<React.PropsWithChildren, { message: string | null }> {
  state = { message: null };

  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }

  render() {
    return this.state.message ? <output data-error={this.state.message}>{this.state.message}</output> : this.props.children;
  }
}

vi.mock("framer-motion", () => ({
  MotionConfig: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

vi.mock("@/components/ui/cmm-field", () => ({
  CmmSelect: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
}));

vi.mock("next/link", () => ({
  default: (props: React.PropsWithChildren<React.AnchorHTMLAttributes<HTMLAnchorElement>>) => <a {...props} />,
}));

describe("site preferences behavior", () => {
  it("hydrates stored preferences and persists locale, theme and display-mode changes", async () => {
    vi.useFakeTimers();
    const browser = installBrowser({
      "cleanmymap.locale": "en",
      "cleanmymap.theme": "dark",
      "cleanmymap.display_mode": "minimaliste",
      "cleanmymap.display_mode_pending_sync": "1",
    }, "cleanmymap.locale=en");
    const renderer = renderProvider(<PreferenceProbe />, { initialLocale: "fr", refreshServerComponents: browser.refresh });
    await flushEffects();

    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toBe("en|dark|minimaliste|true");
    expect(browser.documentElement.lang).toBe("fr");
    expect(browser.documentElement.setAttribute).toHaveBeenCalledWith("data-theme", "dark");
    expect(browser.documentElement.setAttribute).toHaveBeenCalledWith("data-display-mode", "minimaliste");
    expect(browser.memory.has("cleanmymap.display_mode_pending_sync")).toBe(false);

    await act(async () => {
      click(renderer.root.findByProps({ "data-action": "locale" }));
      await Promise.resolve();
    });
    await flushEffects();
    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|dark|minimaliste|true");
    expect(browser.memory.get("cleanmymap.locale")).toBe("fr");
    expect(browser.documentElement.lang).toBe("fr");
    expect(browser.refresh).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    expect(browser.refresh).toHaveBeenCalledOnce();

    await act(async () => {
      click(renderer.root.findByProps({ "data-action": "toggle-theme" }));
      await Promise.resolve();
    });
    await flushEffects();
    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|mixed|minimaliste|true");
    expect(browser.memory.get("cleanmymap.theme")).toBe("mixed");

    await act(async () => {
      click(renderer.root.findByProps({ "data-action": "display-sobre" }));
      await Promise.resolve();
    });
    await flushEffects();
    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|mixed|sobre|true");
    expect(browser.memory.get("cleanmymap.display_mode")).toBe("sobre");
    expect(document.cookie).toContain("cleanmymap.display_mode=sobre");

    await act(async () => {
      click(renderer.root.findByProps({ "data-action": "toggle-theme" }));
      await Promise.resolve();
    });
    await flushEffects();
    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|dark|sobre|true");
    renderer.unmount();
  });

  it("preserves an in-progress input when the display mode changes", async () => {
    installBrowser();
    const renderer = renderProvider(<><PreferenceProbe /><StatefulDraftProbe /></>);
    await flushEffects();

    const input = renderer.root.findByProps({ "data-state": "draft-input" });
    act(() => changeDraft(input, "brouillon en cours"));
    act(() => {
      click(renderer.root.findByProps({ "data-action": "display-sobre" }));
    });
    await flushEffects();

    expect(renderer.root.findByProps({ "data-state": "draft-input" }).props.value).toBe("brouillon en cours");
    renderer.unmount();
  });

  it("keeps client draft state while refreshing after a locale switch", async () => {
    vi.useFakeTimers();
    const browser = installBrowser();
    const renderer = renderProvider(<><PreferenceProbe /><StatefulDraftProbe /></>, { refreshServerComponents: browser.refresh });
    await flushEffects();
    const input = renderer.root.findByProps({ "data-state": "draft-input" });
    act(() => changeDraft(input, "saisie non sauvegardée"));
    act(() => click(renderer.root.findByProps({ "data-action": "locale" })));
    await flushEffects();
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    expect(browser.refresh).toHaveBeenCalledOnce();
    expect(renderer.root.findByProps({ "data-state": "draft-input" }).props.value).toBe("saisie non sauvegardée");
    renderer.unmount();
  });

  it("coalesces rapid locale changes and keeps the final choice", async () => {
    vi.useFakeTimers();
    const browser = installBrowser();
    const renderer = renderProvider(<PreferenceProbe />, { refreshServerComponents: browser.refresh });
    await flushEffects();
    const localeButton = renderer.root.findByProps({ "data-action": "locale" });
    act(() => click(localeButton));
    act(() => click(renderer.root.findByProps({ "data-action": "locale" })));
    await flushEffects();
    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toMatch(/^fr\|/);
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    expect(browser.refresh).toHaveBeenCalledOnce();
    expect(document.cookie).toContain("cleanmymap.locale=fr");
    renderer.unmount();
  });

  it("uses the cookie when localStorage is unavailable and still updates the client immediately", async () => {
    const refresh = vi.fn<() => void>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => { throw new Error("storage disabled"); },
        setItem: () => { throw new Error("storage disabled"); },
        removeItem: () => { throw new Error("storage disabled"); },
      },
      setTimeout,
      clearTimeout,
    });
    vi.stubGlobal("document", {
      cookie: "cleanmymap.locale=en",
      documentElement: { lang: "fr", setAttribute: vi.fn() },
    });
    const renderer = renderProvider(<PreferenceProbe />, { refreshServerComponents: refresh });
    await flushEffects();
    expect(renderer.root.findByProps({ "data-state": "summary" }).props.children).toMatch(/^en\|/);
    expect(refresh).not.toHaveBeenCalled();
    renderer.unmount();
  });

  it("uses server defaults when storage is empty and supports explicit and implicit display modes", async () => {
    const explicitBrowser = installBrowser();
    const explicit = renderProvider(<PreferenceProbe />, {
      initialLocale: "en",
      initialDisplayMode: "minimaliste",
      initialDisplayModeExplicit: true,
    });
    await flushEffects();
    expect(explicit.root.findByProps({ "data-state": "summary" }).props.children).toBe("en|mixed|minimaliste|true");
    expect(explicitBrowser.memory.get("cleanmymap.display_mode")).toBe("minimaliste");
    act(() => explicit.unmount());

    const implicitBrowser = installBrowser({ "cleanmymap.display_mode": "sobre" });
    const implicit = renderProvider(<PreferenceProbe />, { initialDisplayModeExplicit: false });
    await flushEffects();
    expect(implicit.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|mixed|sobre|true");
    expect(implicitBrowser.memory.get("cleanmymap.display_mode")).toBe("sobre");
    act(() => implicit.unmount());

    const updatedStorageBrowser = installBrowser({ "cleanmymap.display_mode": "sobre" });
    const updatedStorage = renderProvider(<PreferenceProbe />, {
      initialDisplayMode: "minimaliste",
      initialDisplayModeExplicit: true,
    });
    await flushEffects();
    expect(updatedStorage.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|mixed|sobre|true");
    expect(updatedStorageBrowser.documentElement.setAttribute).toHaveBeenCalledWith("data-display-mode", "sobre");
    expect(document.cookie).toContain("cleanmymap.display_mode=sobre");
    act(() => updatedStorage.unmount());

    const defaultBrowser = installBrowser();
    const defaults = renderProvider(<PreferenceProbe />);
    await flushEffects();
    expect(defaults.root.findByProps({ "data-state": "summary" }).props.children).toBe("fr|mixed|exhaustif|false");
    expect(defaultBrowser.memory.has("cleanmymap.display_mode")).toBe(false);
    expect(document.cookie).toContain("Max-Age=0");
    act(() => defaults.unmount());
  });

  it("switches accessible controls, locales, display modes and surfaces through real events", async () => {
    installBrowser();
    const renderer = renderProvider(<SitePreferencesControls variant="compact" surface="light" />);
    await flushEffects();

    const localeSelect = renderer.root.findByProps({ id: "locale-switch" });
    await act(() => localeSelect.props.onChange({ target: { value: "en" } }));
    await flushEffects();
    expect(renderer.root.findByProps({ "aria-label": "Choose language" })).toBeTruthy();
    expect(renderer.root.findByProps({ "aria-label": "Learn more about display modes" })).toBeTruthy();
    expect(renderer.root.findAllByProps({ name: "display-mode" })).toHaveLength(3);

    await act(() => localeSelect.props.onChange({ target: { value: "invalid" } }));
    await flushEffects();
    expect(renderer.root.findByProps({ "aria-label": "Choisir la langue" })).toBeTruthy();

    const radios = renderer.root.findAllByProps({ name: "display-mode" });
    await act(() => radios.find((radio) => radio.props.value === "sobre")?.props.onChange());
    await flushEffects();
    expect(renderer.root.findByProps({ value: "sobre" }).props.checked).toBe(true);
    expect(renderer.root.findByProps({ value: "exhaustif" }).props.checked).toBe(false);
    renderer.unmount();

    installBrowser();
    const localeRenderer = renderProvider(<SitePreferencesControls variant="locale" />, { initialLocale: "en" });
    await flushEffects();
    const localeButton = localeRenderer.root.findByProps({ "aria-label": "Switch to French" });
    act(() => click(localeButton));
    await flushEffects();
    expect(localeRenderer.root.findByProps({ "aria-label": "Passer à l'anglais" })).toBeTruthy();
    localeRenderer.unmount();
  });

  it("rejects consumers mounted outside the provider boundary", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <PreferenceErrorBoundary>
          <PreferencesOutsideProvider />
        </PreferenceErrorBoundary>,
      );
    });
    expect(renderer.root.findByProps({ "data-error": "useSitePreferences must be used inside SitePreferencesProvider" })).toBeTruthy();
    renderer.unmount();
    error.mockRestore();
  });
});
