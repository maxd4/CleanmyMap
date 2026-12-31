import { describe, expect, it } from "vitest";
import {
  evaluateQuestTrigger,
  readQuestTriggerState,
  writeQuestTriggerState,
  QUEST_TRIGGER_MIN_ACTION_COUNT,
  type QuestTriggerRule,
  type QuestTriggerState,
  type QuestTriggerStorage,
} from "./quest-triggers";

describe("quest progressive triggers", () => {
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
});
