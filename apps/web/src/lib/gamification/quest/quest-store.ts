import "server-only";
import {
  buildQuestSummaryProjection,
  computeLevelUpKeyDelta,
  evaluatePhaseTwoAccess,
  verifyQuestSecret,
} from "./quest-policy";
import {
  QUEST_DEFAULT_TOTAL_ITEMS,
  type LocalizedText,
  type QuestDiscoveryResultDTO,
  type QuestHintLevel,
  type QuestHintUnlockResultDTO,
  type QuestItemDefinition,
  type QuestPhaseTwoGateResultDTO,
  type QuestSummaryDTO,
  type QuestUserItemRecord,
  type QuestUserStateRecord,
} from "./quest-types";
import {
  questPhaseTwoSlugSchema,
  type QuestDiscoveryInput,
  type QuestUnlockHintInput,
} from "./quest-schemas";

type CamelToSnake<S extends string> = S extends `${infer Head}${infer Tail}`
  ? `${Head extends Uppercase<Head> ? `_${Lowercase<Head>}` : Head}${CamelToSnake<Tail>}`
  : S;

type SnakeCaseRecord<T> = {
  [K in keyof T as K extends string ? CamelToSnake<K> : K]: T[K];
};

type QuestDefinitionRow = Omit<
  SnakeCaseRecord<QuestItemDefinition>,
  "location_hints" | "final_item_hints" | "quote_text" | "quote_attribution"
> & {
  quote_text: LocalizedText | null;
  quote_attribution: string | null;
  location_hints: Partial<Record<string, LocalizedText>>;
  final_item_hints: Partial<Record<string, LocalizedText>>;
};

type QuestUserStateRow = SnakeCaseRecord<QuestUserStateRecord>;

type QuestUserItemRow = SnakeCaseRecord<QuestUserItemRecord>;

type QuestUnlockHintRpcRow = {
  already_unlocked: boolean;
  key_cost: number;
  keys_balance: number;
  hint_text: LocalizedText | null;
  no_hint_available: boolean;
};

type QuestRecordDiscoveryRpcRow = Omit<
  SnakeCaseRecord<QuestDiscoveryResultDTO>,
  "item_code"
>;

type QuestIntroSeenRpcRow = { already_seen: boolean; intro_seen_at: string };
type QuestClaimLevelKeysRpcRow = {
  already_claimed: boolean;
  claimed_level: number;
  key_delta: number;
  keys_balance: number;
};
type QuestFinalSolutionRpcRow = { already_solved: boolean; final_solved_at: string };

function mapHintRecord(
  raw: Partial<Record<string, LocalizedText>> | null | undefined,
): Readonly<Partial<Record<QuestHintLevel, LocalizedText>>> {
  if (!raw) return {};
  const mapped: Partial<Record<QuestHintLevel, LocalizedText>> = {};
  for (const level of [1, 2, 3] as const) {
    const value = raw[String(level)];
    if (value && typeof value.fr === "string" && typeof value.en === "string") {
      mapped[level] = value;
    }
  }
  return mapped;
}

function mapDefinitionRow(row: QuestDefinitionRow): QuestItemDefinition {
  return {
    itemCode: row.item_code,
    symbolKey: row.symbol_key,
    sortOrder: row.sort_order,
    aiScope: row.ai_scope,
    sourceKind: row.source_kind,
    hasLocationHints: row.has_location_hints,
    xpReward: Number(row.xp_reward),
    displayLabel: row.display_label,
    discoveryText: row.discovery_text,
    locationRecall: row.location_recall,
    quoteText: row.quote_text,
    quoteAttribution: row.quote_attribution,
    locationHints: mapHintRecord(row.location_hints),
    finalItemHints: mapHintRecord(row.final_item_hints),
    verificationHash: row.verification_hash,
    isActive: row.is_active,
  };
}

function mapStateRow(row: QuestUserStateRow): QuestUserStateRecord {
  return {
    userId: row.user_id,
    keysBalance: row.keys_balance,
    keysEarnedTotal: row.keys_earned_total,
    keysSpentTotal: row.keys_spent_total,
    lastLevelKeyClaimed: row.last_level_key_claimed,
    distinctVisitDays: row.distinct_visit_days,
    lastVisitDate: row.last_visit_date,
    introSeenAt: row.intro_seen_at,
    phaseTwoUnlockedAt: row.phase_two_unlocked_at,
    finalSolvedAt: row.final_solved_at,
    maxFinalGlobalHintLevel: row.max_final_global_hint_level,
  };
}

function mapUserItemRow(row: QuestUserItemRow): QuestUserItemRecord {
  return {
    itemCode: row.item_code,
    discoveredAt: row.discovered_at,
    maxLocationHintLevel: row.max_location_hint_level,
    maxFinalItemHintLevel: row.max_final_item_hint_level,
    grantedNoHintKey: row.granted_no_hint_key,
    xpAwarded: Number(row.xp_awarded),
  };
}

interface QuestSupabaseQueryError {
  message: string;
  code?: string;
}

