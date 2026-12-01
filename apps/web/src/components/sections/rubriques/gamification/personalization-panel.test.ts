import { describe, expect, it } from "vitest";
import { DISPLAY_MODE_DESCRIPTIONS, DISPLAY_MODE_LABELS, ENABLED_DISPLAY_MODES } from "@/lib/ui/preferences";
import { buildPersonalizationSnapshot } from "./personalization-panel";

describe("buildPersonalizationSnapshot", () => {
  it("uses the canonical labels and descriptions for all three modes and locales", () => {
    for (const mode of ENABLED_DISPLAY_MODES) {
      for (const locale of ["fr", "en"] as const) {
        const snapshot = buildPersonalizationSnapshot(locale, "mixed", mode);
        expect(snapshot.displayModeLabel).toBe(DISPLAY_MODE_LABELS[mode][locale]);
        expect(snapshot.displayModeHint).toBe(DISPLAY_MODE_DESCRIPTIONS[mode][locale]);
      }
    }
    expect(buildPersonalizationSnapshot("fr", "mixed", "unknown").displayModeLabel).toBe("Exhaustif");
  });

  it("describes the current default personalization in French", () => {
    expect(buildPersonalizationSnapshot("fr", "mixed", "exhaustif")).toEqual({
      localeLabel: "Français",
      themeLabel: "Mixte",
      displayModeLabel: "Exhaustif",
      displayModeHint: DISPLAY_MODE_DESCRIPTIONS.exhaustif.fr,
    });
  });

  it("describes the active simplified display mode", () => {
    expect(buildPersonalizationSnapshot("en", "dark", "minimaliste")).toEqual({
      localeLabel: "English",
      themeLabel: "Dark",
      displayModeLabel: "Minimal",
      displayModeHint: DISPLAY_MODE_DESCRIPTIONS.minimaliste.en,
    });
  });
});
