import { describe, expect, it } from "vitest";
import { projectCollectionDistribution, type DistributionSource, type DistributionParticipant } from "./collection-distribution";

const person = (id: string, patch: Partial<DistributionParticipant> = {}): DistributionParticipant => ({
  id, user_id: id, participation_status: "confirmed", collection_status: "collected",
  measurement: {}, decision: null, organizationId: null, revision: 0, ...patch,
});
const source = (patch: Partial<DistributionSource> = {}): DistributionSource => ({
  wasteKg: 100, butts: 100, collectorsCount: 2, attributionVersion: "collectors-v1",
  structures: [{ key: "a", entryId: "a", organizationId: "A" }, { key: "b", entryId: "b", organizationId: "B" }],
  participants: [
    person("one", { measurement: { individual_waste_kg: 10, individual_cigarette_butts_count: 10 } }),
    person("two", { measurement: { individual_waste_kg: 90, individual_cigarette_butts_count: 90 } }),
  ], ...patch,
});

describe("collection distribution", () => {
  it("keeps historical shares while exclusive decisions redistribute the remainder", () => {
    const initial = source();
    initial.participants[0].decision = "personal";
    const result = projectCollectionDistribution(initial).wasteKg;
    expect(result.organizations.get("org:A")).toEqual({ historical: 50, collective: 45, received: 0, internal: 0, external: 0, effective: 45 });
    expect(result.organizations.get("org:B")?.effective).toBe(45);
    expect(result.personal.get("one")).toBe(10);
    expect(result.provenance.get("one")).toBe("individual");
    initial.participants[0].decision = "organization";
    initial.participants[0].organizationId = "A";
    const transferred = projectCollectionDistribution(initial).wasteKg;
    expect(transferred.organizations.get("org:A")?.effective).toBe(55);
    expect(transferred.organizations.get("org:B")?.effective).toBe(45);
    expect(transferred.personal.size).toBe(0);
  });

  it("reserves directory-only shares and leaves the remainder unassigned without structures", () => {
    const input = source({ structures: [{ key: "a", entryId: "directory", organizationId: null }] });
    input.participants[0].decision = "personal";
    expect(projectCollectionDistribution(input).wasteKg.organizations.get("entry:directory")?.effective).toBe(90);
    input.structures = [];
    expect(projectCollectionDistribution(input).wasteKg.unassigned).toBe(90);
  });

  it("preserves integer totals with deterministic remainders and source order independence", () => {
    const input = source({ wasteKg: 1, butts: 5, attributionVersion: null,
      participants: [person("c"), person("a"), person("b")], collectorsCount: 3 });
    const first = projectCollectionDistribution(input);
    input.participants.reverse();
    const second = projectCollectionDistribution(input);
    expect([...first.butts.historical].sort()).toEqual([...second.butts.historical].sort());
    expect(first.butts.provenance.get("a")).toBe("quote_part");
    expect([...first.butts.historical.values()].reduce((a, b) => a + b, 0)).toBe(5);
    expect([...first.wasteKg.organizations.values()].reduce((n, o) => n + o.effective, 0)).toBe(1);
  });

  it("excludes unconfirmed and non-collectors and preserves unknown or inconsistent metrics", () => {
    const input = source({ wasteKg: null, butts: 1, participants: [
      person("pending", { participation_status: "pending" }),
      person("non", { collection_status: "not_collected" }),
      person("measured", { measurement: { individual_cigarette_butts_count: 3 } }),
    ] });
    const result = projectCollectionDistribution(input);
    expect(result.wasteKg.physical).toBeNull();
    expect(result.wasteKg.unassigned).toBeNull();
    expect(result.butts.unassigned).toBeNull();
    expect(result.butts.historical.size).toBe(0);
  });

  it("retains individual history without inventing a missing physical total or assignable balance", () => {
    const input = source({ wasteKg: null });
    const result = projectCollectionDistribution(input).wasteKg;
    expect(result.historical.get("one")).toBe(10);
    expect(result.unassigned).toBeNull();
    expect(result.personal.size).toBe(0);
  });

  it("keeps internal and external receipts separate from the collective allocation", () => {
    const input = source();
    input.participants[0] = { ...input.participants[0], decision: "organization", organizationId: "A", origin: "internal" };
    input.participants[1] = { ...input.participants[1], decision: "organization", organizationId: "C", origin: "external" };
    const result = projectCollectionDistribution(input).wasteKg;
    expect(result.organizations.get("org:A")).toMatchObject({ historical: 50, collective: 0, internal: 10, effective: 10 });
    expect(result.organizations.get("org:C")).toMatchObject({ historical: 0, external: 90, effective: 90 });
    expect([...result.organizations.values()].reduce((sum, item) => sum + item.effective, 0)).toBe(100);
  });

  it("keeps unsupported physical precision unavailable", () => {
    const result = projectCollectionDistribution(source({ wasteKg: 0.0000001, butts: 1.5 }));
    expect(result.wasteKg.unassigned).toBeNull();
    expect(result.butts.unassigned).toBeNull();
  });
  it("does not treat a confirmed registration alone as a collection", () => {
    const input = source({ attributionVersion: null, participants: [person("registered", { collection_status: null })] });
    const result = projectCollectionDistribution(input).wasteKg;
    expect(result.historical.size).toBe(0);
    expect(result.organizations.get("org:A")?.effective).toBe(50);
  });
  it("does not grant credit for incomplete collector identification", () => {
    const result = projectCollectionDistribution(source({ participants: [person("one")] }));
    expect(result.wasteKg.historical.size).toBe(0);
    expect(result.wasteKg.organizations.get("org:A")?.effective).toBe(50);
  });

  it("allocates each metric only to participants explicitly eligible for that metric", () => {
    const result = projectCollectionDistribution(source({
      attributionVersion: "metric-eligibility-v1",
      wasteKg: 12,
      butts: 9,
      collectorsCount: null,
      participants: [
        person("waste-only", { collection_status: null, collectionEligibility: { waste: "yes", butts: "no" } }),
        person("butts-only", { collection_status: null, collectionEligibility: { waste: "no", butts: "yes" } }),
      ],
    }));

    expect(result.wasteKg.historical.get("waste-only")).toBe(12);
    expect(result.wasteKg.historical.has("butts-only")).toBe(false);
    expect(result.butts.historical.get("butts-only")).toBe(9);
    expect(result.butts.historical.has("waste-only")).toBe(false);
  });

  it("preserves a waste measure while leaving unknown butt eligibility unproven", () => {
    const result = projectCollectionDistribution(source({
      attributionVersion: "metric-eligibility-v1",
      wasteKg: 10,
      butts: 8,
      collectorsCount: null,
      participants: [person("measured", {
        collection_status: null,
        collectionEligibility: { waste: "unknown", butts: "unknown" },
        measurement: { individual_waste_kg: 3 },
      })],
    }));

    expect(result.wasteKg.historical.get("measured")).toBe(3);
    expect(result.butts.historical.has("measured")).toBe(false);
    expect([...result.butts.organizations.values()].reduce((sum, item) => sum + item.effective, 0)).toBe(8);
  });

  it("does not allocate either metric to explicit non-collectors", () => {
    const result = projectCollectionDistribution(source({
      attributionVersion: "metric-eligibility-v1",
      participants: [person("non", { collection_status: null, collectionEligibility: { waste: "no", butts: "no" } })],
    }));
    expect(result.wasteKg.historical.size).toBe(0);
    expect(result.butts.historical.size).toBe(0);
  });

  it("conserves wasteKg and butts across deduplicated structures preserving organizationId", () => {
    const result = projectCollectionDistribution({
      wasteKg: 100,
      butts: 60,
      collectorsCount: 1,
      attributionVersion: null,
      structures: [
        { key: "00000000-0000-4000-8000-000000000001", entryId: "unique-dir-a", organizationId: "org-a" },
        { key: "11111111-1111-4111-8111-111111111102", entryId: "unique-dir-b", organizationId: "org-b" },
      ],
      participants: [],
    });
    expect(result.wasteKg.organizations.get("org:org-a")?.effective).toBe(50);
    expect(result.wasteKg.organizations.get("org:org-b")?.effective).toBe(50);
    expect(result.butts.organizations.get("org:org-a")?.effective).toBe(30);
    expect(result.butts.organizations.get("org:org-b")?.effective).toBe(30);
  });
});
