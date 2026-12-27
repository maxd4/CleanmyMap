import { describe, expect, it } from "vitest";
import { parseSpogomiRegistrationQuizDefinition, parseSpogomiRegistrationQuizEvaluation } from "./registration-quiz";

const definition = {
  eventId: "event-1",
  divisionId: "division-1",
  regulationVersion: "casual-v1",
  quizVersion: "quiz-v1",
  available: true,
  sourceReference: "reglement:casual-v1",
  missing: [],
  questions: [{ id: "schedule", prompt: "Horaires ?", critical: true, options: [{ id: "official", label: "09:00" }, { id: "other", label: "12:00" }] }],
};

describe("SPOGOMI registration quiz contract", () => {
  it("keeps the public definition free of server answer keys", () => {
    expect(parseSpogomiRegistrationQuizDefinition(definition)).toEqual(definition);
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, questions: [{ ...definition.questions[0], correctOptionId: "official" }] })).toEqual(expect.objectContaining({ questions: expect.arrayContaining([expect.objectContaining({ id: "schedule" })]) }));
  });

  it("accepts stable generic option identifiers without inferring a correction", () => {
    const rotated = { ...definition, questions: [{ ...definition.questions[0], options: [{ id: "choice_a", label: "12:00" }, { id: "choice_b", label: "09:00" }] }] };
    expect(parseSpogomiRegistrationQuizDefinition(rotated)?.questions[0]?.options.map((option) => option.id)).toEqual(["choice_a", "choice_b"]);
    expect(parseSpogomiRegistrationQuizDefinition(rotated)).not.toHaveProperty("questions.0.correctOptionId");
  });

  it("accepts a missing-information projection without inventing questions", () => {
    const parsed = parseSpogomiRegistrationQuizDefinition({ ...definition, available: false, questions: [], missing: [{ id: "safety", label: "Sécurité", status: "not_verified", href: "#safety" }] });
    expect(parsed).toMatchObject({ available: false, questions: [], missing: [{ id: "safety", status: "not_verified" }] });
  });

  it("rejects malformed definitions and evaluations", () => {
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, quizVersion: 4 })).toBeNull();
    expect(parseSpogomiRegistrationQuizEvaluation({ passed: true })).toBeNull();
  });

  it("rejects malformed nested options, missing information and evaluation errors", () => {
    expect(parseSpogomiRegistrationQuizDefinition(null)).toBeNull();
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, sourceReference: 42 })).toBeNull();
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, missing: [{ id: "x", label: "X", status: "unknown", href: "#x" }] })).toBeNull();
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, missing: [{ id: "x", label: "X", status: "incomplete", href: "#x", detail: "À compléter" }] })?.missing[0]?.detail).toBe("À compléter");
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, questions: [{ id: "q", prompt: "Question", critical: true, options: [{ id: "a", label: "A" }] }] })).toBeNull();
    expect(parseSpogomiRegistrationQuizDefinition({ ...definition, questions: [{ id: "q", prompt: "Question", critical: true, options: [{ id: "a", label: "A" }, null] }] })).toBeNull();
    expect(parseSpogomiRegistrationQuizEvaluation({ passed: true, quizVersion: "v", score: 1, totalQuestions: 1, criticalCorrect: 1, criticalTotal: 1, otherCorrect: 0, otherTotal: 0, proofId: null, errors: [{ questionId: "q", explanation: "Réponse attendue" }] })?.errors).toEqual([{ questionId: "q", explanation: "Réponse attendue" }]);
    expect(parseSpogomiRegistrationQuizEvaluation({ passed: true, quizVersion: "v", score: 1, totalQuestions: 1, criticalCorrect: 1, criticalTotal: 1, otherCorrect: 0, otherTotal: 0, proofId: null, errors: [null] })).toBeNull();
  });
});
