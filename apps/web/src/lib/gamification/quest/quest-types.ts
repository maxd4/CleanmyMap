export const QUEST_DEFAULT_TOTAL_ITEMS = 10;
export const QUEST_STARTER_KEYS = 1;

export const QUEST_BADGE_THRESHOLDS = [1, 3, 6, 10] as const;

export type QuestHintLevel = 1 | 2 | 3;
export type QuestHintScope = "location" | "final_item" | "final_global";

export const QUEST_HINT_KEY_COSTS = {
  location: { 1: 0, 2: 1, 3: 2 },
  final_item: { 1: 0, 2: 1, 3: 2 },
  final_global: { 1: 1, 2: 2, 3: 3 },
} as const satisfies Record<QuestHintScope, Record<QuestHintLevel, number>>;
export type QuestHintAiScope = "ai_direct" | "ai_help" | "ai_resistant";
export type QuestHintSourceKind = "web" | "repo" | "hybrid";
export type QuestLocale = "fr" | "en";
export type QuestDisplayMode = "exhaustif" | "minimaliste" | "sobre";
type QuestQuotaProfile = "light" | "moderate" | "heavy_exception";
export type QuestPhaseTwoGateStatus = "not_found" | "too_early" | "unlocked";

export type LocalizedText = Readonly<{
  fr: string;
  en: string;
}>;

export type QuestQuotaRecord = Readonly<{
  mechanicCode: string;
  profile: QuestQuotaProfile;
  supabaseSummary: string;
  vercelSummary: string;
  boundsSummary: string;
  exceptionJustification?: string;
}>;

export type QuestItemDefinition = Readonly<{
  itemCode: string;
  symbolKey: string;
  sortOrder: number;
  aiScope: QuestHintAiScope;
  sourceKind: QuestHintSourceKind;
  hasLocationHints: boolean;
  xpReward: number;
  displayLabel: LocalizedText;
  discoveryText: LocalizedText;
  locationRecall: LocalizedText;
  quoteText?: LocalizedText | null;
  quoteAttribution?: string | null;
  locationHints: Readonly<Partial<Record<QuestHintLevel, LocalizedText>>>;
  finalItemHints: Readonly<Partial<Record<QuestHintLevel, LocalizedText>>>;
  verificationHash: string;
  isActive: boolean;
}>;

export type QuestUserStateRecord = Readonly<{
  userId: string;
  keysBalance: number;
  keysEarnedTotal: number;
  keysSpentTotal: number;
  lastLevelKeyClaimed: number;
  distinctVisitDays: number;
  lastVisitDate: string | null;
  introSeenAt: string | null;
  phaseTwoUnlockedAt: string | null;
  finalSolvedAt: string | null;
  maxFinalGlobalHintLevel: number;
}>;

export type QuestUserItemRecord = Readonly<{
  itemCode: string;
  discoveredAt: string;
  maxLocationHintLevel: number;
  maxFinalItemHintLevel: number;
  grantedNoHintKey: boolean;
  xpAwarded: number;
}>;

export type QuestBadgeProgressDTO = Readonly<{
  discoveredCount: number;
  totalItems: number;
  tierRank: number;
  currentThreshold: number;
  nextThreshold: number | null;
  progressPercent: number;
}>;

export type QuestSlotSummaryDTO = Readonly<{
  itemCode: string;
  symbolKey: string;
  discovered: boolean;
  discoveredAt: string | null;
  aiScope: QuestHintAiScope;
  sourceKind: QuestHintSourceKind;
  hasLocationHints: boolean;
  maxLocationHintLevel: number;
  maxFinalItemHintLevel: number;
  grantedNoHintKey: boolean;
  displayLabel: LocalizedText | null;
  locationRecall: LocalizedText | null;
  quoteText: LocalizedText | null;
  quoteAttribution: string | null;
}>;

export type QuestSummaryDTO = Readonly<{
  totalItems: number;
  discoveredCount: number;
  keysBalance: number;
  keysEarnedTotal: number;
  keysSpentTotal: number;
  itemsSolvedWithoutHints: number;
  introPending: boolean;
  phaseTwoUnlocked: boolean;
  phaseTwoPathAvailable: boolean;
  finalSolved: boolean;
  maxFinalGlobalHintLevel: number;
  badgeProgress: QuestBadgeProgressDTO;
  slots: readonly QuestSlotSummaryDTO[];
}>;

export type QuestHintUnlockResultDTO = Readonly<{
  scope: QuestHintScope;
  itemCode: string | null;
  level: QuestHintLevel;
  alreadyUnlocked: boolean;
  keyCost: number;
  keysBalance: number;
  text: LocalizedText | null;
  noHintAvailable: boolean;
}>;

export type QuestDiscoveryResultDTO = Readonly<{
  itemCode: string;
  alreadyDiscovered: boolean;
  isFirstDiscovery: boolean;
  discoveredCount: number;
  totalItems: number;
  xpAwarded: number;
  noHintKeyGranted: boolean;
  keysBalance: number;
  displayLabel: LocalizedText;
  discoveryText: LocalizedText;
  locationRecall: LocalizedText;
  finalItemHintLevel1: LocalizedText | null;
  quoteText: LocalizedText | null;
  quoteAttribution: string | null;
}>;

export type QuestPhaseTwoGateResultDTO =
  | Readonly<{ status: "not_found" }>
  | Readonly<{
      status: "too_early";
      gateText: LocalizedText;
      gateAttribution: string;
    }>
  | Readonly<{
      status: "unlocked";
      summary: QuestSummaryDTO;
      finalGlobalHintsUnlocked: readonly Readonly<{
        level: QuestHintLevel;
        text: LocalizedText;
      }>[];
    }>;

export type QuestHintUnlockDecision =
  | Readonly<{ ok: true; alreadyUnlocked: boolean; cost: number }>
  | Readonly<{
      ok: false;
      reason: "no_hints_available" | "level_locked" | "insufficient_keys";
      requiredKeys: number;
    }>;
