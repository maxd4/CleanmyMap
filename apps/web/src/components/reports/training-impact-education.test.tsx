import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrainingImpactEducation } from "./training-impact-education";

describe("TrainingImpactEducation", () => {
  it("renders sourced public evidence, hypothetical scenarios, and accessible navigation without private data", () => {
    const markup = renderToStaticMarkup(<TrainingImpactEducation />);
    expect(markup).toContain("Comprendre les modèles");
    expect(markup).toContain("433 195");
    expect(markup).toContain("peak_capacity_estimate");
    expect(markup).toContain("1 200 kWh fictifs");
    expect(markup).toContain("40000 jours pour une personne seule");
    expect(markup).toContain("400 tâches");
    expect(markup).toContain("Annotation et modération");
    expect(markup).toContain('href="/methodologie"');
    expect(markup).toContain('href="/learn/comprendre"');
    expect(markup).toContain('rel="noreferrer"');
    expect(markup).toContain("ne s&#x27;ajoutent pas à votre bilan");
    expect(markup).not.toContain("localStorage");
    expect(markup).not.toContain("userId");
  });
});
