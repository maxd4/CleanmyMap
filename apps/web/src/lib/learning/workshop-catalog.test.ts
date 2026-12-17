import { describe, expect, it } from "vitest";
import { WORKSHOP_CATALOG } from "./workshop-catalog";

describe("workshop catalogue", () => {
  it("uses the twenty stable editorial IDs without a separate EcoBac entry", () => {
    expect(WORKSHOP_CATALOG.map((item) => item.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, "0")),
    );
    expect(WORKSHOP_CATALOG.find((item) => item.id === "04")?.principle).toContain("ÉcoBac");
    expect(WORKSHOP_CATALOG.every((item) => item.title && item.audience && item.principle)).toBe(true);
    expect(WORKSHOP_CATALOG.map((item) => item.title).join(" ")).not.toMatch(/Mottainai|Kokedama/i);
  });

  it("qualifies the four untested target durations and only one conditional digital concept", () => {
    expect(WORKSHOP_CATALOG.flatMap((item) => item.digitalSupport.status === "planned" ? [[item.id, item.digitalSupport.targetMinutes]] : [])).toEqual([
      ["03", 10], ["04", 31], ["07", 14], ["11", 14],
    ]);
    expect(WORKSHOP_CATALOG.filter((item) => item.digitalSupport.status === "conditional").map((item) => item.id)).toEqual(["12"]);
    expect(WORKSHOP_CATALOG.filter((item) => item.status === "in_preparation").map((item) => item.id)).toEqual(["16", "17", "18", "19", "20"]);
    expect(WORKSHOP_CATALOG.find((item) => item.id === "19")?.principle).toContain("Partenariat non confirmé");
  });
});
