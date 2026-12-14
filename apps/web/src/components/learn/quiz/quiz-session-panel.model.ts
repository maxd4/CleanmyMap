import type {
  CognitiveQuizStateId,
  SupportedLocale,
} from "@/lib/learning/cognitive-principles";
import { getQuizStateLabel } from "@/lib/learning/cognitive-principles";
import {
  buildQuizErrorGrid,
  getQuizErrorFollowUp,
  type QuizErrorFollowUp,
  type QuizErrorTypeId,
} from "@/lib/learning/quiz/quiz-error-grid";
import type { QuizQuestion } from "@/lib/learning/quiz/quiz-question-contract";
import type { QuizReasoningType } from "@/lib/learning/quiz/quiz-reasoning-types";
import {
  getQuizReviewFollowUp,
  getQuizReviewTarget,
  type QuizReviewFollowUp,
  type QuizReviewTarget,
} from "@/lib/learning/quiz/quiz-review-targets";
import {
  getQuizLocalizedTextFallback,
  getQuizLocalizedTextListFallback,
  getQuizUiCopy,
} from "@/lib/learning/quiz/quiz-i18n";

export const STATE_TONES: Record<CognitiveQuizStateId, "cyan" | "amber" | "violet" | "emerald"> = {
  new: "cyan",
  failed: "amber",
  due: "violet",
  mastered: "emerald",
};

export function getQuestionFormatLabel(type: QuizQuestion["type"]) {
  if (type === "flashcard") {
    return "Flashcard";
  }
  if (type === "true-false") {
    return "Vrai / Faux";
  }
  if (type === "multiple-select") {
    return "Cases à cocher";
  }
  return "Choix Multiple";
}

function getResolvedReviewTarget(question: QuizQuestion): QuizReviewTarget {
  return (
    question.reviewTarget ??
    getQuizReviewTarget(question.category, question.review, question.reasoningType)
  );
}

function getResolvedErrorType(question: QuizQuestion): QuizErrorTypeId {
  return question.errorType ?? buildQuizErrorGrid(question).errorType;
}

export function getAnswerFeedbackTitle(
  question: QuizQuestion,
  lastCheckResult: boolean | null,
  locale: SupportedLocale = "fr",
): string {
  return question.type === "flashcard"
    ? Array.isArray(question.answer)
      ? question.answer.join(", ")
      : question.answer
    : lastCheckResult === true
      ? question.type === "multiple-select"
        ? getQuizUiCopy(locale, "session.answer.combination")
        : getQuizUiCopy(locale, "session.answer.correct")
      : lastCheckResult === false
        ? getQuizUiCopy(locale, "session.answer.incorrect")
        : getQuizUiCopy(locale, "session.answer.expected");
}

export function getAnswerFeedbackBody(
  question: QuizQuestion,
  lastCheckResult: boolean | null,
  locale: SupportedLocale = "fr",
): string {
  return question.type === "flashcard"
    ? getQuizUiCopy(locale, "session.flashcardExpectedBody")
    : lastCheckResult === true
      ? getQuizLocalizedTextFallback(locale, question.localized?.feedbackCorrect, question.feedbackCorrect ?? getQuizUiCopy(locale, "session.feedback.correctFallback"))
      : question.type === "multiple-select"
        ? getQuizLocalizedTextFallback(locale, question.localized?.feedbackWrong, question.feedbackWrong ?? getQuizUiCopy(locale, "session.feedback.wrongMultipleFallback"))
        : getQuizLocalizedTextFallback(locale, question.localized?.feedbackWrong, question.feedbackWrong ?? getQuizUiCopy(locale, "session.feedback.wrongFallback"));
}

function getAnswerLabel(options: readonly string[]): string {
  return options.join(", ");
}

export type QuizSessionPanelModelInput = {
  locale: SupportedLocale;
  question: QuizQuestion;
  questionIndex: number;
  selectedOption?: string;
  selectedOptions: readonly string[];
  showAnswer: boolean;
  showChoices: boolean;
  isSchoolMode: boolean;
  isCollectiveMode: boolean;
  lastCheckResult: boolean | null;
  nextReasoningType: QuizReasoningType | null;
};

export type QuizSessionPanelModel = {
  nextReasoningTypeLabel: QuizReasoningType | null;
  questionFormatLabel: string;
  reviewTarget: QuizReviewTarget;
  reviewTargetFollowUp: QuizReviewFollowUp;
  resolvedErrorType: QuizErrorTypeId;
  errorTargetFollowUp: QuizErrorFollowUp;
  progressValue: number;
  answerFeedbackTitle: string;
  answerFeedbackBody: string;
  selectedOptionsLabel: string;
  correctOptionsLabel: string;
  displayOptions: readonly string[];
  canonicalOptions: readonly string[];
  sourceIsExternal: boolean;
  collectiveRevealLabel: string;
  shouldHideChoices: boolean;
};

export function buildQuizSessionPanelModel({
  locale,
  question,
  questionIndex,
  selectedOption,
  selectedOptions,
  showAnswer,
  showChoices,
  isSchoolMode,
  isCollectiveMode,
  lastCheckResult,
  nextReasoningType,
}: QuizSessionPanelModelInput): QuizSessionPanelModel {
  const reviewTarget = getResolvedReviewTarget(question);
  const resolvedErrorType = getResolvedErrorType(question);
  const selectedCanonicalOptions = question.type === "multiple-select"
    ? selectedOptions
    : selectedOption ? [selectedOption] : [];

  return {
    nextReasoningTypeLabel: nextReasoningType,
    questionFormatLabel: getQuestionFormatLabel(question.type),
    reviewTarget,
    reviewTargetFollowUp: getQuizReviewFollowUp(reviewTarget),
    resolvedErrorType,
    errorTargetFollowUp: getQuizErrorFollowUp(resolvedErrorType),
    progressValue: questionIndex + 1,
    answerFeedbackTitle: getAnswerFeedbackTitle(question, lastCheckResult, locale),
    answerFeedbackBody: getAnswerFeedbackBody(question, lastCheckResult, locale),
    selectedOptionsLabel: getAnswerLabel(selectedCanonicalOptions.map((option) => {
      const index = question.options?.indexOf(option) ?? -1;
      return index >= 0 ? getQuizLocalizedTextListFallback(locale, question.localized?.options, question.options ?? [])[index] : option;
    })),
    correctOptionsLabel: getAnswerLabel((Array.isArray(question.answer) ? question.answer : [question.answer]).map((answer) => {
      const index = question.options?.indexOf(answer) ?? -1;
      return index >= 0 ? getQuizLocalizedTextListFallback(locale, question.localized?.options, question.options ?? [])[index] : answer;
    })),
    displayOptions: getQuizLocalizedTextListFallback(
      locale,
      question.localized?.options,
      question.options ?? [],
    ),
    canonicalOptions: question.options ?? [],
    sourceIsExternal: Boolean(question.sourceUrl?.startsWith("http")),
    collectiveRevealLabel:
      isSchoolMode && isCollectiveMode
        ? getQuizUiCopy(locale, "session.school.revealAnswer")
        : getQuizUiCopy(locale, "session.checkAnswer"),
    shouldHideChoices: isSchoolMode && isCollectiveMode && !showChoices && !showAnswer,
  };
}

export { getQuizStateLabel };
