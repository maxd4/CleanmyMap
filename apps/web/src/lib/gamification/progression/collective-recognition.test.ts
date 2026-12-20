import { describe, expect, it, vi } from "vitest";
import { projectCollectionDistribution, type DistributionSource } from "@/lib/actions/participation/collection-distribution";
import { environmentalGoalRecognition } from "@/lib/environmental-impact-estimator/environmental-goal-recognition";
import { qualifiesCollectiveSpirit, loadCollectiveSpiritFacts } from "./collective-spirit-facts";
import { assessInterstructureCooperation, interstructureRecognitionId } from "./interstructure-cooperation";
import { computeExpectedGamificationState } from "./gamification-reconstruction";
import { GAMIFICATION_RULES_V1 } from "./gamification-rules";

function source(decision: "collective" | "personal" | "organization" | null): DistributionSource {
  return {
    wasteKg: 10, butts: 4, collectorsCount: 1, attributionVersion: "collectors-v1",
    structures: [{ key: "a", entryId: "11111111-1111-4111-8111-111111111111", organizationId: null }],
    participants: [{ id: "p", user_id: "u", participation_status: "confirmed", collection_status: "collected", decisionActor: "u",
      measurement: {}, decision, organizationId: decision === "organization" ? "org" : null, revision: 1 }],
  };
}
function qualifies(s: DistributionSource) {
  return qualifiesCollectiveSpirit({ source: s, projection: projectCollectionDistribution(s) }, "u");
}

