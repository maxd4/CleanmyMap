import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { facts, rules } from "../__tests__/reconciliation-fixtures";

const factsMock = vi.hoisted(() => vi.fn());
const persistedMock = vi.hoisted(() => vi.fn());
const profileMock = vi.hoisted(() => vi.fn());
const statsMock = vi.hoisted(() => vi.fn());
const territorialSnapshotMock = vi.hoisted(() => vi.fn());

vi.mock("../progression/gamification-facts-loader", () => ({ loadCurrentGamificationFacts: factsMock }));
vi.mock("../progression-data", () => ({ loadUserProgressionStats: statsMock }));
vi.mock("./gamification-reconciliation-profile", () => ({ loadReconciliationProfile: profileMock }));
vi.mock("../territorial-legends/reconciliation", () => ({ reconcileTerritorialLegendSnapshot: territorialSnapshotMock }));
vi.mock("./gamification-reconciliation-plan", async () => {
  const actual = await vi.importActual<typeof import("./gamification-reconciliation-plan")>("./gamification-reconciliation-plan");
  return { ...actual, loadPersistedGamificationEvents: persistedMock };
});

import { buildGamificationProfileUpdate, reconcileUserGamification, retryGamificationDailyCelebration } from "./gamification-reconciliation";

beforeEach(() => {
  vi.clearAllMocks();
  // The detailed receipt is inserted atomically by the RPC; the follow-up
  // lookup supplies its owner-scoped notification id to the daily RPC.
  factsMock.mockResolvedValue(facts);
  persistedMock.mockResolvedValue([]);
  profileMock.mockResolvedValue({
    xp_total: 0,
    xp_validated: 0,
    current_level: 0,
    potential_level: 1,
    current_applied_rules_revision: 0,
    updated_at: "2026-10-01T00:00:00.000Z",
  });
  statsMock.mockResolvedValue({});
  territorialSnapshotMock.mockResolvedValue({
    effectiveOn: "2026-11-03",
    winners: [],
    affectedUserIds: [],
    insertedProofs: 0,
    extendedPeriods: 0,
    closedPeriods: 0,
  });
});

function createRpcSupabase() {
  const rpc = vi.fn().mockResolvedValue({
    data: { status: "applied", inserted: 1, updated: 0, removed: 0 },
    error: null,
  });
  const filters = vi.fn();
  const query = {
    eq: (field: string, value: string) => { filters(field, value); return query; },
    limit: async () => ({ data: [{ id: "receipt-1" }], error: null }),
  };
  const from = vi.fn(() => ({ select: () => query }));
  return { rpc, from, filters } as unknown as SupabaseClient & { rpc: typeof rpc; from: typeof from; filters: typeof filters };
}

