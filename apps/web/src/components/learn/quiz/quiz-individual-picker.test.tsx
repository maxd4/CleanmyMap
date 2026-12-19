import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { QuizIndividualPicker } from "./quiz-individual-picker";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("QuizIndividualPicker", () => {
  it("exposes the mixed quiz, theme choices and localized controls", async () => {
    const chooseTrap = vi.fn();
    const chooseMode = vi.fn();
    for (const [locale, expected] of [["fr", "Lancer le quiz mixte"], ["en", "Start mixed quiz"]] as const) {
      const markup = renderToStaticMarkup(<QuizIndividualPicker locale={locale} selectedTrapLevel={null} onSelectTrapLevel={chooseTrap} onSelectAccessType={chooseMode} />);
      expect(markup).toContain(expected);
      expect(markup).toContain(locale === "fr" ? "Choisir un quiz" : "Choose a quiz");
      expect(markup).toContain(locale === "fr" ? "Niveau de piégeage" : "Trap level");
    }
    const element = <QuizIndividualPicker locale="fr" selectedTrapLevel={null} onSelectTrapLevel={chooseTrap} onSelectAccessType={chooseMode} />;
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(element); });
    const buttons = renderer.root.findAllByType("button");
    await act(() => buttons.find((button) => rendererText(button).includes("Lancer le quiz mixte"))!.props.onClick());
    expect(chooseMode).toHaveBeenCalledWith("mixte");
    await act(() => buttons.find((button) => rendererText(button).includes("Fort"))!.props.onClick());
    expect(chooseTrap).toHaveBeenCalledWith("high");
    act(() => renderer.unmount());
  });
});

function rendererText(node: import("react-test-renderer").ReactTestInstance): string {
  return node.children.map((child) => typeof child === "string" ? child : rendererText(child)).join("");
}
