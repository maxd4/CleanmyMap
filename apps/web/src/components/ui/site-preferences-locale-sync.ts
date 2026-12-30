import { DEFAULT_LOCALE, STORAGE_KEYS, type Locale } from "@/lib/ui/preferences";

export type LocaleRefreshGate = {
  current: boolean;
  lastLocale?: Locale;
};

export type LocalePreferenceSyncActions = {
  writeLocale: (value: Locale) => boolean;
  setCookie: (name: string, value: string) => boolean;
};

export function readLocaleCookie(cookie: string | null | undefined): Locale | null {
  if (!cookie) return null;

  try {
    const raw = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${STORAGE_KEYS.locale}=`));
    const value = raw?.slice(raw.indexOf("=") + 1);
    return value && (value === "fr" || value === "en") ? value : null;
  } catch {
    return null;
  }
}

export function resolveInitialLocale(
  initialLocale: Locale | undefined,
  storedLocale: Locale | null,
  cookieLocale: Locale | null = null,
): Locale {
  // The cookie is authoritative because server-rendered consumers read it.
  // localStorage remains the migration fallback for browsers with legacy state.
  if (cookieLocale) return cookieLocale;
  if (storedLocale) return storedLocale;
  if (initialLocale) return initialLocale;
  return DEFAULT_LOCALE;
}

export function applyLocalePreferenceChange(
  locale: Locale,
  gate: LocaleRefreshGate,
  actions: LocalePreferenceSyncActions,
): boolean {
  // React Strict Mode re-runs mount effects in development. Remembering the
  // locale that was actually applied makes that second identical invocation
  // idempotent while still refreshing after a real locale change.
  const shouldRefresh = gate.current && gate.lastLocale !== locale;
  gate.current = true;
  gate.lastLocale = locale;

  actions.writeLocale(locale);
  const cookieWritten = actions.setCookie(STORAGE_KEYS.locale, locale);

  return shouldRefresh && cookieWritten;
}
