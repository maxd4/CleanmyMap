import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hashQuestSecret } from "./quest-policy";
import {
  loadQuestSummaryForUser,
  claimQuestLevelKeysForUser,
  markQuestIntroSeenForUser,
  recordQuestFinalSolutionForUser,
  resolveQuestPhaseTwoServerModel,
  resolvePhaseTwoGateForUser,
  unlockQuestHintForUser,
  verifyAndRecordQuestDiscoveryForUser,
  type QuestSupabaseClient,
} from "./quest-store";

const SYNTHETIC_SALT = "synthetic-store-salt-9876";

function createFakeClient(handlers: {
  definitions?: unknown[];
  singleDefinition?: unknown | null;
  state?: unknown | null;
  items?: unknown[];
  rpcResult?: unknown;
  rpcError?: { message: string; code?: string } | null;
}): QuestSupabaseClient {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: () => {
          const itemsPromise = Promise.resolve({
            data: table === "quest_user_items" ? (handlers.items ?? []) : [],
            error: null,
          });
          return Object.assign(itemsPromise, {
            order: async () => ({ data: handlers.definitions ?? [], error: null }),
            eq: () => ({
              maybeSingle: async () => ({
                data: handlers.singleDefinition ?? null,
                error: null,
              }),
            }),
            maybeSingle: async () => ({ data: handlers.state ?? null, error: null }),
          });
        },
      }),
    }),
    rpc: vi.fn(async () => ({
      data: handlers.rpcResult ?? null,
      error: handlers.rpcError ?? null,
    })),
  };
}

const SAMPLE_DEF = {
  item_code: "slot-alpha",
  symbol_key: "sym-1",
  sort_order: 1,
  ai_scope: "ai_resistant",
  source_kind: "web",
  has_location_hints: true,
  xp_reward: 0.5,
  display_label: { fr: "Symbole A", en: "Symbol A" },
  discovery_text: { fr: "Texte A", en: "Text A" },
  location_recall: { fr: "Lieu A", en: "Place A" },
  quote_text: null,
  quote_attribution: null,
  location_hints: { "1": { fr: "Indice 1", en: "Hint 1" } },
  final_item_hints: { "1": { fr: "Final 1", en: "Final 1" } },
  verification_hash: hashQuestSecret("synthetic-proof", SYNTHETIC_SALT),
  is_active: true,
};

