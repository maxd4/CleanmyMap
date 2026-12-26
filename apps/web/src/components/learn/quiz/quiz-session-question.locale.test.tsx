import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { QuizQuestion } from "@/lib/learning/quiz/quiz-question-contract";
import { QuizSessionQuestion } from "./quiz-session-question";

const question: QuizQuestion = {
  id: "locale-check",
  type: "multiple-choice",
  category: "action-terrain",
  question: "Which action is safer?",
  answer: "Secure the area",
  options: ["Secure the area", "Move faster"],
  explanation: "Safety comes first.",
  reasoningType: "terrain",
};

function renderQuestion(locale: "en" | "fr"): string {
  const props: ComponentProps<typeof QuizSessionQuestion> = {
    locale,
    isSchoolMode: true,
    isCollectiveMode: true,
    showChoices: true,
    question,
    questionIndex: 0,
    totalQuestions: 1,
    currentQuestionState: null,
    currentQuestionReviewDate: "",
    selectedOption: "",
    selectedOptions: [],
    showAnswer: false,
    questionFormatLabel: "Quiz",
    displayOptions: question.options ?? [],
    canonicalOptions: question.options ?? [],
    sourceIsExternal: false,
    collectiveRevealLabel: "Reveal",
    shouldHideChoices: false,
    onSelectOption: () => undefined,
    onToggleOption: () => undefined,
    onCheckAnswer: () => undefined,
  };

  return renderToStaticMarkup(<QuizSessionQuestion {...props} />);
}

describe("QuizSessionQuestion locale copy", () => {
  it("renders the collective prompt in French and English", () => {
    expect(renderQuestion("fr")).toContain("Laissez d’abord la classe réfléchir");
    expect(renderQuestion("en")).toContain("Let the class think first");
  });
});
