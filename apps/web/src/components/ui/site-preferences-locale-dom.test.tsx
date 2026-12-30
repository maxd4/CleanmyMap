// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SitePreferencesProvider, useSitePreferences } from "./site-preferences-provider";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function LocaleStateProbe() {
  const { locale, setLocale } = useSitePreferences();
  const [draft, setDraft] = useState("unsaved draft");

  return (
    <>
      <button type="button" data-locale-switch onClick={() => setLocale(locale === "fr" ? "en" : "fr")}>
        {locale}
      </button>
      <textarea data-draft value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
    </>
  );
}

afterEach(() => {
  window.localStorage.clear();
  document.cookie = "cleanmymap.locale=; Max-Age=0; Path=/";
});

describe("locale change in the browser document", () => {
  it("keeps the focused switch and unsaved draft in place without moving scroll", async () => {
    window.localStorage.clear();
    document.documentElement.lang = "fr";
    Object.defineProperty(window, "scrollY", { configurable: true, value: 432 });
    const refresh = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <SitePreferencesProvider refreshServerComponents={refresh}>
          <LocaleStateProbe />
        </SitePreferencesProvider>,
      );
    });

    const switchButton = host.querySelector<HTMLButtonElement>("[data-locale-switch]");
    const draft = host.querySelector<HTMLTextAreaElement>("[data-draft]");
    expect(switchButton).not.toBeNull();
    expect(draft).not.toBeNull();
    switchButton?.focus();
    switchButton?.click();

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    });

    expect(switchButton?.textContent).toBe("en");
    expect(document.activeElement).toBe(switchButton);
    expect(draft?.value).toBe("unsaved draft");
    expect(window.scrollY).toBe(432);
    expect(document.documentElement.lang).toBe("fr");
    expect(refresh).toHaveBeenCalledOnce();

    await act(async () => root.unmount());
    host.remove();
  });
});
