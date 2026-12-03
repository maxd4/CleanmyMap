export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const THEMES = ["mixed", "dark"] as const;
export type ThemeMode = (typeof THEMES)[number];

/**
 * Modes d'affichage:
 * - exhaustif: Présentation complète avec couleurs de famille et enrichissements utiles
 * - minimaliste: Surfaces décoratives neutres, sans ombre, dégradé ni flou
 * - sobre: Présentation neutre et statique avec police système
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
    fr: "Présentation complète avec couleurs de famille et transitions utiles. Mêmes fonctionnalités et données.",
    en: "Full presentation with family colors and useful transitions. Same features and data.",
  },
  minimaliste: {
    fr: "Surfaces décoratives neutres, sans dégradé, ombre ni flou. Transitions utiles courtes.",
    en: "Neutral decorative surfaces, without gradients, shadows or blur. Short useful transitions.",
  },
  sobre: {
    fr: "Palette neutre, surfaces unies, police système et présentation statique.",
    en: "Neutral palette, solid surfaces, system font and static presentation.",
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