describe("quest-store", () => {
  it("maps idempotent progression RPC receipts", async () => {
    const introClient = createFakeClient({
      rpcResult: [{ already_seen: true, intro_seen_at: "2026-12-31T10:00:00Z" }],
    });
    const claimClient = createFakeClient({
      rpcResult: [{ already_claimed: false, claimed_level: 2, key_delta: 1, keys_balance: 3 }],
    });
    const finalClient = createFakeClient({
      rpcResult: [{ already_solved: true, final_solved_at: "2026-12-31T10:00:00Z" }],
    });

    await expect(markQuestIntroSeenForUser(introClient, "user-1")).resolves.toMatchObject({
      already_seen: true,
    });
    await expect(claimQuestLevelKeysForUser(claimClient, "user-1")).resolves.toMatchObject({
      key_delta: 1,
      claimed_level: 2,
    });
    await expect(recordQuestFinalSolutionForUser(finalClient, "user-1")).resolves.toMatchObject({
      already_solved: true,
    });
    expect(introClient.rpc).toHaveBeenCalledWith("quest_mark_intro_seen", { p_user_id: "user-1" });
    expect(claimClient.rpc).toHaveBeenCalledWith("quest_claim_level_keys", { p_user_id: "user-1" });
    expect(finalClient.rpc).toHaveBeenCalledWith("quest_record_final_solution", { p_user_id: "user-1" });
  });

  it("exposes the future phase-two server model through the established gate", async () => {
    const result = await resolveQuestPhaseTwoServerModel({
      client: createFakeClient({ definitions: [SAMPLE_DEF], items: [] }),
      userId: null,
      slug: "synthetic-gate-slug",
      expectedSlugHash: hashQuestSecret("synthetic-gate-slug", SYNTHETIC_SALT),
      salt: SYNTHETIC_SALT,
      tooEarlyGate: { text: { fr: "Trop tôt", en: "Too early" }, attribution: "fixture" },
    });
    expect(result).toEqual({ status: "not_found" });
  });

  it("does not project XP-level keys for an undiscovered owner-scoped summary", async () => {
    const client = createFakeClient({
      definitions: [SAMPLE_DEF],
      state: null,
      items: [],
    });
    const summary = await loadQuestSummaryForUser(client, "user-1");
    expect(summary.totalItems).toBe(1);
    expect(summary.discoveredCount).toBe(0);
    expect(summary.keysBalance).toBe(1); // Zero discoveries means no pending discovery-tier keys.
    expect(JSON.stringify(summary)).not.toContain("Indice 1");
  });

  it("projects exactly the discovery-tier claim delta before and after an idempotent claim", async () => {
    const definitions = Array.from({ length: 10 }, (_, index) => ({
      ...SAMPLE_DEF,
      item_code: `slot-${index + 1}`,
      symbol_key: `sym-${index + 1}`,
      sort_order: index + 1,
    }));
    const items = Array.from({ length: 3 }, (_, index) => ({
      item_code: `slot-${index + 1}`,
      discovered_at: "2026-12-31T10:00:00Z",
      max_location_hint_level: 0,
      max_final_item_hint_level: 0,
      granted_no_hint_key: false,
      xp_awarded: 0.5,
    }));
    const stateAtTierOne = {
      user_id: "user-1",
      keys_balance: 1,
      keys_earned_total: 1,
      keys_spent_total: 0,
      last_level_key_claimed: 1,
      distinct_visit_days: 1,
      last_visit_date: "2026-12-31",
      intro_seen_at: null,
      phase_two_unlocked_at: null,
      final_solved_at: null,
      max_final_global_hint_level: 0,
    };
    const beforeClient = createFakeClient({
      definitions,
      state: stateAtTierOne,
      items,
      rpcResult: [{ already_claimed: false, claimed_level: 2, key_delta: 1, keys_balance: 2 }],
    });
    const before = await loadQuestSummaryForUser(beforeClient, "user-1");
    const firstClaim = await claimQuestLevelKeysForUser(beforeClient, "user-1");
    expect(before.keysBalance - 1).toBe(firstClaim.key_delta);
    expect(firstClaim).toMatchObject({ already_claimed: false, claimed_level: 2, key_delta: 1, keys_balance: 2 });

    const afterClient = createFakeClient({
      definitions,
      state: { ...stateAtTierOne, keys_balance: 2, keys_earned_total: 2, last_level_key_claimed: 2 },
      items,
      rpcResult: [{ already_claimed: true, claimed_level: 2, key_delta: 0, keys_balance: 2 }],
    });
    const repeatedClaim = await claimQuestLevelKeysForUser(afterClient, "user-1");
    const after = await loadQuestSummaryForUser(afterClient, "user-1");
    expect(repeatedClaim).toMatchObject({ already_claimed: true, claimed_level: 2, key_delta: 0, keys_balance: 2 });
    expect(after.keysBalance - 2).toBe(repeatedClaim.key_delta);
    expect(after.keysBalance).toBe(before.keysBalance);
  });

  it("maps hint unlock RPC output and propagates conflicts", async () => {
    const okClient = createFakeClient({
      rpcResult: [
        {
          already_unlocked: true,
          key_cost: 0,
          keys_balance: 2,
          hint_text: { fr: "Indice 1", en: "Hint 1" },
          no_hint_available: false,
        },
      ],
    });
    const result = await unlockQuestHintForUser(okClient, "user-1", {
      scope: "location",
      itemCode: "slot-alpha",
      level: 1,
    });
    expect(result.alreadyUnlocked).toBe(true);
    expect(result.keyCost).toBe(0);

    const errClient = createFakeClient({
      rpcError: { message: "insufficient keys", code: "PT409" },
    });
    await expect(
      unlockQuestHintForUser(errClient, "user-1", {
        scope: "location",
        itemCode: "slot-alpha",
        level: 2,
      }),
    ).rejects.toMatchObject({ code: "PT409" });
  });

  it("rejects invalid discovery proofs without calling the RPC", async () => {
    const client = createFakeClient({ singleDefinition: SAMPLE_DEF });
    const result = await verifyAndRecordQuestDiscoveryForUser(
      client,
      "user-1",
      { itemCode: "slot-alpha", proof: "wrong-proof" },
      SYNTHETIC_SALT,
    );
    expect(result).toEqual({ status: "invalid" });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("records valid discovery proofs through the atomic RPC", async () => {
    const client = createFakeClient({
      singleDefinition: SAMPLE_DEF,
      rpcResult: [
        {
          already_discovered: false,
          is_first_discovery: true,
          discovered_count: 1,
          total_items: 10,
          xp_awarded: 0.5,
          no_hint_key_granted: true,
          keys_balance: 2,
          display_label: { fr: "Symbole A", en: "Symbol A" },
          discovery_text: { fr: "Texte A", en: "Text A" },
          location_recall: { fr: "Lieu A", en: "Place A" },
          final_item_hint_level_1: { fr: "Final 1", en: "Final 1" },
          quote_text: null,
          quote_attribution: null,
        },
      ],
    });
    const result = await verifyAndRecordQuestDiscoveryForUser(
      client,
      "user-1",
      { itemCode: "slot-alpha", proof: "synthetic-proof" },
      SYNTHETIC_SALT,
    );
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.discovery.isFirstDiscovery).toBe(true);
      expect(result.discovery.noHintKeyGranted).toBe(true);
    }
  });

  it("enforces anonymous not_found and authenticated too_early on Phase II gate", async () => {
    const expectedSlugHash = hashQuestSecret("synthetic-gate-slug", SYNTHETIC_SALT);
    const client = createFakeClient({
      definitions: [SAMPLE_DEF],
      state: null,
      items: [],
    });
    const tooEarlyGate = {
      text: { fr: "Trop tôt", en: "Too early" },
      attribution: "Ref fictive",
    };

    const anon = await resolvePhaseTwoGateForUser({
      client,
      userId: null,
      slug: "synthetic-gate-slug",
      expectedSlugHash,
      salt: SYNTHETIC_SALT,
      tooEarlyGate,
    });
    expect(anon).toEqual({ status: "not_found" });

    const early = await resolvePhaseTwoGateForUser({
      client,
      userId: "user-1",
      slug: "synthetic-gate-slug",
      expectedSlugHash,
      salt: SYNTHETIC_SALT,
      tooEarlyGate,
    });
    expect(early).toEqual({
      status: "too_early",
      gateText: tooEarlyGate.text,
      gateAttribution: tooEarlyGate.attribution,
    });

    const unlockedClient = createFakeClient({
      definitions: [SAMPLE_DEF],
      state: {
        user_id: "user-1",
        keys_balance: 2,
        keys_earned_total: 2,
        keys_spent_total: 0,
        last_level_key_claimed: 1,
        distinct_visit_days: 1,
        last_visit_date: "2026-12-30",
        intro_seen_at: "2026-12-30T10:00:00Z",
        phase_two_unlocked_at: "2026-12-30T11:00:00Z",
        final_solved_at: null,
        max_final_global_hint_level: 1,
      },
      items: [
        {
          item_code: "slot-alpha",
          discovered_at: "2026-12-30T10:00:00Z",
          max_location_hint_level: 0,
          max_final_item_hint_level: 1,
          granted_no_hint_key: true,
          xp_awarded: 0.5,
        },
      ],
    });
    const unlocked = await resolvePhaseTwoGateForUser({
      client: unlockedClient,
      userId: "user-1",
      slug: "synthetic-gate-slug",
      expectedSlugHash,
      salt: SYNTHETIC_SALT,
      tooEarlyGate,
      finalGlobalHintsCatalog: { 1: { fr: "Global 1", en: "Global 1" } },
    });
    expect(unlocked.status).toBe("unlocked");
    if (unlocked.status === "unlocked") {
      expect(unlocked.finalGlobalHintsUnlocked).toHaveLength(1);
    }
  });
});