describe("collective recognition", () => {
  it("recognizes either explicit collective destination without changing historical impact", () => {
    const collective = source("collective"), organization = source("organization");
    expect(qualifies(collective)).toBe(true);
    expect(qualifies(organization)).toBe(true);
    expect([...projectCollectionDistribution(collective).wasteKg.historical])
      .toEqual([...projectCollectionDistribution(organization).wasteKg.historical]);
    expect(qualifies(source(null))).toBe(false);
    expect(qualifies(source("personal"))).toBe(false);
  });
  it("rejects unconfirmed, uncollected, zero and unknown evidence", () => {
    const s = source("collective");
    s.participants[0]!.participation_status = "pending";
    expect(qualifies(s)).toBe(false);
    s.participants[0]!.participation_status = "confirmed";
    s.participants[0]!.collection_status = "not_collected";
    expect(qualifies(s)).toBe(false);
    s.participants[0]!.collection_status = "collected";
    s.wasteKg = 0; s.butts = null;
    expect(qualifies(s)).toBe(false);
  });
  it("reconstructs one stable badge without XP and keeps the recovered participation distinct", () => {
    const fact = { mechanicId: "esprit_collectif", eventType: "collective_contribution_confirmed",
      sourceTable: "action_collection_part_decisions", sourceId: "collective-spirit:u", occurredOn: "2026-12-15", xpAwarded: 0 };
    const expected = computeExpectedGamificationState("u", { userId: "u", sourceFacts: [fact, fact],
      applicableMechanicIds: ["esprit_collectif", "participation_retrouvee"] }, GAMIFICATION_RULES_V1);
    expect(expected.events).toHaveLength(1);
    expect(expected.events[0]).toMatchObject({ category: "BADGE_ONLY", xpAwarded: 0 });
    expect(expected.expectedBadges).toEqual(["esprit_collectif"]);
  });
  it("fails closed when evidence is unavailable", async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ error: { code: "503" }, data: null }) };
    await expect(loadCollectiveSpiritFacts(client as never, "u")).rejects.toThrow("unavailable");
  });
  it("preserves reconciliation on an incomplete decision snapshot", async () => {
    const actionId = "11111111-1111-4111-8111-111111111111";
    const participantId = "22222222-2222-4222-8222-222222222222";
    const client = { rpc: vi.fn(async (name: string) => name === "list_collective_spirit_evidence"
      ? { error: null, data: [{ action_id: actionId, decided_at: "2026-12-15T10:00:00Z" }] }
      : { error: null, data: {
        revision: "a".repeat(32), action: { waste_kg: 10, cigarette_butts: 4, collectors_count: 1, notes: null },
        participants: [{ id: participantId, user_id: "u", participation_status: "confirmed" }],
        structures: [], decisions: [{ participant_id: participantId, revision: 1, decision: "collective", organization_id: null, contribution_origin: null }],
        options: [], organizationRole: null,
      } }) };
    await expect(loadCollectiveSpiritFacts(client as never, "u")).rejects.toThrow("unavailable");
  });
  it("rebuilds the same one-shot identity after a destination change and removes it after revocation", async () => {
    const actionId = "11111111-1111-4111-8111-111111111111";
    const participantId = "22222222-2222-4222-8222-222222222222";
    const organizationId = "33333333-3333-4333-8333-333333333333";
    let decision: "collective" | "organization" | "personal" = "collective";
    const client = { rpc: vi.fn(async (name: string) => {
      if (name === "list_collective_spirit_evidence") return { error: null, data: decision === "personal" ? [] :
        [{ action_id: actionId, decided_at: "2026-12-15T10:00:00Z" }] };
      return { error: null, data: {
        revision: "a".repeat(32), action: { waste_kg: 10, cigarette_butts: 4, collectors_count: 1, notes: null },
        participants: [{ id: participantId, user_id: "u", participation_status: "confirmed", collection_status: "collected" }],
        structures: [{ key: organizationId, entryId: "directory-a", organizationId }],
        decisions: [{ participant_id: participantId, revision: 1, actor: "u", created_at: "2026-12-15T10:00:00Z", decision, organization_id: decision === "organization" ? organizationId : null,
          contribution_origin: null }], options: [], organizationRole: null,
      } };
    }) };
    const first = await loadCollectiveSpiritFacts(client as never, "u");
    decision = "organization";
    const second = await loadCollectiveSpiritFacts(client as never, "u");
    expect(first).toHaveLength(1);
    expect(second[0]?.sourceId).toBe(first[0]?.sourceId);
    decision = "personal";
    expect(await loadCollectiveSpiritFacts(client as never, "u")).toEqual([]);
  });
  it("rejects an administrative correction between discovery and the current snapshot", async () => {
    const actionId = "11111111-1111-4111-8111-111111111111";
    const participantId = "22222222-2222-4222-8222-222222222222";
    let actor = "admin";
    let decision = "collective";
    const client = { rpc: vi.fn(async (name: string) => name === "list_collective_spirit_evidence"
      ? { error: null, data: [{ action_id: actionId, decided_at: "2026-12-14T10:00:00Z" }] }
      : { error: null, data: {
        revision: "b".repeat(32), action: { waste_kg: 10, cigarette_butts: 4, collectors_count: 1, notes: null },
        participants: [{ id: participantId, user_id: "u", participation_status: "confirmed", collection_status: "collected" }],
        structures: [{ key: "33333333-3333-4333-8333-333333333333", entryId: "directory-a", organizationId: null }],
        decisions: [{ participant_id: participantId, revision: 2, actor, created_at: "2026-12-15T10:00:00Z",
          decision, organization_id: null, contribution_origin: null }], options: [], organizationRole: null,
      } }) };
    expect(await loadCollectiveSpiritFacts(client as never, "u")).toEqual([]);
    decision = "personal";
    expect(await loadCollectiveSpiritFacts(client as never, "u")).toEqual([]);
    actor = "u"; decision = "collective";
    const facts = await loadCollectiveSpiritFacts(client as never, "u");
    expect(facts).toHaveLength(1);
    expect(facts[0]?.occurredOn).toBe("2026-12-15");
  });
  it("counts unique selected directory identities only", () => {
    const s = source("collective");
    expect(assessInterstructureCooperation(s)).toBeNull();
    s.structures.push({ ...s.structures[0]!, key: "duplicate" },
      { key: "unresolved", entryId: "action:one:two", organizationId: null });
    expect(assessInterstructureCooperation(s)).toBeNull();
    s.structures.push({ key: "b", entryId: "directory-association", organizationId: null });
    expect(assessInterstructureCooperation(s)).toMatchObject({ id: "interstructure_cooperation", xpAwarded: 0 });
    expect(interstructureRecognitionId("a")).toBe("action-collective:a:interstructure_cooperation");
  });
});

describe("environmental goal recognition", () => {
  it("recomputes milestones after correction and target changes", () => {
    expect(environmentalGoalRecognition({ wasteKg: 100, butts: 20 }, { wasteKg: 100, butts: 20 }).complete).toBe(true);
    const corrected = environmentalGoalRecognition({ wasteKg: 200, butts: 20 }, { wasteKg: 100, butts: 5 });
    expect(corrected.complete).toBe(false);
    expect(corrected.metrics[0]?.steps).toEqual([25, 50]);
    expect(corrected.metrics[1]?.steps).toEqual([25]);
    expect(environmentalGoalRecognition({ wasteKg: 100 }, { wasteKg: 0 }).firstMobilization).toBe(false);
  });
  it("does not celebrate missing or non-quantitative targets and caps surplus", () => {
    expect(environmentalGoalRecognition({}, {}).complete).toBe(false);
    expect(environmentalGoalRecognition({ wasteKg: 100 }, null).complete).toBe(false);
    expect(environmentalGoalRecognition({ wasteKg: 100 }, { wasteKg: 200 }).metrics[0]?.percent).toBe(100);
    expect(environmentalGoalRecognition({ carbonKg: 10 } as never, { wasteKg: 2 }).firstMobilization).toBe(true);
    expect(environmentalGoalRecognition({ carbonKg: 10 } as never, { wasteKg: 2 }).complete).toBe(false);
  });
});
