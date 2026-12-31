import {
  DEFAULT_DISPLAY_MODE,
  DEFAULT_LOCALE,
  DEFAULT_THEME,
  ENABLED_DISPLAY_MODES,
  LOCALES,
  STORAGE_KEYS,
  THEMES,
} from "./preferences";

export const DISPLAY_MODE_INITIALIZER_SCRIPT = `(() => {
  const localeFallback = ${JSON.stringify(DEFAULT_LOCALE)};
  const localeAllowed = ${JSON.stringify(LOCALES)};
  const themeFallback = ${JSON.stringify(DEFAULT_THEME)};
  const themeAllowed = ${JSON.stringify(THEMES)};
  const displayModeFallback = ${JSON.stringify(DEFAULT_DISPLAY_MODE)};
  const displayModeAllowed = ${JSON.stringify(ENABLED_DISPLAY_MODES)};

  try {
    const storedLocale = window.localStorage.getItem(${JSON.stringify(STORAGE_KEYS.locale)});
    const locale = localeAllowed.includes(storedLocale) ? storedLocale : localeFallback;
    const storedTheme = window.localStorage.getItem(${JSON.stringify(STORAGE_KEYS.theme)});
    const theme = themeAllowed.includes(storedTheme) ? storedTheme : themeFallback;
    const storedDisplayMode = window.localStorage.getItem(${JSON.stringify(STORAGE_KEYS.displayMode)});
    const displayMode = displayModeAllowed.includes(storedDisplayMode)
      ? storedDisplayMode
      : displayModeFallback;
    document.documentElement.lang = locale;
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.displayMode = displayMode;
  } catch {
    document.documentElement.lang = localeFallback;
    document.documentElement.dataset.theme = themeFallback;
    document.documentElement.dataset.displayMode = displayModeFallback;
  }
})();`;

export const CAPTURE_MODE_QUERY_PARAM = "cmmCapture";
export const CAPTURE_MODE_QUERY_VALUE = "1";

export const CAPTURE_MODE_INITIALIZER_SCRIPT = `(() => {
  const queryParam = ${JSON.stringify(CAPTURE_MODE_QUERY_PARAM)};
  const enabledValue = ${JSON.stringify(CAPTURE_MODE_QUERY_VALUE)};

  try {
    const enabled = new URLSearchParams(window.location.search).get(queryParam) === enabledValue;
    if (enabled) {
      document.documentElement.dataset.cmmCaptureMode = "true";
    } else {
      delete document.documentElement.dataset.cmmCaptureMode;
    }
  } catch {
    delete document.documentElement.dataset.cmmCaptureMode;
  }
})();`;