describe("gamification reconciliation profile refresh boundary", () => {
  it("uses the atomic RPC without receipts, celebrations or territorial mutations for an administrative rebuild", async () => {
    const supabase = createRpcSupabase();
    factsMock.mockResolvedValue({
      ...facts,
      economyV3: { policyVersion: "engagement-economy-v3", facts: [], progressions: [] },
    });
    const result = await reconcileUserGamification(supabase, "user-1", {
      rules: rules("v1", "XP_MILESTONE", 1, "mechanic-a"), rebuildV3: true,
    });
    expect(territorialSnapshotMock).not.toHaveBeenCalled();
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith("apply_gamification_reconciliation", expect.objectContaining({
      p_receipt: null, p_level_up: null, p_profile_update: expect.any(Object),
    }));
    expect(result.receipt).toBeNull();
    expect(result.dailyCelebrationPending).toBe(false);
  });

  it("does not rewrite an already converged profile or call the RPC with incomplete V3 sources", async () => {
    const supabase = createRpcSupabase();
    const currentRules = rules("v1", "XP_MILESTONE", 1, "mechanic-a");
    const options = { rules: currentRules, rebuildV3: true };
    await expect(reconcileUserGamification(supabase, "user-1", options)).rejects.toThrow("V3_CANONICAL_SOURCES_UNAVAILABLE");
    expect(supabase.rpc).not.toHaveBeenCalled();

    factsMock.mockResolvedValue({ ...facts, economyV3: { policyVersion: "engagement-economy-v3", facts: [], progressions: [] } });
    const first = await reconcileUserGamification(supabase, "user-1", options);
    persistedMock.mockResolvedValue(first.plan.expected.events.map((event, index) => ({
      id: index + 1, event_type: event.eventType, source_table: event.sourceTable, source_id: event.sourceId,
      status_phase: event.statusPhase, weight: event.weight, xp_base: event.xpBase,
      xp_awarded: event.xpAwarded, occurred_on: event.occurredOn, metadata: event.metadata,
    })));
    profileMock.mockResolvedValue({ ...buildGamificationProfileUpdate(first.plan), updated_at: "revision" });
    const second = await reconcileUserGamification(supabase, "user-1", options);
    expect(second.plan.eventsToAdd).toEqual([]);
    expect(second.plan.eventsToUpdate).toEqual([]);
    expect(supabase.rpc).toHaveBeenLastCalledWith("apply_gamification_reconciliation", expect.objectContaining({
      p_profile_update: null, p_receipt: null, p_level_up: null,
    }));
  });

  it("enqueues one owner-scoped daily celebration from a persisted ordinary receipt", async () => {
    const supabase = createRpcSupabase();
    await reconcileUserGamification(supabase, "user-1", {
      facts,
      rules: rules("v1", "XP_MILESTONE", 1, "mechanic-a"),
      refreshProfile: false,
      reasonCategory: "other",
    });

    expect(supabase.from).toHaveBeenCalledWith("app_notifications");
    expect(supabase.rpc).toHaveBeenCalledWith("enqueue_gamification_daily_celebration", {
      p_user_id: "user-1",
      p_receipt_notification_id: "receipt-1",
    });
  });

  it("loads canonical facts and profile CAS inputs when refresh is enabled", async () => {
    const supabase = createRpcSupabase();
    const result = await reconcileUserGamification(supabase, "user-1", {
      rules: rules("v1", "XP_MILESTONE", 1, "mechanic-a"),
      reasonCategory: "migration",
    });

    expect(factsMock).toHaveBeenCalledWith(supabase, "user-1", { readOnlyAuthorization: true });
    expect(territorialSnapshotMock).toHaveBeenCalledWith(supabase);
    expect(profileMock).toHaveBeenCalledWith(supabase, "user-1");
    expect(statsMock).toHaveBeenCalledWith(supabase, "user-1");
    expect(supabase.rpc).toHaveBeenCalledWith("apply_gamification_reconciliation", expect.objectContaining({
      p_expected_profile_updated_at: "2026-10-01T00:00:00.000Z",
      p_profile_update: expect.objectContaining({ current_level: 1 }),
      p_level_up: null,
    }));
    expect(result.receipt).toEqual(expect.objectContaining({ reasonCategory: "migration" }));
    expect(supabase.rpc).not.toHaveBeenCalledWith("enqueue_gamification_daily_celebration", expect.anything());
  });

  it("accepts explicit facts and an existing reconciliation id without reloading facts", async () => {
    const supabase = createRpcSupabase();
    const result = await reconcileUserGamification(supabase, "user-1", {
      facts,
      rules: rules("v1", "XP_MILESTONE", 1, "mechanic-a"),
      refreshProfile: false,
      persistReceipt: false,
    });

    expect(factsMock).not.toHaveBeenCalled();
    expect(territorialSnapshotMock).not.toHaveBeenCalled();
    expect(profileMock).not.toHaveBeenCalled();
    expect(result.receipt).toBeNull();
    expect(result.dailyCelebrationPending).toBe(false);
    expect(supabase.rpc).toHaveBeenCalledWith("apply_gamification_reconciliation", expect.objectContaining({
      p_expected_profile_updated_at: null,
      p_profile_update: null,
      p_level_up: null,
      p_receipt: null,
    }));
    expect(supabase.from).not.toHaveBeenCalledWith("app_notifications");
  });

  it("keeps an applied reconciliation successful when its daily notification fails", async () => {
    const supabase = createRpcSupabase();
    supabase.rpc
      .mockResolvedValueOnce({ data: { status: "applied", inserted: 1, updated: 0, removed: 0 }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "notification unavailable" } });

    const result = await reconcileUserGamification(supabase, "user-1", {
      facts,
      rules: rules("v1", "XP_MILESTONE", 1, "mechanic-a"),
      refreshProfile: false,
      reasonCategory: "other",
    });

    expect(result.inserted).toBe(1);
    expect(result.receipt?.reconciliationId).toBeTruthy();
    expect(result.dailyCelebrationPending).toBe(true);
    await retryGamificationDailyCelebration(supabase, "user-1", result.receipt!.reconciliationId);
    expect(supabase.from).toHaveBeenCalledWith("app_notifications");
    expect(supabase.rpc).toHaveBeenCalledTimes(3);
    expect(supabase.rpc).toHaveBeenNthCalledWith(1, "apply_gamification_reconciliation", expect.anything());
    expect(supabase.rpc).toHaveBeenNthCalledWith(3, "enqueue_gamification_daily_celebration", {
      p_user_id: "user-1",
      p_receipt_notification_id: "receipt-1",
    });
    expect(supabase.filters).toHaveBeenCalledWith("user_id", "user-1");
    expect(supabase.filters).toHaveBeenCalledWith("payload->>reconciliationId", result.receipt!.reconciliationId);
    expect(supabase.rpc.mock.calls.filter(([name]) => name === "apply_gamification_reconciliation")).toHaveLength(1);
  });

  it("refuses an ambiguous retry receipt without calling the celebration RPC", async () => {
    const rpc = vi.fn();
    const query = {
      eq: () => query,
      limit: async () => ({ data: [{ id: "receipt-1" }, { id: "receipt-2" }], error: null }),
    };
    const supabase = { rpc, from: vi.fn(() => ({ select: () => query })) } as unknown as SupabaseClient;

    await expect(retryGamificationDailyCelebration(supabase, "user-1", "ambiguous-key"))
      .rejects.toThrow("introuvable ou ambigu");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not announce a stable profile and keeps pending legacy XP in the atomic profile payload", async () => {
    const supabase = createRpcSupabase();
    profileMock.mockResolvedValue({
      xp_total: 3,
      xp_validated: 3,
      current_level: 2,
      potential_level: 2,
      current_applied_rules_revision: 1,
      updated_at: "2026-10-02T00:00:00.000Z",
    });
    persistedMock.mockResolvedValue([{
      id: 99,
      event_type: "sensitive_zone_milestone",
      source_table: "sensitive_zone_progression",
      source_id: "legacy-1",
      status_phase: "pending",
      weight: 1,
      xp_base: 3,
      xp_awarded: 3,
      occurred_on: "2026-01-01",
      metadata: {},
    }]);

    await reconcileUserGamification(supabase, "user-1", {
      rules: rules("v1", "NON_GAMIFIED", 0, "mechanic-a"),
      reasonCategory: "account_rebuild",
    });
    expect(supabase.rpc).not.toHaveBeenCalledWith("enqueue_gamification_daily_celebration", expect.anything());
    expect(supabase.rpc).toHaveBeenCalledWith("apply_gamification_reconciliation", expect.objectContaining({
      p_profile_update: expect.objectContaining({ xp_pending: 3, xp_validated: 0 }),
      p_level_up: null,
    }));
  });
});