interface QuestSupabaseQueryResult {
  data: unknown;
  error: QuestSupabaseQueryError | null;
}

interface QuestSupabaseMaybeSingleFilter {
  maybeSingle: () => PromiseLike<QuestSupabaseQueryResult>;
}

interface QuestSupabaseFilter extends PromiseLike<QuestSupabaseQueryResult> {
  eq: (column: string, value: string | boolean) => QuestSupabaseMaybeSingleFilter;
  order: (column: string, options: { ascending: boolean }) => PromiseLike<QuestSupabaseQueryResult>;
  maybeSingle: () => PromiseLike<QuestSupabaseQueryResult>;
}

interface QuestSupabaseSelect {
  eq: (column: string, value: string | boolean) => QuestSupabaseFilter;
}

export interface QuestSupabaseClient {
  from: (table: string) => {
    select: (columns: string) => QuestSupabaseSelect;
  };
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<QuestSupabaseQueryResult>;
}

function firstRpcRow<T>(raw: unknown): T | null {
  if (Array.isArray(raw)) {
    const first: unknown = raw[0];
    return first && typeof first === "object" ? (first as T) : null;
  }
  return raw && typeof raw === "object" ? (raw as T) : null;
}

async function loadActiveDefinitions(
  client: QuestSupabaseClient,
): Promise<QuestItemDefinition[]> {
  const { data, error } = await client
    .from("quest_definitions")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? (data as QuestDefinitionRow[]) : []).map(mapDefinitionRow);
}

async function loadUserStateAndItems(
  client: QuestSupabaseClient,
  userId: string,
): Promise<{
  state: QuestUserStateRecord | null;
  items: QuestUserItemRecord[];
}> {
  const [stateRes, itemsRes] = await Promise.all([
    client.from("quest_user_state").select("*").eq("user_id", userId).maybeSingle(),
    client.from("quest_user_items").select("*").eq("user_id", userId),
  ]);
  if (stateRes.error) throw new Error(stateRes.error.message);
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  return {
    state: stateRes.data ? mapStateRow(stateRes.data as QuestUserStateRow) : null,
    items: (Array.isArray(itemsRes.data) ? (itemsRes.data as QuestUserItemRow[]) : []).map(
      mapUserItemRow,
    ),
  };
}

export async function loadQuestSummaryForUser(
  client: QuestSupabaseClient,
  userId: string,
  currentLevel: number = 1,
): Promise<QuestSummaryDTO> {
  const [definitions, { state, items }] = await Promise.all([
    loadActiveDefinitions(client),
    loadUserStateAndItems(client, userId),
  ]);
  const pendingLevelKeys = state
    ? computeLevelUpKeyDelta(currentLevel, state.lastLevelKeyClaimed)
    : computeLevelUpKeyDelta(currentLevel, 1);

  return buildQuestSummaryProjection({
    state,
    items,
    definitions,
    pendingLevelKeys,
  });
}

export async function unlockQuestHintForUser(
  client: QuestSupabaseClient,
  userId: string,
  input: QuestUnlockHintInput,
): Promise<QuestHintUnlockResultDTO> {
  const response = await client.rpc("quest_unlock_hint", {
    p_user_id: userId,
    p_scope: input.scope,
    p_item_code: input.itemCode ?? null,
    p_requested_level: input.level,
  });
  if (response.error) {
    throw response.error;
  }
  const row = firstRpcRow<QuestUnlockHintRpcRow>(response.data);
  if (!row) {
    throw new Error("Quest hint unlock returned no result.");
  }
  return {
    scope: input.scope,
    itemCode: input.itemCode ?? null,
    level: input.level,
    alreadyUnlocked: Boolean(row.already_unlocked),
    keyCost: Number(row.key_cost),
    keysBalance: Number(row.keys_balance),
    text: row.hint_text ?? null,
    noHintAvailable: Boolean(row.no_hint_available),
  };
}

export async function verifyAndRecordQuestDiscoveryForUser(
  client: QuestSupabaseClient,
  userId: string,
  input: QuestDiscoveryInput,
  salt: string,
): Promise<{ status: "ok"; discovery: QuestDiscoveryResultDTO } | { status: "invalid" }> {
  const { data: defRow, error: defError } = await client
    .from("quest_definitions")
    .select("*")
    .eq("item_code", input.itemCode)
    .eq("is_active", true)
    .maybeSingle();
  if (defError) throw new Error(defError.message);
  if (!defRow) return { status: "invalid" };

  const definition = mapDefinitionRow(defRow as QuestDefinitionRow);
  if (!verifyQuestSecret(input.proof, definition.verificationHash, salt)) {
    return { status: "invalid" };
  }

  const response = await client.rpc("quest_record_discovery", {
    p_user_id: userId,
    p_item_code: definition.itemCode,
  });
  if (response.error) {
    throw response.error;
  }
  const row = firstRpcRow<QuestRecordDiscoveryRpcRow>(response.data);
  if (!row) {
    throw new Error("Quest discovery record returned no result.");
  }

  return {
    status: "ok",
    discovery: {
      itemCode: definition.itemCode,
      alreadyDiscovered: Boolean(row.already_discovered),
      isFirstDiscovery: Boolean(row.is_first_discovery),
      discoveredCount: Number(row.discovered_count),
      totalItems: Number(row.total_items),
      xpAwarded: Number(row.xp_awarded),
      noHintKeyGranted: Boolean(row.no_hint_key_granted),
      keysBalance: Number(row.keys_balance),
      displayLabel: row.display_label,
      discoveryText: row.discovery_text,
      locationRecall: row.location_recall,
      finalItemHintLevel1: row.final_item_hint_level_1 ?? null,
      quoteText: row.quote_text ?? null,
      quoteAttribution: row.quote_attribution ?? null,
    },
  };
}

