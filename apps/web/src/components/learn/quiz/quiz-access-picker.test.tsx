import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { QuizAccessPicker } from "./quiz-access-picker";
import { rendererText } from "@/__tests__/support/action-behavior-test-helpers";
import type { QuizPersonalProgressSnapshot } from "@/lib/learning/quiz/quiz-personal-progress";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const dynamicState = vi.hoisted(() => ({ loader: null as (() => Promise<unknown>) | null, loading: null as unknown }));
vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>, options: { loading?: unknown }) => {
    dynamicState.loader = loader;
    dynamicState.loading = options.loading ?? null;
    return (props: { density?: string }) => <div data-testid="progress-overview" data-density={props.density} />;
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

const callbacks = () => ({ onSelectTrapLevel: vi.fn(), onSelectAccessType: vi.fn(), onStartDemoMode: vi.fn() });
const currentProgress: QuizPersonalProgressSnapshot = {
  modeStats: [],
  modeLevels: [{ id: "terrain", label: "Terrain", sessions: 2, correctAnswers: 6, totalQuestions: 8, accuracy: 0.75, lastPlayedAt: "2026-11-28T10:00:00Z", level: 2, levelLabel: "Bronze", detail: "Progression calculée", nextLabel: "Argent", nextSessions: 1 }],
  masteredSkills: [],
  skillsToReview: [],
  errorStats: [],
  reviewTargets: [],
  progressSignals: [],
  badges: [],
  recommendedMode: null,
};

describe("QuizAccessPicker", () => {
  it("renders the four access tabs and a compact individual quiz on entry", () => {
    const markup = renderToStaticMarkup(<QuizAccessPicker locale="fr" selectedTrapLevel={null} {...callbacks()} />);
    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(markup).toContain("Quiz individuel");
    expect(markup).toContain("Ma progression");
    expect(markup).toContain("Mode École");
    expect(markup).toContain("Démo rapide");
    expect(markup).toContain("Terrain");
    expect(markup).toContain("Niveau de piégeage");
    expect(markup).not.toContain("Aucune session terminée sur ce mode");
  });

  it("provides four translated tabs with one roving keyboard tab stop", () => {
    for (const [locale, labels] of [
      ["fr", ["Quiz individuel", "Ma progression", "Mode École", "Démo rapide"]],
      ["en", ["Individual quiz", "My progress", "School mode", "Quick demo"]],
    ] as const) {
      const markup = renderToStaticMarkup(<QuizAccessPicker locale={locale} selectedTrapLevel={null} {...callbacks()} />);
      expect(markup.match(/role="tab"/g)).toHaveLength(4);
      expect(markup.match(/role="tab"[^>]*tabindex="0"/g)).toHaveLength(1);
      for (const label of labels) expect(markup).toContain(label);
    }
  });

  it("shows a level only when it comes from an actual personal progress snapshot", () => {
    const observed = renderToStaticMarkup(<QuizAccessPicker locale="fr" selectedTrapLevel={null} personalProgress={currentProgress} {...callbacks()} />);
    const absent = renderToStaticMarkup(<QuizAccessPicker locale="fr" selectedTrapLevel={null} {...callbacks()} />);
    expect(observed).toContain("Niveau actuel : 2 · Bronze");
    expect(absent).not.toContain("Niveau actuel :");
    expect(observed).not.toContain("12 questions");
  });

  it("switches panels, preserves the selected trap prop and delegates existing actions", async () => {
    const actions = callbacks();
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<QuizAccessPicker locale="fr" selectedTrapLevel="high" {...actions} />); });
    const selectTab = (index: number) => act(() => renderer.root.findAllByProps({ role: "tab" })[index].props.onClick());
    expect(renderer.root.findAllByProps({ "aria-pressed": true })).toHaveLength(1);
    const focus = vi.fn();
    vi.stubGlobal("document", { getElementById: vi.fn(() => ({ focus })) });
    const schoolTab = renderer.root.findAllByProps({ role: "tab" })[2];
    const preventDefault = vi.fn();
    await act(() => schoolTab.props.onKeyDown({ key: "ArrowRight", preventDefault }));
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    expect(renderer.root.findAllByProps({ role: "tab" }).map((tab) => tab.props["aria-selected"])).toEqual([false, false, false, true]);
    await act(() => renderer.root.findAllByProps({ role: "tab" })[3].props.onKeyDown({ key: "End", preventDefault }));
    expect(renderer.root.findAllByProps({ role: "tab" })[3].props["aria-selected"]).toBe(true);
    await selectTab(1);
    expect(rendererText(renderer)).toContain("Aucune session individuelle terminée");
    await selectTab(2);
    const school = renderer.root.findAllByType("button").find((button) => rendererTextFromButton(button).includes("Lancer le mode École"));
    expect(school).toBeDefined();
    await act(() => school!.props.onClick({ preventDefault() {}, stopPropagation() {} }));
    expect(actions.onSelectAccessType).toHaveBeenCalledWith("ecole");
    await selectTab(3);
    const demo = renderer.root.findAllByType("button").find((button) => rendererTextFromButton(button).includes("Lancer la démo"));
    expect(demo).toBeDefined();
    await act(() => demo!.props.onClick({ preventDefault() {}, stopPropagation() {} }));
    expect(actions.onStartDemoMode).toHaveBeenCalledTimes(1);
    await selectTab(0);
    expect(renderer.root.findAllByProps({ "aria-pressed": true })).toHaveLength(1);
    act(() => renderer.unmount());
    vi.unstubAllGlobals();
  });

  it("renders the full personal progress panel only when a real snapshot is supplied", async () => {
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<QuizAccessPicker locale="en" selectedTrapLevel="medium" personalProgress={currentProgress} {...callbacks()} />); });
    const progressTab = renderer.root.findAllByProps({ role: "tab" })[1];
    await act(() => progressTab.props.onClick());
    const progress = renderer.root.findByProps({ "data-testid": "progress-overview" });
    expect(progress.props["data-density"]).toBe("full");
    expect(dynamicState.loading).toBeTypeOf("function");
    expect(dynamicState.loader).toBeTypeOf("function");
    await expect(dynamicState.loader!()).resolves.toBeTruthy();
    act(() => renderer.unmount());
  });

  it("supports every roving-tab key and forwards individual theme and trap choices", async () => {
    const actions = callbacks();
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<QuizAccessPicker locale="fr" selectedTrapLevel={null} {...actions} />); });
    const focus = vi.fn();
    vi.stubGlobal("document", { getElementById: vi.fn(() => ({ focus })) });
    const handled = vi.fn();
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "End", "Home"]) {
      await act(() => renderer.root.findAllByProps({ role: "tab" })[0].props.onKeyDown({ key, preventDefault: handled }));
    }
    const ignored = vi.fn();
    await act(() => renderer.root.findAllByProps({ role: "tab" })[0].props.onKeyDown({ key: "Escape", preventDefault: ignored }));
    expect(handled).toHaveBeenCalledTimes(6);
    expect(ignored).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledTimes(6);

    const high = renderer.root.findAllByType("button").find((button) => rendererTextFromButton(button) === "Fort");
    await act(() => high!.props.onClick());
    expect(actions.onSelectTrapLevel).toHaveBeenCalledWith("high");
    const mixed = renderer.root.findAllByType("button").find((button) => rendererTextFromButton(button).includes("Lancer le quiz mixte"));
    await act(() => mixed!.props.onClick());
    expect(actions.onSelectAccessType).toHaveBeenCalledWith("mixte");
    act(() => renderer.unmount());
    vi.unstubAllGlobals();
  });
});

function rendererTextFromButton(node: import("react-test-renderer").ReactTestInstance): string {
  return node.children.map((child) => typeof child === "string" ? child : rendererTextFromButton(child)).join("");
}
