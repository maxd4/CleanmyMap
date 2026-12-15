import { allocateActionParticipantImpact, toIndividualImpactMeasurement, type IndividualImpactRow } from "./individual-impact";

export type DistributionDecision = "collective" | "personal" | "organization";
export type DistributionParticipant = {
  id: string;
  user_id: string;
  participation_status: string;
  collection_status: "collected" | "not_collected" | null;
  measurement: IndividualImpactRow;
  decision: DistributionDecision | null;
  organizationId: string | null;
  revision: number;
  decisionActor?: string | null;
  decisionAt?: string | null;
  origin?: "internal" | "external" | null;
};
export type DistributionStructure = { key: string; entryId: string; organizationId: string | null };
export type DistributionSource = {
  wasteKg: number | null;
  butts: number | null;
  collectorsCount: number | null;
  attributionVersion: "collectors-v1" | null;
  structures: DistributionStructure[];
  participants: DistributionParticipant[];
};
export type DistributionMetric = {
  physical: number | null;
  historical: Map<string, number>;
  provenance: Map<string, "individual" | "quote_part">;
  personal: Map<string, number>;
  organizations: Map<string, { historical: number; collective: number; received: number; internal: number; external: number; effective: number }>;
  unassigned: number | null;
};

const scales = { wasteKg: 1_000_000, butts: 1 } as const;
type Metric = keyof typeof scales;

// Largest remainders preserve the canonical total at the published precision.
// Stable identifiers resolve ties independently of database row order.
function integerShares(total: number, weights: { id: string; value: number }[]): Map<string, number> {
  const result = new Map<string, number>();
  if (!weights.length) return result;
  const floors = weights.map(({ id, value }) => ({ id, floor: Math.floor(value), fraction: value - Math.floor(value) }));
  let remaining = total - floors.reduce((sum, item) => sum + item.floor, 0);
  floors.sort((a, b) => b.fraction - a.fraction || a.id.localeCompare(b.id, "en"));
  for (const item of floors) {
    const extra = remaining > 0 ? 1 : 0;
    result.set(item.id, item.floor + extra);
    remaining -= extra;
  }
  if (remaining !== 0) throw new Error("Distribution precision inconsistent");
  return result;
}

function equalShares(total: number, ids: string[]): Map<string, number> {
  const sorted = [...ids].sort();
  if (!sorted.length) return new Map();
  const base = Math.floor(total / sorted.length);
  const remainder = total % sorted.length;
  return new Map(sorted.map((id, index) => [id, base + (index < remainder ? 1 : 0)]));
}

export function projectCollectionDistribution(source: DistributionSource): Record<Metric, DistributionMetric> {
  const participants = source.participants.filter(p => p.participation_status === "confirmed" && p.collection_status !== "not_collected");
  if (new Set(participants.map(p => p.id)).size !== participants.length ||
      new Set(source.structures.map(s => s.entryId)).size !== source.structures.length) throw new Error("Duplicate source identity");
  const proven = new Set(participants.filter(p => {
    const measurement = toIndividualImpactMeasurement(p.measurement);
    return p.collection_status === "collected" || measurement?.wasteKg != null || measurement?.comparableButtsCount != null;
  }).map(p => p.id));
  const allocations = allocateActionParticipantImpact({
    totalWasteKg: source.wasteKg, totalCigaretteButts: source.butts,
    collectorsCount: source.collectorsCount, collectionAttributionVersion: source.attributionVersion,
    participants: participants.map(p => ({ id: p.id, participationStatus: p.participation_status,
      collectionStatus: p.collection_status, measurement: toIndividualImpactMeasurement(p.measurement) })),
  });
  const project = (metric: Metric): DistributionMetric => {
    const scale = scales[metric];
    const raw = metric === "wasteKg" ? source.wasteKg : source.butts;
    const empty = (): DistributionMetric => ({ physical: raw, historical: new Map(), provenance: new Map(), personal: new Map(), organizations: new Map(), unassigned: null });
    if (raw === null) {
      const result = empty();
      for (const [id, allocation] of allocations) {
        const value = metric === "wasteKg" ? allocation.wasteKg : allocation.cigaretteButts;
        const kind = metric === "wasteKg" ? allocation.wasteKind : allocation.cigaretteButtsKind;
        const inconsistent = metric === "wasteKg" ? allocation.wasteInconsistent : allocation.cigaretteButtsInconsistent;
        if (proven.has(id) && kind === "individual" && value !== null && !inconsistent) {
          result.historical.set(id, value); result.provenance.set(id, kind);
        }
      }
      return result;
    }
    if (!Number.isFinite(raw) || raw < 0 || !Number.isSafeInteger(Math.round(raw * scale)) ||
        Math.abs(raw * scale - Math.round(raw * scale)) > 0.00001) return empty();
    const total = Math.round(raw * scale);
    const values: { id: string; value: number }[] = [];
    for (const p of participants) {
      const a = allocations.get(p.id);
      if (!a || (metric === "wasteKg" ? a.wasteInconsistent : a.cigaretteButtsInconsistent)) return empty();
      const value = metric === "wasteKg" ? a.wasteKg : a.cigaretteButts;
      if (value !== null && proven.has(p.id)) values.push({ id: p.id, value: value * scale });
    }
    const sum = values.reduce((n, item) => n + item.value, 0);
    if (sum > total + 0.00001) return empty();
    const shares = integerShares(Math.min(total, Math.round(sum)), values);
    const historical = new Map([...shares].map(([id, n]) => [id, n / scale]));
    const provenance: DistributionMetric["provenance"] = new Map();
    for (const id of historical.keys()) {
      const a = allocations.get(id);
      const kind = metric === "wasteKg" ? a?.wasteKind : a?.cigaretteButtsKind;
      if (kind === "individual" || kind === "quote_part") provenance.set(id, kind);
    }
    const personal = new Map<string, number>();
    const orgs: DistributionMetric["organizations"] = new Map();
    let transferred = 0;
    for (const p of participants) {
      const n = shares.get(p.id);
      if (n === undefined || !p.decision || p.decision === "collective") continue;
      if (p.decision === "personal") personal.set(p.id, n / scale);
      else if (p.organizationId) {
        const key = "org:" + p.organizationId;
        const org = orgs.get(key) ?? { historical: 0, collective: 0, received: 0, internal: 0, external: 0, effective: 0 };
        org.received += n;
        if (p.origin === "internal") org.internal += n;
        if (p.origin === "external") org.external += n;
        orgs.set(key, org);
      } else continue;
      transferred += n;
    }
    const keys = source.structures.map(s => "entry:" + s.entryId);
    const initial = equalShares(total, keys);
    const collective = equalShares(total - transferred, keys);
    for (const s of source.structures) {
      const key = "entry:" + s.entryId;
      const orgKey = s.organizationId ? "org:" + s.organizationId : key;
      const org = orgs.get(orgKey) ?? { historical: 0, collective: 0, received: 0, internal: 0, external: 0, effective: 0 };
      org.historical += initial.get(key) ?? 0;
      org.collective += collective.get(key) ?? 0;
      orgs.set(orgKey, org);
    }
    const organizations = new Map([...orgs].map(([key, o]) => [key, {
      historical: o.historical / scale, collective: o.collective / scale,
      received: o.received / scale, internal: o.internal / scale, external: o.external / scale, effective: (o.collective + o.received) / scale,
    }]));
    return { physical: total / scale, historical, provenance, personal, organizations,
      unassigned: (keys.length ? 0 : total - transferred) / scale };
  };
  return { wasteKg: project("wasteKg"), butts: project("butts") };
}
