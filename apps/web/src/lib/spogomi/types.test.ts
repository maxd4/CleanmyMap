import { describe, expect, it } from "vitest";
import { spogomiDivisionTypesForMode, spogomiModeLabel } from "./types";

describe("SPOGOMI mode labels and division mapping", () => {
  it.each([
    ["casual", ["casual"], "Casual"],
    ["world_cup", ["world_cup"], "World Cup"],
    ["mixed", ["casual", "world_cup"], "Casual & World Cup"],
  ] as const)("maps %s mode to its divisions and label", (mode, divisions, label) => {
    expect(spogomiDivisionTypesForMode(mode)).toEqual(divisions);
    expect(spogomiModeLabel(mode)).toBe(label);
  });
});
