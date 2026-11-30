import { DISPLAY_MODE_DESCRIPTIONS, DISPLAY_MODE_LABELS, parseDisplayMode } from "@/lib/ui/preferences";

type PersonalizationSnapshot = {
  localeLabel: string;
  themeLabel: string;
  displayModeLabel: string;
  displayModeHint: string;
};

export function buildPersonalizationSnapshot(
  locale: string,
  theme: string,
  displayMode: string,
): PersonalizationSnapshot {
  const fr = locale === "fr";
  const normalizedTheme = theme === "dark" ? "dark" : "mixed";
  const normalizedDisplayMode = parseDisplayMode(displayMode);
  const language = fr ? "fr" : "en";

  return {
    localeLabel: fr ? "Français" : "English",
    themeLabel:
      normalizedTheme === "dark" ? (fr ? "Sombre" : "Dark") : fr ? "Mixte" : "Mixed",
    displayModeLabel: DISPLAY_MODE_LABELS[normalizedDisplayMode][language],
    displayModeHint: DISPLAY_MODE_DESCRIPTIONS[normalizedDisplayMode][language],
  };
}
