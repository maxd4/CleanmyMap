export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const THEMES = ["mixed", "dark"] as const;
export type ThemeMode = (typeof THEMES)[number];

/**
 * Modes d'affichage:
 * - exhaustif: Charte premium complète (gradient, glassmorphism, animations)
 * - minimaliste: Essentiel stylé (fond uni, ombres soft, pas de blur)
 * - sobre: Accessibilité cognitive (aucun effet, statique, contrastes élevés)
 */
export const DISPLAY_MODES = ["exhaustif", "minimaliste", "sobre"] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number];
export const ENABLED_DISPLAY_MODES = ["exhaustif", "minimaliste", "sobre"] as const;

export const DISPLAY_MODE_LABELS: Record<DisplayMode, { fr: string; en: string }> = {
  exhaustif: { fr: "Exhaustif", en: "Exhaustive" },
  minimaliste: { fr: "Minimaliste", en: "Minimal" },
  sobre: { fr: "Sobre", en: "Calm" },
};

export const DISPLAY_MODE_DESCRIPTIONS: Record<
  DisplayMode,
  { fr: string; en: string }
> = {
  exhaustif: {
    fr: "Découvrir et comprendre avec une présentation enrichie. Mêmes fonctionnalités et données.",
    en: "Explore and understand with an enhanced presentation. Same features and data.",
  },
  minimaliste: {
    fr: "Aller à l’essentiel avec une présentation épurée. Mêmes fonctionnalités et données.",
    en: "Focus on the task with a streamlined presentation. Same features and data.",
  },
  sobre: {
    fr: "Présentation calme, surfaces unies et police système. Mêmes fonctionnalités et données.",
    en: "Calm presentation, solid surfaces and system font. Same features and data.",
  },
};

export const STORAGE_KEYS = {
  locale: "cleanmymap.locale",
  theme: "cleanmymap.theme",
  displayMode: "cleanmymap.display_mode",
  displayModePendingSync: "cleanmymap.display_mode_pending_sync",
} as const;

export const DEFAULT_LOCALE: Locale = "fr";
export const DEFAULT_THEME: ThemeMode = "mixed";
export const DEFAULT_DISPLAY_MODE: DisplayMode = "exhaustif";

export function parseDisplayMode(raw: string | null | undefined): DisplayMode {
  return ENABLED_DISPLAY_MODES.includes(
    raw as (typeof ENABLED_DISPLAY_MODES)[number],
  )
    ? (raw as DisplayMode)
    : DEFAULT_DISPLAY_MODE;
}
