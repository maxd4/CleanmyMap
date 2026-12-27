/** @vitest-environment jsdom */

import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpogomiCountdown } from "./spogomi-countdown";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis }); });

describe("SpogomiCountdown component", () => {
  it("renders unknown and invalid editorial dates without starting a timer", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2030-01-02T03:04:05.000Z"));
    const setInterval = vi.fn(() => 1);
    vi.stubGlobal("window", { setInterval, clearInterval: vi.fn() });
    let unknown!: ReturnType<typeof create>;
    act(() => { unknown = create(<SpogomiCountdown startsAt={null} />); });
    expect(JSON.stringify(unknown.toJSON())).toContain("Date et heure à confirmer");
    act(() => { unknown.unmount(); });
    let invalid!: ReturnType<typeof create>;
    act(() => { invalid = create(<SpogomiCountdown startsAt="pas-une-date" />); });
    expect(JSON.stringify(invalid.toJSON())).toContain("Date indisponible");
    expect(setInterval).not.toHaveBeenCalled();
    act(() => { invalid.unmount(); });
  });

  it("counts down in the live region and clears its timer at the start instant", () => {
    let now = Date.parse("2030-01-02T03:04:05.000Z");
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let tick: (() => void) | undefined;
    const clearInterval = vi.fn();
    vi.stubGlobal("window", { setInterval: vi.fn((callback: () => void) => { tick = callback; return 42; }), clearInterval });
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiCountdown startsAt="2030-01-02T03:04:10.000Z" />); });
    expect(renderer.root.findByProps({ "aria-live": "polite" }).props.children).toBe("0 j 00 h 00 min 05 s");
    now += 5_000;
    act(() => { tick?.(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Décompte terminé");
    act(() => { renderer.unmount(); });
    expect(clearInterval).toHaveBeenCalledWith(42);
  });
});
