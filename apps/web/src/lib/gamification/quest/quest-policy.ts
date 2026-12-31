import { createHmac, timingSafeEqual } from "node:crypto";
import {
  QUEST_BADGE_THRESHOLDS,
  QUEST_DEFAULT_TOTAL_ITEMS,
  QUEST_HINT_KEY_COSTS,
  QUEST_STARTER_KEYS,
  type QuestBadgeProgressDTO,
  type QuestHintLevel,
  type QuestHintScope,
  type QuestHintUnlockDecision,
  type QuestItemDefinition,
  type QuestPhaseTwoGateStatus,
  type QuestQuotaRecord,
  type QuestSlotSummaryDTO,
  type QuestSummaryDTO,
  type QuestUserItemRecord,
  type QuestUserStateRecord,
} from "./quest-types";

const MAX_SECRET_INPUT_LENGTH = 256;
const HEX_DIGEST_RE = /^[a-f0-9]{64}$/i;

function normalizeQuestInput(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function hashQuestSecret(value: string, salt: string): string {
  if (!salt || salt.length < 8) {
    throw new Error("Invalid quest verification salt configuration.");
  }
  const normalized = normalizeQuestInput(value);
  if (!normalized || normalized.length > MAX_SECRET_INPUT_LENGTH) {
    throw new RangeError("Invalid quest verification input length.");
  }
  return createHmac("sha256", salt).update(normalized, "utf8").digest("hex");
}

export function verifyQuestSecret(
  value: string,
  expectedHex: string,
  salt: string,
): boolean {
  if (typeof value !== "string" || typeof expectedHex !== "string") {
    return false;
  }
  if (!salt || salt.length < 8 || !HEX_DIGEST_RE.test(expectedHex)) {
    return false;
  }
  const normalized = normalizeQuestInput(value);
  if (!normalized || normalized.length > MAX_SECRET_INPUT_LENGTH) {
    return false;
  }
  const actualHex = createHmac("sha256", salt)
    .update(normalized, "utf8")
    .digest("hex");
  const actualBuf = Buffer.from(actualHex, "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function computeQuestBadgeProgress(
  discoveredCount: number,
  totalItems: number = QUEST_DEFAULT_TOTAL_ITEMS,
): QuestBadgeProgressDTO {
  const safeTotal = Math.max(1, Math.floor(totalItems));
  const safeCount = Math.min(safeTotal, Math.max(0, Math.floor(discoveredCount)));
  const reached = QUEST_BADGE_THRESHOLDS.filter((threshold) => threshold <= safeCount);
  const currentThreshold = reached.at(-1) ?? 0;
  const nextThreshold =
    QUEST_BADGE_THRESHOLDS.find((threshold) => threshold > safeCount && threshold <= safeTotal) ??
    null;
  const progressPercent = Math.round((safeCount / safeTotal) * 100);

  return {
    discoveredCount: safeCount,
    totalItems: safeTotal,
    tierRank: reached.length,
    currentThreshold,
    nextThreshold,
    progressPercent,
  };
}

export function getHintKeyCost(
  scope: QuestHintScope,
  level: QuestHintLevel,
  hasLocationHints: boolean = true,
): number {
  if (scope === "location" && !hasLocationHints) {
    return 0;
  }
  return QUEST_HINT_KEY_COSTS[scope][level];
}

export function evaluateHintUnlock(params: {
  scope: QuestHintScope;
  requestedLevel: QuestHintLevel;
  currentMaxLevel: number;
  keysBalance: number;
  hasLocationHints?: boolean;
}): QuestHintUnlockDecision {
  const { scope, requestedLevel, currentMaxLevel, keysBalance } = params;
  const hasLocationHints = params.hasLocationHints ?? true;

  if (scope === "location" && !hasLocationHints) {
    return { ok: false, reason: "no_hints_available", requiredKeys: 0 };
  }
  if (requestedLevel <= currentMaxLevel) {
    return { ok: true, alreadyUnlocked: true, cost: 0 };
  }
  if (requestedLevel > currentMaxLevel + 1) {
    return {
      ok: false,
      reason: "level_locked",
      requiredKeys: getHintKeyCost(scope, requestedLevel, hasLocationHints),
    };
  }
  const cost = getHintKeyCost(scope, requestedLevel, hasLocationHints);
  if (keysBalance < cost) {
    return { ok: false, reason: "insufficient_keys", requiredKeys: cost };
  }
  return { ok: true, alreadyUnlocked: false, cost };
}

export function computeLevelUpKeyDelta(
  currentLevel: number,
  lastClaimedLevel: number,
): number {
  if (!Number.isSafeInteger(currentLevel) || currentLevel < 1) {
    return 0;
  }
  const safeClaimed =
    Number.isSafeInteger(lastClaimedLevel) && lastClaimedLevel >= 1
      ? lastClaimedLevel
      : 1;
  return Math.max(0, currentLevel - safeClaimed);
}

export function evaluatePhaseTwoAccess(params: {
  userId: string | null | undefined;
  slugMatches: boolean;
  discoveredCount: number;
  totalItems: number;
  phaseTwoUnlockedAt: string | null;
}): QuestPhaseTwoGateStatus {
  if (!params.userId || !params.slugMatches) {
    return "not_found";
  }
  if (params.phaseTwoUnlockedAt) {
    return "unlocked";
  }
  if (params.discoveredCount < params.totalItems) {
    return "too_early";
  }
  return "unlocked";
}

function projectSlot(
  definition: QuestItemDefinition,
  userItem: QuestUserItemRecord | undefined,
): QuestSlotSummaryDTO {
  const discovered = Boolean(userItem);
  return {
    itemCode: definition.itemCode,
    symbolKey: definition.symbolKey,
    discovered,
    discoveredAt: userItem?.discoveredAt ?? null,
    aiScope: definition.aiScope,
    sourceKind: definition.sourceKind,
    hasLocationHints: definition.hasLocationHints,
    maxLocationHintLevel: userItem?.maxLocationHintLevel ?? 0,
    maxFinalItemHintLevel: userItem?.maxFinalItemHintLevel ?? 0,
    grantedNoHintKey: userItem?.grantedNoHintKey ?? false,
    displayLabel: discovered ? definition.displayLabel : null,
    locationRecall: discovered ? definition.locationRecall : null,
    quoteText: discovered ? (definition.quoteText ?? null) : null,
    quoteAttribution: discovered ? (definition.quoteAttribution ?? null) : null,
  };
}

/**
 * Builds the owner-scoped summary projection.
 * Locked hint texts, verification hashes, and final clues for undiscovered
 * items are never included in this payload.
 */
export function buildQuestSummaryProjection(params: {
  state: QuestUserStateRecord | null;
  items: readonly QuestUserItemRecord[];
  definitions: readonly QuestItemDefinition[];
  pendingLevelKeys?: number;
}): QuestSummaryDTO {
  const activeDefinitions = params.definitions
    .filter((definition) => definition.isActive)
    .toSorted((left, right) => left.sortOrder - right.sortOrder);
  const itemsByCode = new Map(params.items.map((item) => [item.itemCode, item]));
  const slots = activeDefinitions.map((definition) =>
    projectSlot(definition, itemsByCode.get(definition.itemCode)),
  );
  const discoveredCount = slots.filter((slot) => slot.discovered).length;
  const itemsSolvedWithoutHints = slots.filter(
    (slot) => slot.discovered && slot.maxLocationHintLevel === 0,
  ).length;
  const totalItems = activeDefinitions.length || QUEST_DEFAULT_TOTAL_ITEMS;
  const pendingBonus = Math.max(0, Math.floor(params.pendingLevelKeys ?? 0));
  const keysBalance = (params.state?.keysBalance ?? QUEST_STARTER_KEYS) + pendingBonus;
  const keysEarnedTotal =
    (params.state?.keysEarnedTotal ?? QUEST_STARTER_KEYS) + pendingBonus;
  const phaseTwoUnlocked = Boolean(params.state?.phaseTwoUnlockedAt);

  return {
    totalItems,
    discoveredCount,
    keysBalance,
    keysEarnedTotal,
    keysSpentTotal: params.state?.keysSpentTotal ?? 0,
    itemsSolvedWithoutHints,
    introPending: discoveredCount > 0 && !params.state?.introSeenAt,
    phaseTwoUnlocked,
    phaseTwoPathAvailable: phaseTwoUnlocked,
    finalSolved: Boolean(params.state?.finalSolvedAt),
    maxFinalGlobalHintLevel: params.state?.maxFinalGlobalHintLevel ?? 0,
    badgeProgress: computeQuestBadgeProgress(discoveredCount, totalItems),
    slots,
  };
}

export function validateQuestQuotaRecord(record: QuestQuotaRecord): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!record.mechanicCode.trim()) errors.push("mechanicCode is required");
  if (!record.supabaseSummary.trim()) errors.push("supabaseSummary is required");
  if (!record.vercelSummary.trim()) errors.push("vercelSummary is required");
  if (!record.boundsSummary.trim()) errors.push("boundsSummary is required");
  if (
    record.profile === "heavy_exception" &&
    (!record.exceptionJustification || !record.exceptionJustification.trim())
  ) {
    errors.push("heavy_exception requires exceptionJustification");
  }
  return { valid: errors.length === 0, errors };
}
