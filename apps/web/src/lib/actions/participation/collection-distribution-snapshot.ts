import { z } from "zod";
import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import { buildParticipantImpactKey } from "./group-participation-impact-read";
import { projectCollectionDistribution, type DistributionSource } from "./collection-distribution";
import { projectCollectionMassDistribution } from "./collection-mass-distribution";
import type { CollectionEligibilityByMetric } from "./collection-eligibility";

const nullableNumber = z.number().finite().nonnegative().nullable();
const participant = z.object({
  id: z.string().uuid(), user_id: z.string(), participation_status: z.string(),
  collection_status: z.enum(["collected", "not_collected"]).nullable().optional(),
  collection_eligibility_by_metric: z.object({
    waste: z.enum(["yes", "no", "unknown"]),
    butts: z.enum(["yes", "no", "unknown"]),
  }).nullable().optional(),
  individual_waste_kg: z.union([z.number(), z.string()]).nullable().optional(),
  individual_waste_condition: z.string().nullable().optional(),
  individual_waste_measurement_method: z.string().nullable().optional(),
  individual_waste_normalization_version: z.string().nullable().optional(),
  individual_cigarette_butts_count: z.union([z.number(), z.string()]).nullable().optional(),
  individual_cigarette_butts_mass_kg: z.union([z.number(), z.string()]).nullable().optional(),
  individual_cigarette_butts_condition: z.string().nullable().optional(),
  individual_cigarette_butts_provenance: z.string().nullable().optional(),
  individual_cigarette_butts_conversion_version: z.string().nullable().optional(),
  individual_cigarette_butts_lots: z.unknown().optional(),
  individual_impact_measured_by: z.string().nullable().optional(),
  individual_impact_measured_at: z.string().nullable().optional(),
}).passthrough();
const snapshot = z.object({
  revision: z.string().regex(/^[a-f0-9]{32}$/),
  action: z.object({ waste_kg: nullableNumber, cigarette_butts: nullableNumber,
    collectors_count: nullableNumber, notes: z.string().nullable(),
    collection_eligibility_version: z.literal("metric-eligibility-v1").optional() }).passthrough(),
  participants: z.array(participant).max(1000),
  structures: z.array(z.object({ key: z.string().uuid(), entryId: z.string(), organizationId: z.string().uuid().nullable() })),
  decisions: z.array(z.object({ participant_id: z.string().uuid(), revision: z.number().int().positive(),
    decision: z.enum(["collective", "personal", "organization"]), organization_id: z.string().uuid().nullable(),
    actor: z.string().optional(), created_at: z.string().optional(),
    contribution_origin: z.enum(["internal", "external"]).nullable() })),
  options: z.array(z.object({ id: z.string().uuid(), name: z.string().nullable() })),
  organizationRole: z.enum(["organizer", "coorganizer"]).nullable(),
});

export class CollectionDistributionError extends Error {
  constructor(public readonly status: number) { super("Collection distribution unavailable"); }
}

export function parseCollectionDistribution(data: unknown, actionId: string) {
  const parsed = snapshot.parse(data);
  const participantKeys = parsed.participants.filter(p => p.participation_status === "confirmed")
    .map(p => buildParticipantImpactKey(actionId, p.user_id));
  if (new Set(participantKeys).size !== participantKeys.length) throw new CollectionDistributionError(409);
  const decisions = new Map(parsed.decisions.map(d => [d.participant_id, d]));
  const source: DistributionSource = {
    wasteKg: parsed.action.waste_kg, butts: parsed.action.cigarette_butts,
    collectorsCount: parsed.action.collectors_count,
    attributionVersion: parsed.action.collection_eligibility_version ??
      extractActionMetadataFromNotes(parsed.action.notes).collectionAttributionVersion ?? null,
    structures: parsed.structures,
    participants: parsed.participants.map(p => {
      const d = decisions.get(p.id);
      return { id: p.id, user_id: p.user_id, participation_status: p.participation_status,
        collection_status: p.collection_status ?? null,
        collectionEligibility: (p.collection_eligibility_by_metric ?? null) as CollectionEligibilityByMetric | null,
        measurement: p,
        decision: d?.decision ?? null, organizationId: d?.organization_id ?? null, revision: d?.revision ?? 0,
        decisionActor: d?.actor ?? null, decisionAt: d?.created_at ?? null, origin: d?.contribution_origin ?? null };
    }),
  };
  const projection = projectCollectionDistribution(source);
  const declaration = extractActionMetadataFromNotes(parsed.action.notes).wasteBreakdown?.collectionDeclaration;
  const massDistribution = projectCollectionMassDistribution(declaration, projection.wasteKg);
  const historical = projection.wasteKg.historical;
  const historicalTotal = [...historical.values()].reduce((sum, n) => sum + Math.round(n * 1_000_000), 0);
  const physical = projection.wasteKg.physical;
  const historicalMassDistribution = physical === null || projection.wasteKg.unassigned === null ? null
    : projectCollectionMassDistribution(declaration, { ...projection.wasteKg, personal: historical,
      organizations: new Map(), unassigned: (Math.round(physical * 1_000_000) - historicalTotal) / 1_000_000 });
  return { source, revision: parsed.revision, options: parsed.options, organizationRole: parsed.organizationRole,
    projection, massDistribution, historicalMassDistribution, declaration: massDistribution ? declaration ?? null : null };
}
