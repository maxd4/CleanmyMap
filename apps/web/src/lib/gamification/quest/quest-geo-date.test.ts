import { describe, expect, it, vi } from "vitest";
import { hashQuestSecret } from "./quest-policy";
import {
  isAtMaxZoom,
  isWithinGeoTarget,
  normalizeQuestDateInput,
  questDateInputSchema,
  verifyQuestDateInput,
} from "./quest-geo-date";

vi.mock("server-only", () => ({}));

describe("quest geo and date validators", () => {
  it("only accepts the maximum zoom or above and fails closed on invalid numbers", () => {
    expect(isAtMaxZoom(17.99, 18)).toBe(false);
    expect(isAtMaxZoom(18, 18)).toBe(true);
    expect(isAtMaxZoom(18.5, 18)).toBe(true);
    expect(isAtMaxZoom(Number.NaN, 18)).toBe(false);
    expect(isAtMaxZoom(18, 18, Number.NaN)).toBe(false);
    expect(isAtMaxZoom(18, 18, -0.01)).toBe(false);
  });

  it("checks a synthetic target with bounded coordinates and tolerance", () => {
    const target = { lat: 12.3456, lng: 78.9012 };
    expect(isWithinGeoTarget(target, target, 0)).toBe(true);
    expect(isWithinGeoTarget({ lat: 12.3457, lng: 78.9012 }, target, 20)).toBe(true);
    expect(isWithinGeoTarget({ lat: 12.35, lng: 78.9012 }, target, 20)).toBe(false);
    expect(isWithinGeoTarget({ lat: 91, lng: 78.9012 }, target, 1000)).toBe(false);
    expect(isWithinGeoTarget(target, { lat: 12.3456, lng: 181 }, 1000)).toBe(false);
    expect(isWithinGeoTarget(target, target, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it("normalizes equivalent synthetic dates and rejects impossible dates", () => {
    expect(normalizeQuestDateInput("02/01/1999")).toBe("1999-01-02");
    expect(normalizeQuestDateInput("02-01-1999")).toBe("1999-01-02");
    expect(normalizeQuestDateInput("1999-01-02")).toBe("1999-01-02");
    expect(normalizeQuestDateInput("31/02/2026")).toBeNull();
    expect(normalizeQuestDateInput("2026-02-31")).toBeNull();
    expect(questDateInputSchema.parse("02/01/1999")).toBe("1999-01-02");
    expect(questDateInputSchema.safeParse("31/02/2026").success).toBe(false);
  });

  it("verifies normalized date answers through the existing salted HMAC check", () => {
    const salt = "synthetic-date-verification-salt";
    const expectedHash = hashQuestSecret("1999-01-02", salt);
    expect(verifyQuestDateInput("02/01/1999", expectedHash, salt)).toBe(true);
    expect(verifyQuestDateInput("1999-01-02", expectedHash, salt)).toBe(true);
    expect(verifyQuestDateInput("31/02/2026", expectedHash, salt)).toBe(false);
  });
});
