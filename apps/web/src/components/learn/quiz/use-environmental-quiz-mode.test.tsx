import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { useEnvironmentalQuizMode } from "./use-environmental-quiz-mode";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("quiz access mode", () => {
  it("keeps the trap level for individual sessions and clears it for school and demo", () => {
    let mode!: ReturnType<typeof useEnvironmentalQuizMode>;
    function Harness() {
      mode = useEnvironmentalQuizMode({ initialAccessType: null, initialDemoMode: false, initialSchoolLevel: null, initialSchoolFormat: null, initialCollectiveMode: true });
      return null;
    }
    let renderer!: ReactTestRenderer;
    const reset = vi.fn();
    act(() => { renderer = create(<Harness />); });
    act(() => mode.handleSelectTrapLevel("high", reset));
    act(() => mode.handleSelectAccessType("terrain", reset));
    expect(mode.selectedTrapLevel).toBe("high");
    act(() => mode.handleSelectAccessType("mixte", reset));
    expect(mode.selectedTrapLevel).toBe("high");
    act(() => mode.handleSelectAccessType("ecole", reset));
    expect(mode.selectedTrapLevel).toBeNull();
    act(() => mode.handleSelectTrapLevel("low", reset));
    act(() => mode.startDemoSession(reset));
    expect(mode.selectedTrapLevel).toBeNull();
    expect(mode.isDemoMode).toBe(true);
    act(() => renderer.unmount());
  });

  it("resets, launches school formats, toggles collective mode and replays only an available recommendation", () => {
    let mode!: ReturnType<typeof useEnvironmentalQuizMode>;
    function Harness() {
      mode = useEnvironmentalQuizMode({ initialAccessType: "mixte", initialDemoMode: false, initialSchoolLevel: null, initialSchoolFormat: null, initialCollectiveMode: true });
      return null;
    }
    let renderer!: ReactTestRenderer;
    const reset = vi.fn();
    const sequenceReset = vi.fn();
    const replaceState = vi.fn();
    vi.stubGlobal("window", { location: { search: "?keep=1", pathname: "/learn/s-entrainer" }, history: { replaceState } });
    act(() => { renderer = create(<Harness />); });
    act(() => mode.handleSelectTrapLevel(null, reset));
    act(() => mode.startMiniChallenge(null, sequenceReset));
    act(() => mode.startMiniChallenge("terrain", sequenceReset));
    expect(sequenceReset).not.toHaveBeenCalled();
    act(() => mode.handleSelectAccessType("terrain", reset));
    act(() => mode.startMiniChallenge("estimation", sequenceReset));
    expect(sequenceReset).toHaveBeenCalledOnce();
    act(() => mode.handleLaunchSchoolSession("4e", "atelier-60", reset));
    expect(replaceState).toHaveBeenCalledWith(null, "", "/learn/s-entrainer?keep=1&mode=ecole&level=4e&format=atelier-60");
    expect(mode.selectedSchoolLevel).toBe("4e");
    expect(mode.selectedSchoolFormat).toBe("atelier-60");
    act(() => mode.chooseSchoolFormat(reset));
    expect(mode.selectedSchoolLevel).toBeNull();
    expect(mode.selectedSchoolFormat).toBe("quiz-30");
    act(() => mode.restartSchoolWorkshop());
    expect(mode.selectedSchoolFormat).toBe("atelier-60");
    act(() => mode.toggleCollectiveMode());
    expect(mode.isSchoolCollectiveMode).toBe(false);
    reset.mockClear();
    act(() => mode.replayRecommendedMode(null, reset));
    expect(reset).toHaveBeenCalledTimes(0);
    act(() => mode.replayRecommendedMode({
      score: 1, totalQuestions: 1, totalAnswered: 1, themesSucceeded: [], themesToReview: [], frequentErrorTypes: [],
      recommendedMode: { id: "terrain", label: "Terrain", reason: "À reprendre" }, recommendedLearningTarget: null, nextReviewTarget: null,
    }, reset));
    expect(reset).toHaveBeenCalledOnce();
    expect(mode.selectedAccessType).toBe("terrain");
    act(() => mode.resetMode(reset));
    expect(mode.selectedAccessType).toBeNull();
    expect(mode.isDemoMode).toBe(false);
    act(() => renderer.unmount());
    vi.unstubAllGlobals();
  });
});
