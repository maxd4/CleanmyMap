import { describe, expect, it } from "vitest";
import { normalizeExplorerTab } from "./explorer-tab";

describe("normalizeExplorerTab", () => {
  it("defaults absent, unknown and ambiguous values to Rubriques", () => {
    expect([
      normalizeExplorerTab(undefined),
      normalizeExplorerTab("unknown"),
      normalizeExplorerTab(["cartographie", "cartographie"]),
    ]).toEqual(["rubriques", "rubriques", "rubriques"]);
  });

  it("keeps recognized values", () => {
    expect([normalizeExplorerTab("rubriques"), normalizeExplorerTab("cartographie")]).toEqual([
      "rubriques",
      "cartographie",
    ]);
  });
});
