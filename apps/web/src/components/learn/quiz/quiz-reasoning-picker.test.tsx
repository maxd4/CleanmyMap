import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { QuizReasoningPicker } from "./quiz-reasoning-picker";
import type { CognitiveQuizSummary } from "@/lib/learning/cognitive-principles";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const summary: CognitiveQuizSummary = {
  counts: { new: 1, failed: 0, due: 2, mastered: 3 },
  total: 6,
  nextReviewAt: null,
};

describe("QuizReasoningPicker", () => {
  it("filters to available reasoning types and activates the chosen mode", async () => {
    const choose = vi.fn();
    const back = vi.fn();
    const element = <QuizReasoningPicker locale="en" quizSummary={summary} availableReasoningTypes={["terrain", "estimation"]} onSelectReasoningType={choose} onBackToAccessType={back} />;
    const markup = renderToStaticMarkup(element);
    expect(markup).toContain("How does review work?");
    expect(markup).toContain("field situations");
    expect(markup).toContain("estimates");
    expect(markup).not.toContain("misconception");

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(element); });
    const buttons = renderer.root.findAllByType("button");
    await act(() => buttons.find((button) => rendererText(button).includes("Changer de type de quiz"))!.props.onClick());
    expect(back).toHaveBeenCalledOnce();
    const estimate = buttons.find((button) => rendererText(button).includes("estimates"));
    expect(estimate).toBeDefined();
    await act(() => estimate!.props.onClick());
    expect(choose).toHaveBeenCalledWith("estimation");
    act(() => renderer.unmount());
  });

  it("shows all reasoning modes when the caller does not restrict the list", () => {
    const markup = renderToStaticMarkup(<QuizReasoningPicker locale="fr" quizSummary={summary} onSelectReasoningType={() => undefined} />);
    expect(markup).toContain("conséquences indirectes");
    expect(markup).toContain("questions contre-intuitives");
    expect(markup).toContain("cas limites");
    expect(markup).not.toContain("Changer de type de quiz");
  });
});

function rendererText(node: import("react-test-renderer").ReactTestInstance): string {
  return node.children.map((child) => typeof child === "string" ? child : rendererText(child)).join("");
}
