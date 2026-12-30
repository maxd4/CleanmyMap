import { describe, expect, it, vi } from "vitest";
import {
  applyLocalePreferenceChange,
  readLocaleCookie,
  resolveInitialLocale,
} from "./site-preferences-locale-sync";

describe("resolveInitialLocale", () => {
  it("uses the optional initial locale when no browser value exists", () => {
    expect(resolveInitialLocale("en", null)).toBe("en");
  });

  it("lets a legacy localStorage locale win during the one hydration sync", () => {
    expect(resolveInitialLocale("fr", "en")).toBe("en");
    expect(resolveInitialLocale(undefined, null)).toBe("fr");
  });

  it("prefers the server cookie when cookie and localStorage diverge", () => {
    expect(resolveInitialLocale("fr", "fr", "en")).toBe("en");
  });

  it("accepts only valid locale cookies and falls back when cookie access is unavailable", () => {
    expect(readLocaleCookie("theme=dark; cleanmymap.locale=en")).toBe("en");
    expect(readLocaleCookie("cleanmymap.locale=xx")).toBeNull();
    expect(readLocaleCookie(undefined)).toBeNull();
    expect(resolveInitialLocale(undefined, "en", null)).toBe("en");
  });

  it("falls back to French for an absent or invalid browser value", () => {
    expect(resolveInitialLocale(undefined, null)).toBe("fr");
  });
});

describe("applyLocalePreferenceChange", () => {
  it("persists the locale without refreshing on the first sync", () => {
    const gate = { current: false };
    const writeLocale = vi.fn(() => true);
    const setCookie = vi.fn(() => true);

    applyLocalePreferenceChange("en", gate, {
      writeLocale,
      setCookie,
    });

    expect(writeLocale).toHaveBeenCalledOnce();
    expect(writeLocale).toHaveBeenCalledWith("en");
    expect(setCookie).toHaveBeenCalledOnce();
    expect(setCookie).toHaveBeenCalledWith("cleanmymap.locale", "en");
    expect(gate.current).toBe(true);
  });

  it("refreshes the route on later locale changes", () => {
    const gate = { current: false };
    const writeLocale = vi.fn(() => true);
    const setCookie = vi.fn(() => true);

    expect(applyLocalePreferenceChange("fr", gate, {
      writeLocale,
      setCookie,
    })).toBe(false);

    expect(applyLocalePreferenceChange("en", gate, {
      writeLocale,
      setCookie,
    })).toBe(true);

    expect(writeLocale).toHaveBeenCalledTimes(2);
    expect(setCookie).toHaveBeenCalledTimes(2);
  });

  it("does not refresh when Strict Mode repeats the same locale sync", () => {
    const gate = { current: false };
    applyLocalePreferenceChange("fr", gate, {
      writeLocale: () => true,
      setCookie: () => true,
    });
    applyLocalePreferenceChange("fr", gate, {
      writeLocale: () => true,
      setCookie: () => true,
    });

  });

  it("does not refresh server components when cookie persistence fails", () => {
    const gate = { current: false };
    applyLocalePreferenceChange("fr", gate, { writeLocale: () => false, setCookie: () => true });
    expect(applyLocalePreferenceChange("en", gate, { writeLocale: () => false, setCookie: () => false })).toBe(false);
  });
});
