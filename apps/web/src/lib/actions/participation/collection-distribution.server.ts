import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import { buildParticipantImpactKey } from "./group-participation-impact-read";
import { projectCollectionDistribution, type DistributionDecision, type DistributionSource } from "./collection-distribution";

const nullableNumber = z.number().finite().nonnegative().nullable();
const participant = z.object({
  id: z.string().uuid(), user_id: z.string(), participation_status: z.string(),
  collection_status: z.enum(["collected", "not_collected"]).nullable().optional(),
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
    collectors_count: nullableNumber, notes: z.string().nullable() }).passthrough(),
  participants: z.array(participant).max(1000),
  structures: z.array(z.object({ key: z.string().uuid(), entryId: z.string(), organizationId: z.string().uuid().nullable() })),
  decisions: z.array(z.object({ participant_id: z.string().uuid(), revision: z.number().int().positive(),
    decision: z.enum(["collective", "personal", "organization"]), organization_id: z.string().uuid().nullable(),
    contribution_origin: z.enum(["internal", "external"]).nullable() })),
  options: z.array(z.object({ id: z.string().uuid(), name: z.string().nullable() })),
  organizationRole: z.enum(["organizer", "coorganizer"]).nullable(),
});

export class CollectionDistributionError extends Error {
  constructor(public readonly status: number) { super("Collection distribution unavailable"); }
}
function check(error: { code?: string } | null) {
  if (error) throw new CollectionDistributionError(error.code === "42501" ? 403 : error.code === "PT409" ? 409 : error.code === "P0002" ? 404 : 400);
}

export async function readCollectionDistribution(actionId: string, actor: string, organizationId: string | null = null, summary = false) {
  const { data, error } = await getSupabaseServerClient(true).rpc("read_collection_distribution", {
    p_action: actionId, p_actor: actor, p_org: organizationId, p_summary: summary,
  });
  check(error);
  const parsed = snapshot.parse(data);
  const participantKeys = parsed.participants.filter(p => p.participation_status === "confirmed")
    .map(p => buildParticipantImpactKey(actionId, p.user_id));
  if (new Set(participantKeys).size !== participantKeys.length) throw new CollectionDistributionError(409);
  const decisions = new Map(parsed.decisions.map(d => [d.participant_id, d]));
  const source: DistributionSource = {
    wasteKg: parsed.action.waste_kg, butts: parsed.action.cigarette_butts,
    collectorsCount: parsed.action.collectors_count,
    attributionVersion: extractActionMetadataFromNotes(parsed.action.notes).collectionAttributionVersion ?? null,
    structures: parsed.structures,
    participants: parsed.participants.map(p => {
      const d = decisions.get(p.id);
      return { id: p.id, user_id: p.user_id, participation_status: p.participation_status,
        collection_status: p.collection_status ?? null, measurement: p,
        decision: d?.decision ?? null, organizationId: d?.organization_id ?? null, revision: d?.revision ?? 0, origin: d?.contribution_origin ?? null };
    }),
  };
  return { source, revision: parsed.revision, options: parsed.options, organizationRole: parsed.organizationRole, projection: projectCollectionDistribution(source) };
}

export async function setCollectionDistribution(input: {
  actionId: string; actor: string; participantId?: string; scopeOrg?: string;
  requestId: string; sourceRevision: string; expectedRevision: number;
  decision: DistributionDecision; organizationId: string | null; reason: string | null;
}) {
  const view = await readCollectionDistribution(input.actionId, input.actor, input.scopeOrg ?? null);
  const person = input.participantId
    ? view.source.participants.find(p => p.id === input.participantId)
    : view.source.participants.find(p => p.user_id === input.actor);
  if (!person || (!input.participantId && person.user_id !== input.actor)) throw new CollectionDistributionError(403);
  if (view.revision !== input.sourceRevision) throw new CollectionDistributionError(409);
  if (!(["wasteKg", "butts"] as const).some(key => view.projection[key].unassigned !== null && view.projection[key].historical.has(person.id)))
    throw new CollectionDistributionError(400);
  const { data, error } = await getSupabaseServerClient(true).rpc("set_collection_part_decision", {
    p_action: input.actionId, p_actor: input.actor, p_participant: person.id, p_request: input.requestId,
    p_source: input.sourceRevision, p_expected: input.expectedRevision, p_decision: input.decision,
    p_org: input.organizationId, p_reason: input.reason,
  });
  check(error);
  // The participant's decision is already committed. A failed refresh must not
  // prevent recovery; subsequent balance reads and spends reconcile again.
  try {
    const updated = await readCollectionDistribution(input.actionId, input.actor, input.scopeOrg ?? null, true);
    const values: Record<string, { wasteKg: number | null; butts: number | null }> = {};
    for (const p of updated.source.participants) {
      if (p.participation_status === "confirmed") values["personal:" + p.user_id] = { wasteKg: 0, butts: 0 };
    }
    const known = { wasteKg: updated.projection.wasteKg.unassigned !== null, butts: updated.projection.butts.unassigned !== null };
    for (const metric of ["wasteKg","butts"] as const) {
      const projection = updated.projection[metric];
      const scale = metric === "wasteKg" ? 1_000_000 : 1;
      for (const p of updated.source.participants) {
        const key = "personal:" + p.user_id;
        if (values[key]) values[key][metric] = Math.round((projection.personal.get(p.id) ?? 0) * scale);
      }
      for (const [key, org] of projection.organizations) {
        if (!key.startsWith("org:")) continue;
        const owner = "organization:" + key.slice(4);
        values[owner] ??= { wasteKg: 0, butts: 0 };
        values[owner][metric] = Math.round(org.effective * scale);
      }
    }
    const refresh = await getSupabaseServerClient(true).rpc("refresh_environmental_goal_action", {
      p_action: input.actionId, p_actor: input.actor, p_org: input.scopeOrg ?? null, p_revision: updated.revision,
      p_decisions: Object.fromEntries(updated.source.participants.map(p => [p.id, p.revision])),
      p_quantities: { known, values },
    });
    return { ...data, goalReconciliation: refresh.error ? "pending" : "completed" };
  } catch {
    return { ...data, goalReconciliation: "pending" };
  }
}

