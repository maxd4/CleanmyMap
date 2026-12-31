import { describe, expect, it, vi } from "vitest";
import {
  matchesQuestCommand,
  matchesQuestCommandFingerprint,
  normalizeQuestCommand,
} from "./quest-command-matcher";

describe("local quest command matching", () => {
  it("normalizes case and Unicode while keeping optional spacing and punctuation rules", () => {
    expect(normalizeQuestCommand("  Écho, Clair!  ")).toBe("écho, clair!");
    expect(matchesQuestCommand("ÉCHO, CLAIR!", "écho, clair!")).toBe(true);
    expect(matchesQuestCommand("Écho, Clair!", "écho clair", {
      removeWhitespace: true,
      removePunctuation: true,
    })).toBe(true);
    expect(matchesQuestCommand("Écho Clair", "écho clair")).toBe(true);
    expect(matchesQuestCommand("écho clair", "écho  clair", { ignoreCase: false })).toBe(false);
  });

  it("compares an injected fingerprint without storing a phrase list in the matcher", () => {
    const fingerprint = vi.fn((normalized: string) => `digest:${normalized.length}`);

    expect(matchesQuestCommandFingerprint(" local input ", "digest:11", fingerprint)).toBe(true);
    expect(fingerprint).toHaveBeenCalledWith("local input");
    expect(matchesQuestCommandFingerprint(" ", "digest:0", fingerprint)).toBe(false);
  });

  it("fails closed when fingerprint generation fails or returns no digest", () => {
    expect(matchesQuestCommandFingerprint("local input", "digest", () => "")).toBe(false);
    expect(matchesQuestCommandFingerprint("local input", "digest", () => {
      throw new Error("unavailable");
    })).toBe(false);
  });
});
