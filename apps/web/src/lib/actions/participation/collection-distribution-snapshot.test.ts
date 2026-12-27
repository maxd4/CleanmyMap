import { describe, expect, it } from "vitest";
import { CollectionDistributionError, parseCollectionDistribution } from "./collection-distribution-snapshot";

const participantId = "11111111-1111-4111-8111-111111111111";
const wasteEligibleParticipantId = "33333333-3333-4333-8333-333333333333";
const organizationId = "22222222-2222-4222-8222-222222222222";
type SnapshotInput = {
  revision: string;
  action: {
    waste_kg: number | null;
    cigarette_butts: number | null;
    collectors_count: number | null;
    notes: string | null;
    collection_eligibility_version?: "metric-eligibility-v1";
  };
  participants: Array<{
    id: string;
    user_id: string;
    participation_status: string;
    collection_status?: "collected" | "not_collected" | null;
    collection_eligibility_by_metric?: { waste: "yes" | "no" | "unknown"; butts: "yes" | "no" | "unknown" };
    individual_waste_kg?: number;
    individual_cigarette_butts_count?: number;
  }>;
  structures: Array<{ key: string; entryId: string; organizationId: string | null }>;
  decisions: Array<{
    participant_id: string;
    revision: number;
    decision: "collective" | "personal" | "organization";
    organization_id: string | null;
    contribution_origin: "internal" | "external" | null;
    actor?: string;
    created_at?: string;
  }>;
  options: Array<{ id: string; name: string | null }>;
  organizationRole: "organizer" | "coorganizer" | null;
};

function snapshot(): SnapshotInput {
  return {
    revision: "a".repeat(32),
    action: { waste_kg: 12, cigarette_butts: 9, collectors_count: 1, notes: null },
    participants: [{ id: participantId, user_id: "member", participation_status: "confirmed",
      collection_status: "collected", individual_waste_kg: 4, individual_cigarette_butts_count: 3 }],
    structures: [{ key: organizationId, entryId: "directory", organizationId }],
    decisions: [{ participant_id: participantId, revision: 2, decision: "organization", organization_id: organizationId,
      contribution_origin: "external", actor: "member", created_at: "2026-01-01" }],
    options: [{ id: organizationId, name: null }], organizationRole: "coorganizer",
  };
}

describe("collection distribution snapshot", () => {
  it("uses SQL identities and computes exact quantities only in TypeScript", () => {
    const ids = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333",
    ];
    const organization = "44444444-4444-4444-8444-444444444444";
    const view = parseCollectionDistribution({
      revision: "a".repeat(32),
      action: { waste_kg: 1, cigarette_butts: 5, collectors_count: 0, notes: null },
      participants: [], decisions: [], options: [], organizationRole: null,
      structures: ids.map((key, index) => ({ key, entryId: "entry-" + index, organizationId: index === 0 ? organization : null })),
    }, "action");
    expect(view.source.structures[0]?.organizationId).toBe(organization);
    const waste = view.projection.wasteKg.organizations;
    const butts = view.projection.butts.organizations;
    expect(waste.get("org:" + organization)?.effective).toBe(0.333334);
    expect([...waste.values()].reduce((sum, item) => sum + Math.round(item.effective * 1_000_000), 0)).toBe(1_000_000);
    expect([...butts.values()].reduce((sum, item) => sum + item.effective, 0)).toBe(5);
    expect(view.projection.wasteKg.unassigned).toBe(0);
  });

  it("rejects a snapshot that drops the organization identity field", () => {
    expect(() => parseCollectionDistribution({
      revision: "a".repeat(32), action: { waste_kg: null, cigarette_butts: null, collectors_count: null, notes: null },
      participants: [], decisions: [], options: [], organizationRole: null,
      structures: [{ key: "11111111-1111-4111-8111-111111111111", entryId: "entry" }],
    }, "action")).toThrow();
  });

  it("preserves decisions, provenance and organization identity from the SQL snapshot", () => {
    const view = parseCollectionDistribution(snapshot(), "action");
    expect(view.organizationRole).toBe("coorganizer");
    expect(view.options).toEqual([{ id: organizationId, name: null }]);
    expect(view.source.participants[0]).toMatchObject({ decision: "organization", organizationId,
      revision: 2, decisionActor: "member", decisionAt: "2026-01-01", origin: "external" });
    expect(view.projection.wasteKg.organizations.get("org:" + organizationId)).toMatchObject({ received: 4, external: 4, effective: 12 });
    expect(view.projection.butts.organizations.get("org:" + organizationId)?.effective).toBe(9);
  });

  it("reads the explicit metric eligibility version without rewriting unknown legacy rows", () => {
    const input = structuredClone(snapshot());
    input.action.collection_eligibility_version = "metric-eligibility-v1";
    input.action.waste_kg = 10;
    input.action.cigarette_butts = 8;
    input.action.collectors_count = null;
    input.participants = [
      { id: participantId, user_id: "measured", participation_status: "confirmed", collection_status: null,
        collection_eligibility_by_metric: { waste: "unknown", butts: "unknown" }, individual_waste_kg: 4 },
      { id: wasteEligibleParticipantId, user_id: "waste", participation_status: "confirmed", collection_status: null,
        collection_eligibility_by_metric: { waste: "yes", butts: "no" } },
    ];
    input.decisions = [];

    const view = parseCollectionDistribution(input, "action");
    expect(view.source.attributionVersion).toBe("metric-eligibility-v1");
    expect(view.source.participants[0]?.collection_status).toBeNull();
    expect(view.source.participants[0]?.collectionEligibility).toEqual({ waste: "unknown", butts: "unknown" });
    expect(view.projection.wasteKg.historical.get(participantId)).toBe(4);
    expect(view.projection.butts.historical.has(participantId)).toBe(false);
    expect(view.projection.wasteKg.historical.get(wasteEligibleParticipantId)).toBeUndefined();
    expect(view.projection.wasteKg.historical.has(wasteEligibleParticipantId)).toBe(false);
    expect(view.projection.butts.historical.has(wasteEligibleParticipantId)).toBe(false);
  });

  it("rejects duplicate confirmed identities while allowing unrelated pending registrations", () => {
    const input = snapshot();
    input.participants.push({ ...input.participants[0], id: organizationId, participation_status: "pending" });
    expect(() => parseCollectionDistribution(input, "action")).not.toThrow();
    input.participants[1].participation_status = "confirmed";
    expect(() => parseCollectionDistribution(input, "action")).toThrow(CollectionDistributionError);
  });

  it("rejects invalid revisions, negative quantities and oversized participant lists", () => {
    const input = snapshot();
    expect(() => parseCollectionDistribution({ ...input, revision: "stale" }, "action")).toThrow();
    expect(() => parseCollectionDistribution({ ...input, action: { ...input.action, waste_kg: -1 } }, "action")).toThrow();
    expect(() => parseCollectionDistribution({ ...input, participants: Array(1001).fill(input.participants[0]) }, "action")).toThrow();
  });
});
