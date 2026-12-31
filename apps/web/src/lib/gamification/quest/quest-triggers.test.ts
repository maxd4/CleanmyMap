import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createInactivityTracker,
  evaluateQuestTrigger,
  isWithinLocalTimeWindow,
  readQuestPathSequenceState,
  readQuestTriggerState,
  recordBurstClick,
  recordPathStep,
  writeQuestPathSequenceState,
  writeQuestTriggerState,
  QUEST_TRIGGER_MIN_ACTION_COUNT,
  type QuestTriggerRule,
  type QuestTriggerState,
  type QuestTriggerStorage,
} from "./quest-triggers";

describe("quest progressive triggers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps triggers closed on initial load and the first action", () => {
    expect(QUEST_TRIGGER_MIN_ACTION_COUNT).toBe(2);
    const firstEligibleState: QuestTriggerState = { actionCount: 2, progress: 1 };
    expect(evaluateQuestTrigger({ kind: "threshold", threshold: 1 }, firstEligibleState)).toBe(true);
    const rules: readonly QuestTriggerRule[] = [
      { kind: "threshold", threshold: 1 },
      { kind: "cadence", every: 1 },
    ];
    for (const actionCount of [0, 1]) {
      for (const rule of rules) {
        expect(evaluateQuestTrigger(rule, { actionCount, progress: 10 })).toBe(false);
      }
    }
  });

  it("evaluates each rule only after its second action", () => {
    expect(evaluateQuestTrigger({ kind: "threshold", threshold: 3 }, { actionCount: 2, progress: 3 })).toBe(true);
    expect(evaluateQuestTrigger({ kind: "cadence", every: 3 }, { actionCount: 2, progress: 3 })).toBe(true);
    expect(evaluateQuestTrigger({ kind: "unique_set", required: 2 }, { actionCount: 2, progress: 2 })).toBe(true);
    expect(evaluateQuestTrigger({ kind: "distinct_days", required: 2 }, { actionCount: 2, progress: 2 })).toBe(true);
  });

  it("uses a healthy empty state for corrupt, blocked, or missing storage", () => {
    const corrupt: QuestTriggerStorage = { getItem: () => "{", setItem: () => undefined };
    const blocked: QuestTriggerStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readQuestTriggerState(corrupt, "state")).toEqual({ actionCount: 0, progress: 0 });
    expect(readQuestTriggerState(blocked, "state")).toEqual({ actionCount: 0, progress: 0 });
    expect(readQuestTriggerState(undefined, "state")).toEqual({ actionCount: 0, progress: 0 });
    expect(writeQuestTriggerState(blocked, "state", { actionCount: 2, progress: 1 })).toBe(false);
  });

  it("round-trips bounded state", () => {
    let value: string | null = null;
    const storage: QuestTriggerStorage = { getItem: () => value, setItem: (_key, next) => { value = next; } };
    expect(writeQuestTriggerState(storage, "state", { actionCount: 2, progress: 3 })).toBe(true);
    expect(readQuestTriggerState(storage, "state")).toEqual({ actionCount: 2, progress: 3 });
    expect(writeQuestTriggerState(storage, "state", { actionCount: 2, progress: 1_000_001 })).toBe(false);
  });

  it("triggers a bounded burst only on the required click and resets after completion or expiry", () => {
    const rule = { requiredCount: 5, windowMs: 3000 };
    let state: { count: number; startedAtMs: number | null } = {
      count: 0,
      startedAtMs: null,
    };
    for (let count = 1; count < 5; count += 1) {
      const result = recordBurstClick(state, (count - 1) * 500, rule);
      expect(result.triggered).toBe(false);
      state = result.state;
    }
    const completed = recordBurstClick(state, 2000, rule);
    expect(completed.triggered).toBe(true);
    expect(completed.state).toEqual({ count: 0, startedAtMs: null });

    const first = recordBurstClick(completed.state, 10_000, rule);
    const expired = recordBurstClick(first.state, 13_001, rule);
    expect(expired.triggered).toBe(false);
    expect(expired.state).toEqual({ count: 1, startedAtMs: 13_001 });
  });

  it("keeps a path sequence exact, restarts on a wrong path, and completes once", () => {
    const sequence = ["/a", "/b", "/c"];
    let state = { progress: 0 };
    state = recordPathStep(state, "/a", sequence).state;
    state = recordPathStep(state, "/x", sequence).state;
    state = recordPathStep(state, "/b", sequence).state;
    expect(recordPathStep(state, "/c", sequence).triggered).toBe(false);

    state = recordPathStep(state, "/a", sequence).state;
    state = recordPathStep(state, "/b", sequence).state;
    const completed = recordPathStep(state, "/c", sequence);
    expect(completed.triggered).toBe(true);
    expect(recordPathStep(completed.state, "/c", sequence)).toEqual({
      state: { progress: 3 },
      triggered: false,
    });
  });

  it("persists only bounded path progress and recovers safely from unavailable or corrupt storage", () => {
    const sequence = ["/a", "/b", "/c"];
    let stored: string | null = null;
    const storage: QuestTriggerStorage = {
      getItem: () => stored,
      setItem: (_key, value) => { stored = value; },
    };
    const blocked: QuestTriggerStorage = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };

    expect(writeQuestPathSequenceState(storage, "path", { progress: 2 }, sequence)).toBe(true);
    expect(readQuestPathSequenceState(storage, "path", sequence)).toEqual({ progress: 2 });
    expect(writeQuestPathSequenceState(storage, "path", { progress: 4 }, sequence)).toBe(false);
    expect(readQuestPathSequenceState(blocked, "path", sequence)).toEqual({ progress: 0 });
    stored = "{";
    expect(readQuestPathSequenceState(storage, "path", sequence)).toEqual({ progress: 0 });
  });

  it("evaluates local time windows across midnight and excludes the ending minute", () => {
    const localDate = (hour: number, minute: number) => new Date(2027, 0, 1, hour, minute);
    expect(isWithinLocalTimeWindow(localDate(23, 54), 1435, 5)).toBe(false);
    expect(isWithinLocalTimeWindow(localDate(23, 58), 1435, 5)).toBe(true);
    expect(isWithinLocalTimeWindow(localDate(0, 3), 1435, 5)).toBe(true);
    expect(isWithinLocalTimeWindow(localDate(0, 5), 1435, 5)).toBe(false);
    expect(isWithinLocalTimeWindow(new Date(Number.NaN), 1435, 5)).toBe(false);
  });

  it("resets its one-shot inactivity timer on activity and cleans up on stop", () => {
    vi.useFakeTimers();
    const eventTarget = new EventTarget();
    const onTrigger = vi.fn();
    const tracker = createInactivityTracker({ idleMs: 1000, onTrigger, eventTarget });

    vi.advanceTimersByTime(900);
    eventTarget.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(999);
    expect(onTrigger).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(4000);
    expect(onTrigger).toHaveBeenCalledTimes(1);
    tracker.stop();
    eventTarget.dispatchEvent(new Event("pointermove"));
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it("does not count hidden tab time as user inactivity", () => {
    vi.useFakeTimers();
    const eventTarget = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    const onTrigger = vi.fn();
    const tracker = createInactivityTracker({ idleMs: 1000, onTrigger, eventTarget });

    vi.advanceTimersByTime(3000);
    expect(onTrigger).not.toHaveBeenCalled();
    eventTarget.visibilityState = "visible";
    eventTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(1000);
    expect(onTrigger).toHaveBeenCalledTimes(1);
    tracker.stop();
  });
});
