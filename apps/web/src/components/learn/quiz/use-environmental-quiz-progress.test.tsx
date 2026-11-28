import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { QUIZ_QUESTIONS } from "@/lib/learning/quiz/quiz-question-bank";
import { useEnvironmentalQuizProgress } from "./use-environmental-quiz-progress";
import type { QuizSessionSummary } from "@/lib/learning/quiz/quiz-session-types";

const { saveProgress, recordMetrics } = vi.hoisted(() => ({
  saveProgress: vi.fn(),
  recordMetrics: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/learning/quiz/quiz-personal-progress", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/learning/quiz/quiz-personal-progress")>();
  return { ...actual, saveQuizPersonalProgress: saveProgress };
});
vi.mock("@/lib/learning/quiz/quiz-pedagogical-metrics-client", () => ({
  recordQuizPedagogicalMetrics: recordMetrics,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const question = QUIZ_QUESTIONS[0];
const summary: QuizSessionSummary = {
  score: 1,
  totalQuestions: 1,
  totalAnswered: 1,
  themesSucceeded: [],
  themesToReview: [],
  frequentErrorTypes: [],
  recommendedMode: null,
  recommendedLearningTarget: null,
  nextReviewTarget: null,
};

function runCompletedSession(isDemoMode: boolean, selectedAccessType: "mixte" | "ecole" | "terrain") {
  const setPersonalProgress = vi.fn();
  const persistedSessionRef = { current: false };
  function Harness() {
    useEnvironmentalQuizProgress({
      personalProgress: null,
      setPersonalProgress,
      isDemoMode,
      selectedAccessType,
      sessionCompleted: true,
      sessionSummary: summary,
      activeSessionQuestions: [question],
      sessionResults: { [question.id]: true },
      sessionErrorCounts: {},
      persistedSessionRef,
    });
    return null;
  }
  let renderer!: ReturnType<typeof create>;
  act(() => { renderer = create(<Harness />); });
  act(() => renderer.unmount());
  return { setPersonalProgress, persistedSessionRef };
}

describe("useEnvironmentalQuizProgress persistence", () => {
  it("persists a completed individual session once", () => {
    saveProgress.mockClear();
    recordMetrics.mockClear();
    const { setPersonalProgress, persistedSessionRef } = runCompletedSession(false, "terrain");
    expect(saveProgress).toHaveBeenCalledOnce();
    expect(recordMetrics).toHaveBeenCalledOnce();
    expect(setPersonalProgress).toHaveBeenCalledOnce();
    expect(persistedSessionRef.current).toBe(true);
  });

  it.each([
    ["school sessions", false, "ecole"],
    ["demo sessions", true, "mixte"],
  ] as const)("does not persist %s", (_label, isDemoMode, selectedAccessType) => {
    saveProgress.mockClear();
    recordMetrics.mockClear();
    const { setPersonalProgress, persistedSessionRef } = runCompletedSession(isDemoMode, selectedAccessType);
    expect(saveProgress).not.toHaveBeenCalled();
    expect(recordMetrics).not.toHaveBeenCalled();
    expect(setPersonalProgress).not.toHaveBeenCalled();
    expect(persistedSessionRef.current).toBe(false);
  });
});
