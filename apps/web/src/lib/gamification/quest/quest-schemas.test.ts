import { describe, expect, it } from "vitest";
import {
  questDiscoverySchema,
  questPhaseTwoSlugSchema,
  questUnlockHintSchema,
} from "./quest-schemas";

describe("quest-schemas", () => {
  it("accepts valid hint unlock payloads and rejects invalid combinations", () => {
    expect(
      questUnlockHintSchema.safeParse({
        scope: "location",
        itemCode: "slot-alpha",
        level: 2,
      }).success,
    ).toBe(true);
    expect(
      questUnlockHintSchema.safeParse({
        scope: "final_global",
        level: 1,
      }).success,
    ).toBe(true);
    expect(
      questUnlockHintSchema.safeParse({
        scope: "location",
        level: 1,
      }).success,
    ).toBe(false);
    expect(
      questUnlockHintSchema.safeParse({
        scope: "final_global",
        itemCode: "slot-alpha",
        level: 1,
      }).success,
    ).toBe(false);
    expect(
      questUnlockHintSchema.safeParse({
        scope: "location",
        itemCode: "slot-alpha",
        level: 4,
      }).success,
    ).toBe(false);
    expect(
      questUnlockHintSchema.safeParse({
        scope: "location",
        itemCode: "slot-alpha",
        level: 1,
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("validates discovery and slug payloads strictly", () => {
    expect(
      questDiscoverySchema.safeParse({
        itemCode: "slot-alpha",
        proof: "sample-proof",
      }).success,
    ).toBe(true);
    expect(
      questDiscoverySchema.safeParse({
        itemCode: "../traversal",
        proof: "sample-proof",
      }).success,
    ).toBe(false);
    expect(
      questDiscoverySchema.safeParse({
        itemCode: "slot-alpha",
        proof: "",
      }).success,
    ).toBe(false);
    expect(questPhaseTwoSlugSchema.safeParse("valid-path-1").success).toBe(true);
    expect(questPhaseTwoSlugSchema.safeParse("ab").success).toBe(false);
  });
});
