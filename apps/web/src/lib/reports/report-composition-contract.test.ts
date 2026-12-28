import { describe, expect, it } from "vitest";
import { selectReportCompositionParts } from "./report-composition-contract";

const chapters = [
  { id: "synthese-executive" },
  { id: "resultats-terrain" },
  { id: "perimetre-rapport" },
  { id: "cartographie-impact" },
  { id: "indicateurs-environnementaux" },
  { id: "communaute-mobilisation" },
  { id: "glossaire-simplifie" },
  { id: "unrecognized-chapter" },
];

describe("shared report composition contract", () => {
  it("keeps core parts and selects optional parts from the effective module state", () => {
    expect(selectReportCompositionParts(chapters, {
      dataAndCartography: false,
      transparencyAndMethods: false,
      rawData: false,
      detailedFiles: false,
    }).map(({ id }) => id)).toEqual([
      "synthese-executive",
      "resultats-terrain",
      "perimetre-rapport",
    ]);
  });

  it("selects every recognized part exactly once when all modules are enabled", () => {
    expect(selectReportCompositionParts(chapters, {
      dataAndCartography: true,
      transparencyAndMethods: true,
      rawData: true,
      detailedFiles: true,
    }).map(({ id }) => id)).toEqual(chapters.slice(0, -1).map(({ id }) => id));
  });
});
