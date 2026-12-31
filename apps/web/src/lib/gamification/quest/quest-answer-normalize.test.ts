import { describe, expect, it } from "vitest";
import {
  normalizeBinaryOrHexAnswer,
  normalizeDecimalAnswer,
  normalizeTokenAnswer,
  normalizeUnitNumberAnswer,
} from "./quest-answer-normalize";

describe("quest answer normalization", () => {
  it("normalizes decimal separators without accepting partial or ambiguous numbers", () => {
    expect(normalizeDecimalAnswer("1,618")).toBe("1.618");
    expect(normalizeDecimalAnswer(" 1.618 ")).toBe("1.618");
    expect(normalizeDecimalAnswer("0001,2300")).toBe("1.23");
    expect(normalizeDecimalAnswer("-0,00")).toBe("0");
    expect(normalizeDecimalAnswer("abc")).toBeNull();
    expect(normalizeDecimalAnswer("1,2.3")).toBeNull();
    expect(normalizeDecimalAnswer("1 234")).toBeNull();
    expect(normalizeDecimalAnswer("1e3")).toBeNull();
  });

  it("accepts an optional allowlisted unit and rejects unknown suffixes", () => {
    expect(normalizeUnitNumberAnswer("350 ppm", ["ppm"])).toBe("350");
    expect(normalizeUnitNumberAnswer("350ppm", ["ppm"])).toBe("350");
    expect(normalizeUnitNumberAnswer("350", ["ppm"])).toBe("350");
    expect(normalizeUnitNumberAnswer("350 kg", ["ppm"])).toBeNull();
    expect(normalizeUnitNumberAnswer("3,50 PPM", ["ppm"])).toBe("3.5");
    expect(normalizeUnitNumberAnswer("350 ppm")).toBeNull();
  });

  it("applies explicit casing and internal whitespace policies for tokens", () => {
    expect(normalizeTokenAnswer("  Synthetic Token  ")).toBe("synthetic token");
    expect(normalizeTokenAnswer("Synthetic   Token", { caseSensitive: true, internalWhitespace: "collapse" })).toBe("Synthetic Token");
    expect(normalizeTokenAnswer(" A B ", { internalWhitespace: "remove" })).toBe("ab");
    expect(normalizeTokenAnswer(" synthetic ", { trim: false, caseSensitive: true })).toBe(" synthetic ");
    expect(normalizeTokenAnswer("   ")).toBeNull();
    expect(normalizeTokenAnswer(42)).toBeNull();
  });

  it("validates and removes only whitespace separators from binary or hexadecimal codes", () => {
    expect(normalizeBinaryOrHexAnswer("01 00\n00 01", "binary")).toBe("01000001");
    expect(normalizeBinaryOrHexAnswer(" 4A:10 ", "hex")).toBeNull();
    expect(normalizeBinaryOrHexAnswer(" 4A 10 ", "hex")).toBe("4a10");
    expect(normalizeBinaryOrHexAnswer("0102", "binary")).toBeNull();
    expect(normalizeBinaryOrHexAnswer("0x4a", "hex")).toBeNull();
    expect(normalizeBinaryOrHexAnswer(" ", "hex")).toBeNull();
  });
});
