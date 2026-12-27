import { allocateActionParticipantImpact, toIndividualImpactMeasurement, type IndividualImpactRow } from "./individual-impact";
import { resolveCollectionMetricEligibility, type CollectionEligibilityByMetric, type CollectionEligibilityVersion } from "./collection-eligibility";

export type DistributionDecision = "collective" | "personal" | "organization";
export type DistributionParticipant = {
  id: string;
  user_id: string;
  participation_status: string;
  collection_status: "collected" | "not_collected" | null;
  collectionEligibility?: CollectionEligibilityByMetric | null;
  measurement: IndividualImpactRow;
  decision: DistributionDecision | null;
  organizationId: string | null;
  revision: number;
  decisionActor?: string | null;
  decisionAt?: string | null;
  origin?: "internal" | "external" | null;
};
type DistributionStructure = { key: string; entryId: string; organizationId: string | null };
export type DistributionSource = {
  wasteKg: number | null;
  butts: number | null;
  collectorsCount: number | null;
  attributionVersion: CollectionEligibilityVersion | null;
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
  const participants = source.participants.filter(p => p.participation_status === "confirmed" &&
    (source.attributionVersion === "metric-eligibility-v1" || p.collection_status !== "not_collected"));
  if (new Set(participants.map(p => p.id)).size !== participants.length ||
      new Set(source.structures.map(s => s.entryId)).size !== source.structures.length) throw new Error("Duplicate source identity");
  const proven = (metric: Metric) => new Set(participants
    .filter((participant) => isParticipantProvenForMetric(participant, source.attributionVersion, metric))
    .map((participant) => participant.id));
  const allocations = allocateActionParticipantImpact({
    totalWasteKg: source.wasteKg, totalCigaretteButts: source.butts,
    collectorsCount: source.collectorsCount, collectionAttributionVersion: source.attributionVersion,
    participants: participants.map(p => ({ id: p.id, participationStatus: p.participation_status,
      collectionStatus: p.collection_status, collectionEligibility: p.collectionEligibility ?? null,
      measurement: toIndividualImpactMeasurement(p.measurement) })),
  });
  return {
    wasteKg: projectMetric(source, participants, allocations, "wasteKg", proven("wasteKg")),
    butts: projectMetric(source, participants, allocations, "butts", proven("butts")),
  };
}

function projectMetric(
  source: DistributionSource,
  participants: DistributionParticipant[],
  allocations: ReturnType<typeof allocateActionParticipantImpact>,
  metric: Metric,
  metricProven: Set<string>,
): DistributionMetric {
  const scale = scales[metric];
  const raw = metric === "wasteKg" ? source.wasteKg : source.butts;
  const empty = (): DistributionMetric => ({ physical: raw, historical: new Map(), provenance: new Map(), personal: new Map(), organizations: new Map(), unassigned: null });
  if (raw === null) {
    const result = empty();
    for (const [id, allocation] of allocations) {
      const value = metric === "wasteKg" ? allocation.wasteKg : allocation.cigaretteButts;
      const kind = metric === "wasteKg" ? allocation.wasteKind : allocation.cigaretteButtsKind;
      const inconsistent = metric === "wasteKg" ? allocation.wasteInconsistent : allocation.cigaretteButtsInconsistent;
      if (metricProven.has(id) && kind === "individual" && value !== null && !inconsistent) {
        result.historical.set(id, value); result.provenance.set(id, kind);
      }
    }
    return result;
  }
  if (!Number.isFinite(raw) || raw < 0 || !Number.isSafeInteger(Math.round(raw * scale)) ||
      Math.abs(raw * scale - Math.round(raw * scale)) > 0.00001) return empty();
  return projectKnownMetric(source, participants, allocations, metric, metricProven, raw, scale);
}