export async function markQuestIntroSeenForUser(
  client: QuestSupabaseClient,
  userId: string,
): Promise<QuestIntroSeenRpcRow> {
  const response = await client.rpc("quest_mark_intro_seen", { p_user_id: userId });
  if (response.error) throw response.error;
  const row = firstRpcRow<QuestIntroSeenRpcRow>(response.data);
  if (!row || typeof row.already_seen !== "boolean" || !row.intro_seen_at) {
    throw new Error("Quest introduction update returned no result.");
  }
  return row;
}

export async function claimQuestLevelKeysForUser(
  client: QuestSupabaseClient,
  userId: string,
): Promise<QuestClaimLevelKeysRpcRow> {
  const response = await client.rpc("quest_claim_level_keys", { p_user_id: userId });
  if (response.error) throw response.error;
  const row = firstRpcRow<QuestClaimLevelKeysRpcRow>(response.data);
  if (!row || !Number.isSafeInteger(row.claimed_level) || !Number.isSafeInteger(row.key_delta)
    || !Number.isSafeInteger(row.keys_balance)) {
    throw new Error("Quest level key claim returned no result.");
  }
  return row;
}

export async function recordQuestFinalSolutionForUser(
  client: QuestSupabaseClient,
  userId: string,
): Promise<QuestFinalSolutionRpcRow> {
  const response = await client.rpc("quest_record_final_solution", { p_user_id: userId });
  if (response.error) throw response.error;
  const row = firstRpcRow<QuestFinalSolutionRpcRow>(response.data);
  if (!row || typeof row.already_solved !== "boolean" || !row.final_solved_at) {
    throw new Error("Quest final solution record returned no result.");
  }
  return row;
}

export async function resolvePhaseTwoGateForUser(params: {
  client: QuestSupabaseClient;
  userId: string | null;
  slug: string;
  expectedSlugHash: string;
  salt: string;
  tooEarlyGate: { text: LocalizedText; attribution: string };
  currentLevel?: number;
  finalGlobalHintsCatalog?: Readonly<Partial<Record<QuestHintLevel, LocalizedText>>>;
}): Promise<QuestPhaseTwoGateResultDTO> {
  if (!params.userId || !questPhaseTwoSlugSchema.safeParse(params.slug).success) {
    return { status: "not_found" };
  }
  const slugMatches = verifyQuestSecret(
    params.slug,
    params.expectedSlugHash,
    params.salt,
  );
  if (!slugMatches) {
    return { status: "not_found" };
  }

  const [definitions, { state, items }] = await Promise.all([
    loadActiveDefinitions(params.client),
    loadUserStateAndItems(params.client, params.userId),
  ]);
  const totalItems = definitions.length || QUEST_DEFAULT_TOTAL_ITEMS;
  const status = evaluatePhaseTwoAccess({
    userId: params.userId,
    slugMatches,
    discoveredCount: items.filter((item) => item.discoveredAt !== null).length,
    totalItems,
    phaseTwoUnlockedAt: state?.phaseTwoUnlockedAt ?? null,
  });
  if (status === "not_found") {
    return { status: "not_found" };
  }
  if (status === "too_early") {
    return {
      status: "too_early",
      gateText: params.tooEarlyGate.text,
      gateAttribution: params.tooEarlyGate.attribution,
    };
  }

  const pendingLevelKeys = state
    ? computeLevelUpKeyDelta(params.currentLevel ?? 1, state.lastLevelKeyClaimed)
    : computeLevelUpKeyDelta(params.currentLevel ?? 1, 1);
  const summary = buildQuestSummaryProjection({
    state,
    items,
    definitions,
    pendingLevelKeys,
  });
  const unlockedHints: Array<{ level: QuestHintLevel; text: LocalizedText }> = [];
  for (const level of [1, 2, 3] as const) {
    const text = params.finalGlobalHintsCatalog?.[level];
    if (text && level <= summary.maxFinalGlobalHintLevel) {
      unlockedHints.push({ level, text });
    }
  }
  return {
    status: "unlocked",
    summary,
    finalGlobalHintsUnlocked: unlockedHints,
  };
}

export const resolveQuestPhaseTwoServerModel = resolvePhaseTwoGateForUser;
