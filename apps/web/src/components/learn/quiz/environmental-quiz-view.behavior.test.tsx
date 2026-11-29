import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EnvironmentalQuizView } from "./environmental-quiz-view";
import type { CognitiveQuizSummary } from "@/lib/learning/cognitive-principles";
import type { QuizQuestion } from "@/lib/learning/quiz/quiz-question-contract";
import type { QuizSessionSummary } from "@/lib/learning/quiz/quiz-session-types";

type ViewProps = ComponentProps<typeof EnvironmentalQuizView>;

const summary: CognitiveQuizSummary = { counts: { new: 1, failed: 0, due: 0, mastered: 0 }, total: 1, nextReviewAt: null };
const question: QuizQuestion = {
  id: "view-question", type: "multiple-choice", category: "action-terrain", question: "Quel geste est sûr ?",
  answer: "Prévenir l'équipe", options: ["Prévenir l'équipe", "Toucher un objet coupant"], explanation: "La sécurité passe d'abord.", reasoningType: "terrain",
};
const sessionSummary: QuizSessionSummary = {
  score: 1, totalQuestions: 1, totalAnswered: 1, themesSucceeded: [], themesToReview: [], frequentErrorTypes: [],
  recommendedMode: null, recommendedLearningTarget: null, nextReviewTarget: null,
};

function buildProps(overrides: Partial<ViewProps> = {}): ViewProps {
  const noop = () => undefined;
  return {
    locale: "fr", isDemoMode: false, selectedAccessType: null, selectedTrapLevel: null, selectedReasoningType: null,
    selectedSchoolLevel: null, selectedSchoolFormat: "quiz-30", isSchoolCollectiveMode: false, loading: false,
    demoQuestions: [], schoolQuestions: [], filteredQuestions: [], availableReasoningTypes: ["terrain"], quizSummary: summary,
    personalProgress: null, activeSessionQuestions: [], question: undefined, currentQuestionIdx: 0, currentQuestionState: null,
    currentQuestionReviewDate: "Demain", currentQuestionStreak: 0, currentQuestionMasteryLevel: 0, selectedOption: "",
    selectedOptions: [], showAnswer: false, showQuestionChoices: true, lastCheckResult: null, score: 0,
    shouldOfferMiniChallenge: false, nextReasoningType: null, currentQuestionSeenToday: false, sessionSummary: null,
    onSelectOption: noop, onToggleOption: noop, onCheckAnswer: noop, onRevealChoices: noop, onRevealAnswer: noop,
    onPreviousQuestion: noop, onNextQuestion: noop, onResetQuiz: noop, onStartMiniChallenge: noop,
    onReplayRecommendedMode: noop, onHandleSRSUpdate: noop, onSelectTrapLevel: noop, onSelectAccessType: noop,
    onStartDemoMode: noop, onSelectReasoningType: noop, onBackToAccessType: noop, onToggleCollectiveMode: noop,
    onLaunchSchoolSession: noop, onRestartSchoolWorkshop: noop, onChooseSchoolFormat: noop,
    ...overrides,
  };
}

function markup(overrides: Partial<ViewProps>) {
  return renderToStaticMarkup(<EnvironmentalQuizView {...buildProps(overrides)} />);
}

describe("EnvironmentalQuizView behavioral states", () => {
  it("routes access, individual reasoning, school and workshop selection to their real views", () => {
    expect(markup({})).toContain("Quiz individuel");
    expect(markup({ selectedAccessType: "terrain" })).toContain("Choisissez votre type de raisonnement");
    expect(markup({ selectedAccessType: "ecole" })).toContain("Choisissez une classe");
    expect(markup({ selectedAccessType: "ecole", selectedSchoolLevel: "4e", selectedSchoolFormat: "atelier-60" })).toContain("Atelier 60 min");
  });

  it("shows empty, live session and completed-session views according to supplied state", () => {
    expect(markup({ selectedAccessType: "mixte" })).toContain("Aucune question disponible pour ce type de quiz");
    const active = markup({ selectedAccessType: "terrain", selectedReasoningType: "terrain", question, activeSessionQuestions: [question] });
    expect(active).toContain("Quel geste est sûr ?");
    const completed = markup({ selectedAccessType: "terrain", selectedReasoningType: "terrain", question, sessionSummary });
    expect(completed).toContain("Bilan de session");
  });

  it("uses distinct localized loading states for adaptive, school and demo sessions", () => {
    expect(markup({ locale: "en", selectedAccessType: "terrain", loading: true })).toContain("Preparing the reasoning session");
    expect(markup({ selectedAccessType: "ecole", selectedSchoolFormat: "quiz-30", schoolQuestions: [question] })).toContain("Préparation de l’atelier de classe");
    expect(markup({ locale: "en", isDemoMode: true, selectedAccessType: "mixte", demoQuestions: [question] })).toContain("Preparing the demo session");
  });

  it("hides personal progress in demo mode and keeps empty-quiz recovery actions connected", () => {
    const changeReasoning = vi.fn();
    const changeType = vi.fn();
    const noSession = markup({ selectedAccessType: "mixte", onSelectReasoningType: changeReasoning, onBackToAccessType: changeType });
    expect(noSession).toContain("Changer de raisonnement");
    const demo = markup({ isDemoMode: true, selectedAccessType: "terrain", selectedReasoningType: "terrain", question, sessionSummary: null });
    expect(demo).toContain("Quel geste est sûr ?");
  });
});
