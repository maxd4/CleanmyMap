export type QuestTriggerRule =
  | Readonly<{ kind: "threshold"; threshold: number }>
  | Readonly<{ kind: "cadence"; every: number }>
  | Readonly<{ kind: "unique_set"; required: number }>
  | Readonly<{ kind: "distinct_days"; required: number }>;

export type QuestTriggerState = Readonly<{
  actionCount: number;
  progress: number;
}>;

export const QUEST_TRIGGER_MIN_ACTION_COUNT = 2;
const MAX_PERSISTED_ACTION_COUNT = 1_000_000;
const MAX_PERSISTED_PROGRESS = 100_000;

export function evaluateQuestTrigger(
  rule: QuestTriggerRule,
  state: QuestTriggerState,
): boolean {
  if (
    !Number.isSafeInteger(state.actionCount) ||
    !Number.isSafeInteger(state.progress) ||
    state.actionCount < QUEST_TRIGGER_MIN_ACTION_COUNT ||
    state.progress < 0
  ) {
    return false;
  }

  switch (rule.kind) {
    case "threshold":
      return Number.isSafeInteger(rule.threshold) && rule.threshold > 0 && state.progress >= rule.threshold;
    case "cadence":
      return Number.isSafeInteger(rule.every) && rule.every > 0 && state.progress > 0 && state.progress % rule.every === 0;
    case "unique_set":
    case "distinct_days":
      return Number.isSafeInteger(rule.required) && rule.required > 0 && state.progress >= rule.required;
  }
}

export type QuestTriggerStorage = Pick<Storage, "getItem" | "setItem">;

function isQuestTriggerState(value: unknown): value is QuestTriggerState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(candidate.actionCount) &&
    (candidate.actionCount as number) >= 0 &&
    (candidate.actionCount as number) <= MAX_PERSISTED_ACTION_COUNT &&
    Number.isSafeInteger(candidate.progress) &&
    (candidate.progress as number) >= 0 &&
    (candidate.progress as number) <= MAX_PERSISTED_PROGRESS
  );
}

export function readQuestTriggerState(
  storage: QuestTriggerStorage | null | undefined,
  key: string,
): QuestTriggerState {
  if (!storage || !key) return { actionCount: 0, progress: 0 };
  try {
    const raw = storage.getItem(key);
    if (!raw || raw.length > 4096) return { actionCount: 0, progress: 0 };
    const parsed: unknown = JSON.parse(raw);
    return isQuestTriggerState(parsed)
      ? { actionCount: parsed.actionCount, progress: parsed.progress }
      : { actionCount: 0, progress: 0 };
  } catch {
    return { actionCount: 0, progress: 0 };
  }
}

export function writeQuestTriggerState(
  storage: QuestTriggerStorage | null | undefined,
  key: string,
  state: QuestTriggerState,
): boolean {
  if (!storage || !key || !isQuestTriggerState(state)) return false;
  try {
    storage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
