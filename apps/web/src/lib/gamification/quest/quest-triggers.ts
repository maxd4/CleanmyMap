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

type QuestBurstClickRule = Readonly<{
  requiredCount: number;
  windowMs: number;
}>;

type QuestBurstClickState = Readonly<{
  count: number;
  startedAtMs: number | null;
}>;

type QuestBurstClickResult = Readonly<{
  state: QuestBurstClickState;
  triggered: boolean;
}>;

const EMPTY_BURST_CLICK_STATE: QuestBurstClickState = Object.freeze({
  count: 0,
  startedAtMs: null,
});

function isValidBurstRule(rule: QuestBurstClickRule): boolean {
  return Number.isSafeInteger(rule.requiredCount) && rule.requiredCount > 0
    && Number.isFinite(rule.windowMs) && rule.windowMs > 0;
}

function isValidBurstState(state: QuestBurstClickState): boolean {
  return Number.isSafeInteger(state.count) && state.count >= 0
    && (state.count === 0
      ? state.startedAtMs === null
      : Number.isFinite(state.startedAtMs));
}

export function recordBurstClick(
  state: QuestBurstClickState | null | undefined,
  nowMs: number,
  rule: QuestBurstClickRule,
): QuestBurstClickResult {
  if (!Number.isFinite(nowMs) || !isValidBurstRule(rule) || !state || !isValidBurstState(state)) {
    return { state: EMPTY_BURST_CLICK_STATE, triggered: false };
  }

  const expired = state.startedAtMs !== null
    && (nowMs < state.startedAtMs || nowMs - state.startedAtMs > rule.windowMs);
  const nextCount = state.count === 0 || expired ? 1 : state.count + 1;
  const startedAtMs = state.count === 0 || expired ? nowMs : state.startedAtMs;
  if (nextCount >= rule.requiredCount) {
    return { state: EMPTY_BURST_CLICK_STATE, triggered: true };
  }

  return { state: { count: nextCount, startedAtMs }, triggered: false };
}

type QuestPathSequenceState = Readonly<{ progress: number }>;
type QuestPathStepResult = Readonly<{
  state: QuestPathSequenceState;
  triggered: boolean;
}>;

const EMPTY_PATH_SEQUENCE_STATE: QuestPathSequenceState = Object.freeze({ progress: 0 });

function isValidPathSequence(expectedSequence: readonly string[]): boolean {
  return expectedSequence.length > 0
    && expectedSequence.every((pathname) => typeof pathname === "string" && pathname.length > 0);
}

function normalizePathSequenceProgress(
  state: QuestPathSequenceState | null | undefined,
  sequenceLength: number,
): number {
  return state && Number.isSafeInteger(state.progress)
    && state.progress >= 0 && state.progress <= sequenceLength
    ? state.progress
    : 0;
}

export function recordPathStep(
  state: QuestPathSequenceState | null | undefined,
  pathname: string,
  expectedSequence: readonly string[],
): QuestPathStepResult {
  if (!isValidPathSequence(expectedSequence) || typeof pathname !== "string") {
    return { state: EMPTY_PATH_SEQUENCE_STATE, triggered: false };
  }

  const progress = normalizePathSequenceProgress(state, expectedSequence.length);
  if (progress === expectedSequence.length) {
    return { state: { progress }, triggered: false };
  }
  if (pathname === expectedSequence[progress]) {
    const nextProgress = progress + 1;
    return {
      state: { progress: nextProgress },
      triggered: nextProgress === expectedSequence.length,
    };
  }

  return {
    state: { progress: pathname === expectedSequence[0] ? 1 : 0 },
    triggered: false,
  };
}

export function readQuestPathSequenceState(
  storage: QuestTriggerStorage | null | undefined,
  key: string,
  expectedSequence: readonly string[],
): QuestPathSequenceState {
  if (!isValidPathSequence(expectedSequence)) return EMPTY_PATH_SEQUENCE_STATE;
  const storedState = readQuestTriggerState(storage, key);
  return { progress: normalizePathSequenceProgress(storedState, expectedSequence.length) };
}

export function writeQuestPathSequenceState(
  storage: QuestTriggerStorage | null | undefined,
  key: string,
  state: QuestPathSequenceState,
  expectedSequence: readonly string[],
): boolean {
  if (!isValidPathSequence(expectedSequence)) return false;
  const progress = normalizePathSequenceProgress(state, expectedSequence.length);
  if (progress !== state.progress) return false;
  return writeQuestTriggerState(storage, key, { actionCount: 0, progress });
}

export function isWithinLocalTimeWindow(
  date: Date,
  startMinuteOfDay: number,
  endMinuteOfDay: number,
): boolean {
  if (
    !(date instanceof Date) || !Number.isFinite(date.getTime())
    || !Number.isSafeInteger(startMinuteOfDay) || startMinuteOfDay < 0 || startMinuteOfDay >= 1440
    || !Number.isSafeInteger(endMinuteOfDay) || endMinuteOfDay < 0 || endMinuteOfDay >= 1440
    || startMinuteOfDay === endMinuteOfDay
  ) {
    return false;
  }

  const localMinuteOfDay = date.getHours() * 60 + date.getMinutes();
  return startMinuteOfDay < endMinuteOfDay
    ? localMinuteOfDay >= startMinuteOfDay && localMinuteOfDay < endMinuteOfDay
    : localMinuteOfDay >= startMinuteOfDay || localMinuteOfDay < endMinuteOfDay;
}

type QuestInactivityEventSource = Pick<EventTarget, "addEventListener" | "removeEventListener"> & {
  visibilityState?: string;
};

type QuestInactivityScheduler = Pick<typeof globalThis, "setTimeout" | "clearTimeout">;

type QuestInactivityTracker = Readonly<{
  reset: () => void;
  stop: () => void;
}>;

export function createInactivityTracker(options: {
  idleMs: number;
  onTrigger: () => void;
  eventTarget: QuestInactivityEventSource;
  scheduler?: QuestInactivityScheduler;
}): QuestInactivityTracker {
  const { idleMs, onTrigger, eventTarget, scheduler = globalThis } = options;
  const supported = Number.isSafeInteger(idleMs) && idleMs > 0;
  const activityEvents = ["pointermove", "pointerdown", "keydown", "touchstart", "scroll"] as const;
  let started = false;
  let stopped = false;
  let triggered = false;
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      scheduler.clearTimeout(timer);
      timer = null;
    }
  };
  const schedule = () => {
    clearTimer();
    if (!supported || !started || stopped || triggered || eventTarget.visibilityState === "hidden") return;
    timer = scheduler.setTimeout(() => {
      timer = null;
      if (started && !stopped && !triggered && eventTarget.visibilityState !== "hidden") {
        triggered = true;
        onTrigger();
      }
    }, idleMs);
  };
  const onActivity = () => schedule();
  const onVisibilityChange = () => {
    if (eventTarget.visibilityState === "hidden") clearTimer();
    else schedule();
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimer();
    if (!started) return;
    for (const eventName of activityEvents) eventTarget.removeEventListener(eventName, onActivity);
    eventTarget.removeEventListener("visibilitychange", onVisibilityChange);
  };
  const reset = () => schedule();

  if (supported) {
    started = true;
    for (const eventName of activityEvents) eventTarget.addEventListener(eventName, onActivity, { passive: true });
    eventTarget.addEventListener("visibilitychange", onVisibilityChange);
    schedule();
  }

  return { reset, stop };
}
