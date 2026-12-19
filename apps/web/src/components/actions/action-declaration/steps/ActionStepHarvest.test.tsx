import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createInitialFormState } from "../payload";
import { ActionStepHarvest } from "./ActionStepHarvest";

function renderHarvest(mode: "essentials" | "collection" | "details") {
  const form = createInitialFormState("Aperçu local", "action");
  return renderToStaticMarkup(<ActionStepHarvest mode={mode} form={form}
    updateField={() => undefined} updateFields={() => undefined} recordType="action"
    photoAssets={[]} visionEstimate={null} visionStatus="idle" photoError={null}
    estimatedWasteKgInterval={null} onPhotoUpload={() => undefined}
    onPhotoReplace={() => undefined} onRemovePhoto={() => undefined}
    onClearPhotos={() => undefined} validationIssues={[]} />);
}

describe("ActionStepHarvest", () => {
  it("keeps preliminary measurement choices in the essentials step", () => {
    const html = renderHarvest("essentials");
    expect(html).toContain("Méthode de mesure");
    expect(html).toContain('id="harvest-megots-condition"');
    expect(html).not.toContain('id="harvest-waste-recyclables-kg"');
  });

  it.each(["collection", "details"] as const)("shows independent collection results in %s", mode => {
    const html = renderHarvest(mode);
    expect(html).toContain("md:grid-cols-2");
    expect(html).toContain('id="harvest-waste-recyclables-kg"');
    expect(html).toContain('id="harvest-waste-glass-kg"');
    expect(html).toContain('id="harvest-waste-household-kg"');
    expect(html).toContain("readOnly");
    expect(html).toContain("Ajouter un lot");
    expect(html).toContain("Orientation des déchets");
    expect(html).toContain("Orientation des mégots");
    expect(html.indexOf("Ajouter un lot")).toBeLessThan(html.indexOf("Orientation des mégots"));
  });
});