export async function readOrganizationCollectionDistribution(actor: string, organizationId: string) {
  const client = getSupabaseServerClient(true);
  const { data, error } = await client.rpc("list_collection_distribution_actions", { p_actor: actor, p_org: organizationId });
  check(error);
  const ids = z.array(z.string().uuid()).max(500).parse(data);
  const views: Awaited<ReturnType<typeof readCollectionDistribution>>[] = [];
  for (let index = 0; index < ids.length; index += 4) {
    views.push(...await Promise.all(ids.slice(index, index + 4).map(id => readCollectionDistribution(id, actor, organizationId, true))));
  }
  const metrics = (key: "wasteKg" | "butts") => {
    let organized: number | null = 0, coorganized: number | null = 0;
    for (const view of views) {
      const physical = view.projection[key].physical;
      if (view.organizationRole === "organizer") organized = physical === null || organized === null ? null : organized + physical;
      if (view.organizationRole === "coorganizer") coorganized = physical === null || coorganized === null ? null : coorganized + physical;
    }
    let historical = 0, collective = 0, received = 0, internal = 0, external = 0, effective = 0, known = 0, unknown = 0;
    for (const view of views) {
      const value = view.projection[key].organizations.get("org:" + organizationId);
      if (view.projection[key].unassigned === null) { unknown++; continue; }
      if (!value) continue;
      known++; historical += value.historical; collective += value.collective; received += value.received;
      internal += value.internal; external += value.external; effective += value.effective;
    }
    return { organized, coorganized, historical: known ? historical : null, collective: known ? collective : null,
      received: known ? received : null, internal: known ? internal : null, external: known ? external : null,
      transferred: known ? historical - collective : null, effective: known ? effective : null, known, unknown,
      mobilized: known ? 0 : null, available: known ? effective : null };
  };
  const decisions = views.flatMap((view, index) => view.source.participants
    .filter(p => p.decision === "organization" && p.organizationId === organizationId)
    .map(p => ({ actionId: ids[index], participantId: p.id, sourceRevision: view.revision, expectedRevision: p.revision })));
  if (decisions.length > 1000) throw new CollectionDistributionError(400);
  return { actionCount: ids.length, organizedCount: views.filter(v => v.organizationRole === "organizer").length,
    coorganizedCount: views.filter(v => v.organizationRole === "coorganizer").length,
    wasteKg: metrics("wasteKg"), butts: metrics("butts"), decisions };
}

export async function setExternalCollectionParts(actor: string, organizationId: string, open: boolean, requestId: string) {
  const { data, error } = await getSupabaseServerClient(true).rpc("set_external_collection_parts", {
    p_actor: actor, p_org: organizationId, p_open: open, p_request: requestId,
  });
  check(error);
  return z.boolean().parse(data);
}
export async function readExternalCollectionParts(actor: string, organizationId: string) {
  const { data, error } = await getSupabaseServerClient(true).rpc("set_external_collection_parts", { p_actor: actor, p_org: organizationId, p_open: null });
  check(error);
  return z.boolean().parse(data);
}

export async function readPersonalCollectionDistribution(actor: string) {
  const { data, error } = await getSupabaseServerClient(true).rpc("list_my_collection_distribution_actions", { p_actor: actor });
  check(error);
  const ids = z.array(z.string().uuid()).max(500).parse(data);
  const views: Awaited<ReturnType<typeof readCollectionDistribution>>[] = [];
  for (let index = 0; index < ids.length; index += 4) {
    views.push(...await Promise.all(ids.slice(index, index + 4).map(id => readCollectionDistribution(id, actor, null, true))));
  }
  const metrics = (key: "wasteKg" | "butts") => {
    let historical = 0, assigned = 0, known = 0, unknown = 0, assignedKnown = 0;
    for (const view of views) {
      const person = view.source.participants.find(p => p.user_id === actor && p.participation_status === "confirmed");
      const value = person ? view.projection[key].historical.get(person.id) : undefined;
      if (value === undefined || !person) { unknown++; continue; }
      known++; historical += value;
      if (view.projection[key].unassigned !== null) { assignedKnown++; assigned += view.projection[key].personal.get(person.id) ?? 0; }
    }
    return { historical: known ? historical : null, assigned: assignedKnown ? assigned : null,
      mobilized: assignedKnown ? 0 : null, available: assignedKnown ? assigned : null, known, unknown };
  };
  return { actionCount: ids.length, wasteKg: metrics("wasteKg"), butts: metrics("butts") };
}