function projectKnownMetric(
  source: DistributionSource,
  participants: DistributionParticipant[],
  allocations: ReturnType<typeof allocateActionParticipantImpact>,
  metric: Metric,
  metricProven: Set<string>,
  raw: number,
  scale: number,
): DistributionMetric {
  const total = Math.round(raw * scale);
  const values: { id: string; value: number }[] = [];
  for (const participant of participants) {
    const allocation = allocations.get(participant.id);
    const inconsistent = metric === "wasteKg" ? allocation?.wasteInconsistent : allocation?.cigaretteButtsInconsistent;
    if (!allocation || inconsistent) return emptyMetric(raw);
    const value = metric === "wasteKg" ? allocation.wasteKg : allocation.cigaretteButts;
    if (value !== null && metricProven.has(participant.id)) values.push({ id: participant.id, value: value * scale });
  }
  const sum = values.reduce((n, item) => n + item.value, 0);
  if (sum > total + 0.00001) return emptyMetric(raw);
  const shares = integerShares(Math.min(total, Math.round(sum)), values);
  const historical = new Map([...shares].map(([id, n]) => [id, n / scale]));
  const provenance: DistributionMetric["provenance"] = new Map();
  for (const id of historical.keys()) {
    const allocation = allocations.get(id);
    const kind = metric === "wasteKg" ? allocation?.wasteKind : allocation?.cigaretteButtsKind;
    if (kind === "individual" || kind === "quote_part") provenance.set(id, kind);
  }
  const transferred = projectTransfers(participants, shares, scale);
  const organizations = projectOrganizations(source.structures, transferred.orgs, total, transferred.amount, scale);
  return { physical: total / scale, historical, provenance, personal: transferred.personal, organizations,
    unassigned: (source.structures.length ? 0 : total - transferred.amount) / scale };
}

function projectTransfers(
  participants: DistributionParticipant[],
  shares: Map<string, number>,
  scale: number,
): { personal: Map<string, number>; orgs: DistributionMetric["organizations"]; amount: number } {
  const personal = new Map<string, number>();
  const orgs: DistributionMetric["organizations"] = new Map();
  let amount = 0;
  for (const participant of participants) {
    const value = shares.get(participant.id);
    if (value === undefined || !participant.decision || participant.decision === "collective") continue;
    if (participant.decision === "personal") personal.set(participant.id, value / scale);
    else if (participant.organizationId) {
      const key = "org:" + participant.organizationId;
      const org = orgs.get(key) ?? emptyOrganization();
      org.received += value;
      if (participant.origin === "internal") org.internal += value;
      if (participant.origin === "external") org.external += value;
      orgs.set(key, org);
    } else continue;
    amount += value;
  }
  return { personal, orgs, amount };
}

function projectOrganizations(
  structures: DistributionSource["structures"],
  orgs: DistributionMetric["organizations"],
  total: number,
  transferred: number,
  scale: number,
): DistributionMetric["organizations"] {
  const keys = structures.map((structure) => "entry:" + structure.entryId);
  const initial = equalShares(total, keys);
  const collective = equalShares(total - transferred, keys);
  for (const structure of structures) {
    const key = "entry:" + structure.entryId;
    const orgKey = structure.organizationId ? "org:" + structure.organizationId : key;
    const org = orgs.get(orgKey) ?? emptyOrganization();
    org.historical += initial.get(key) ?? 0;
    org.collective += collective.get(key) ?? 0;
    orgs.set(orgKey, org);
  }
  return new Map([...orgs].map(([key, org]) => [key, {
    historical: org.historical / scale, collective: org.collective / scale,
    received: org.received / scale, internal: org.internal / scale, external: org.external / scale,
    effective: (org.collective + org.received) / scale,
  }]));
}

function emptyMetric(raw: number | null): DistributionMetric {
  return { physical: raw, historical: new Map(), provenance: new Map(), personal: new Map(), organizations: new Map(), unassigned: null };
}

function emptyOrganization() {
  return { historical: 0, collective: 0, received: 0, internal: 0, external: 0, effective: 0 };
}

function isParticipantProvenForMetric(
  participant: DistributionParticipant,
  version: CollectionEligibilityVersion | null,
  metric: Metric,
): boolean {
  const domainMetric = metric === "wasteKg" ? "waste" : "butts";
  const eligibility = resolveCollectionMetricEligibility(version, participant.collectionEligibility,
    participant.collection_status, domainMetric);
  const measurement = toIndividualImpactMeasurement(participant.measurement);
  return eligibility === "yes" || (metric === "wasteKg"
    ? measurement?.wasteKg != null
    : measurement?.comparableButtsCount != null);
}
