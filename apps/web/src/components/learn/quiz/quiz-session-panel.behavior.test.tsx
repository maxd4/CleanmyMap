import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

import { QuizSessionPanel } from "./quiz-session-panel";
import type { QuizQuestion } from "@/lib/learning/quiz/quiz-question-contract";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const question: QuizQuestion = {
  id: "session-quality-recall", type: "multiple-choice", category: "action-terrain", question: "Quel est le premier réflexe ?",
  answer: "Sécuriser la zone", options: ["Sécuriser la zone", "Aller plus vite"], explanation: "La sécurité précède la vitesse.", reasoningType: "terrain",
};

describe("QuizSessionPanel recall actions", () => {
  it("offers mini-challenges and records both levels of successful recall", async () => {
    const onHandleSRSUpdate = vi.fn();
    const onStartMiniChallenge = vi.fn();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<QuizSessionPanel
        locale="fr" question={question} questionIndex={0} totalQuestions={1} currentQuestionState="new"
        currentQuestionReviewDate="Demain" currentQuestionStreak={0} currentQuestionMasteryLevel={0}
        selectedOption="Sécuriser la zone" selectedOptions={[]} showAnswer={true} lastCheckResult={true} score={1}
        showChoices={true} shouldOfferMiniChallenge={true} nextReasoningType="terrain" hasReviewedToday={false}
        onSelectOption={() => undefined} onToggleOption={() => undefined} onCheckAnswer={() => undefined}
        onPreviousQuestion={() => undefined} onNextQuestion={() => undefined} onResetQuiz={() => undefined}
        onStartMiniChallenge={onStartMiniChallenge} onReplayRecommendedMode={() => undefined}
        onHandleSRSUpdate={onHandleSRSUpdate}
      />);
    });
    const buttons = renderer.root.findAllByType("button");
    await act(() => buttons.find((button) => rendererText(button).includes("Lancer le mini-défi"))!.props.onClick());
    await act(() => buttons.find((button) => rendererText(button).includes("Pas évident"))!.props.onClick());
    await act(() => buttons.find((button) => rendererText(button).includes("Réponse immédiate"))!.props.onClick());
    expect(onStartMiniChallenge).toHaveBeenCalledOnce();
    expect(onHandleSRSUpdate.mock.calls).toEqual([[3], [5]]);
    act(() => renderer.unmount());
  });
});

function rendererText(node: import("react-test-renderer").ReactTestInstance): string {
  return node.children.map((child) => typeof child === "string" ? child : rendererText(child)).join("");
}
