import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SpogomiQuizInspectionDivision } from "@/lib/spogomi/quiz-inspection-service";
import { SpogomiQuizInspectionPanel } from "./spogomi-quiz-inspection-panel";

const divisions: SpogomiQuizInspectionDivision[] = [
  {
    id: "casual-1",
    type: "casual",
    participantQuiz: {
      eventId: "event-1", divisionId: "casual-1", regulationVersion: "casual-r1", quizVersion: "casual-q1", available: true,
      sourceReference: "https://rules.example.test/casual", missing: [],
      questions: [{ id: "safety", prompt: "Quelle consigne de sécurité s’applique ?", critical: true, options: [{ id: "safe", label: "Suivre les instructions publiées." }, { id: "unsafe", label: "Ignorer les instructions." }] }],
    },
    refereeQuiz: null,
  },
  {
    id: "world-1",
    type: "world_cup",
    participantQuiz: {
      eventId: "event-1", divisionId: "world-1", regulationVersion: "world-r2", quizVersion: "world-q2", available: false,
      sourceReference: null, missing: [{ id: "safety", label: "Consignes de sécurité", status: "not_verified", href: "/unsafe-link" }], questions: [],
    },
    refereeQuiz: {
      eventId: "event-1", divisionId: "world-1", regulationVersion: "world-r2", quizVersion: "world-ref-q2", available: false,
      sourceReference: null, missing: [{ id: "categories", label: "Catégories et unités", status: "incomplete", href: "/unsafe-link" }], questions: [],
    },
  },
];

describe("SpogomiQuizInspectionPanel", () => {
  it("shows separate division contracts, redacted answer choices, criteria and contextual guide", () => {
    const markup = renderToStaticMarkup(<SpogomiQuizInspectionPanel eventSlug="paris-2027" divisions={divisions} />);
    expect(markup.match(/data-testid="spogomi-participant-quiz-card"/g)).toHaveLength(2);
    expect(markup.match(/data-testid="spogomi-referee-quiz-card"/g)).toHaveLength(2);
    expect(markup).toContain("casual-r1");
    expect(markup).toContain("world-r2");
    expect(markup).toContain("Source réglementaire");
    expect(markup).toContain("Critique");
    expect(markup).toContain("10 tentatives par heure");
    expect(markup).toContain("au moins 80 % des autres");
    expect(markup).toContain('href="/spogomi/reglements-documents#participants"');
    expect(markup).toContain('href="/spogomi/paris-2027/espace#settings"');
    expect(markup).toContain("Ouvrir les paramètres de l’événement");
    expect(markup).not.toContain("/unsafe-link");
    expect(markup).not.toContain("correctOptionId");
    expect(markup).not.toContain("proofId");
    expect(markup).not.toContain("Vérifier mes réponses");
    expect(markup).not.toContain("Candidater");
  });
});
