import { describe, expect, it } from "vitest";
import { QUIZ_QUESTION_BANK } from "../../../../data/environmental-quiz-bank.ts";
import { QUIZ_QUESTIONS } from "./quiz-question-bank";
import { auditQuizQuestion } from "./quiz-quality-audit";
import { matchesQuizAccessType } from "./quiz-access-types";
import { getQuizReviewTarget } from "./quiz-review-targets";

const r4Questions = QUIZ_QUESTION_BANK.filter((question) => question.id.startsWith("r4-"));
const normalizedR4Questions = QUIZ_QUESTIONS.filter((question) => question.id.startsWith("r4-"));

describe("R4 scientific learning questions", () => {
  it("adds only the fourteen planned questions with traceable sources and stable ids", () => {
    expect(r4Questions).toHaveLength(14);
    expect(new Set(r4Questions.map((question) => question.id)).size).toBe(14);
    for (const question of r4Questions) {
      expect(question.sourceUrl).toBeTruthy();
      expect(question.sourceLabel).toBeTruthy();
      expect(question.lastCheckedAt).toBe("2026-12-11");
      expect(question.explanation).not.toBe(question.answer);
      expect(question.options).toContain(question.answer);
      expect(question.needsReview).toBeTypeOf("boolean");
      expect(question.options?.indexOf(question.answer as string)).toBeGreaterThan(0);
      expect(auditQuizQuestion(question).errors.map((error) => error.id), question.id).toEqual([]);
    }
  });

  it("keeps all R4 source metadata through normalization into the public structure", () => {
    expect(normalizedR4Questions).toHaveLength(14);
    const rawById = new Map(r4Questions.map((question) => [question.id, question]));
    for (const question of normalizedR4Questions) {
      const raw = rawById.get(question.id)!;
      expect(question.sourceUrl).toBe(raw.sourceUrl);
      expect(question.sourceLabel).toBe(raw.sourceLabel);
      expect(question.needsReview).toBe(raw.needsReview);
      expect(question.structure.source).toMatchObject({
        sourceUrl: raw.sourceUrl,
        sourceLabel: raw.sourceLabel,
        needsReview: raw.needsReview,
      });
    }
  });

  it("makes recycling and AI questions reachable in their existing quiz modes", () => {
    const recyclingQuestions = r4Questions.filter((question) => question.id.startsWith("r4-r"));
    const aiQuestions = r4Questions.filter((question) => question.id.startsWith("r4-a"));
    const scientificQuestions = r4Questions.filter((question) => question.category === "impact-methodologie");
    expect(recyclingQuestions).toHaveLength(9);
    expect(aiQuestions).toHaveLength(5);
    const recyclingCategoryQuestions = recyclingQuestions.filter((question) => question.category === "tri-recyclage");
    expect(recyclingCategoryQuestions.length).toBeGreaterThanOrEqual(7);
    expect(recyclingCategoryQuestions.every((question) => matchesQuizAccessType("tri-securite", question))).toBe(true);
    expect(aiQuestions.every((question) => matchesQuizAccessType("donnees-scientifiques", question))).toBe(true);
    expect(scientificQuestions.every((question) => matchesQuizAccessType("donnees-scientifiques", question))).toBe(true);
    for (const question of r4Questions) {
      expect(["/learn/comprendre", "/learn/sentrainer", "/learn/bonnes-pratiques", "/sections/recycling"], question.id).toContain(
        getQuizReviewTarget(question.category, question.reviewTarget, question.reasoningType).href,
      );
    }
  });

  it("preserves incompatible water indicators and the non-equivalence of tokens and energy", () => {
    const text = r4Questions.map(({ question, answer, explanation }) => `${question} ${answer} ${explanation}`).join(" ").toLowerCase();
    expect(text).toContain("risque potentiel de pollution");
    expect(text).toContain("aucun total net ne se calcule");
    expect(text).toContain("tokens ne mesurent pas l’énergie");
    expect(text).toContain("l’énergie historique totale reste inchangée");
    expect(text).toContain("filière qualifiée");
    expect(text).toContain("non vérifié par une acv indépendante");
  });
});
