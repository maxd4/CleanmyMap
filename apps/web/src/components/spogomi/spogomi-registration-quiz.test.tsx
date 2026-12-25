import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpogomiRegistrationQuiz } from "./spogomi-registration-quiz";

describe("SpogomiRegistrationQuiz", () => {
  it("keeps the threshold, retry, motivation and optional experience rules clear", () => {
    const markup = renderToStaticMarkup(<SpogomiRegistrationQuiz eventId="event-1" divisionId="division-1" divisionLabel="Casual" onPassed={() => undefined} />);
    expect(markup).toContain("Quiz obligatoire");
    expect(markup).toContain("réponses critiques toutes correctes et 80 % minimum des autres");
    expect(markup).toContain("Essais illimités");
    expect(markup).toContain("Ni sélection d’équipe, ni évaluation de votre motivation.");
    expect(markup).toContain("Expérience de cleanwalk et commentaire facultatifs, sans effet sur la réussite.");
    expect(markup).toContain("<details");
    expect(markup).not.toContain("<details open");
    expect(markup).toContain("Valeurs sportives SPOGOMI");
    expect(markup).toContain("respect des adversaires, équité, sécurité et respect du règlement.");
  });
});
