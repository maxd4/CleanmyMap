import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { GoalError, readReconciledCollectionBalance } from "@/lib/environmental-impact-estimator/environmental-goals.server";
import { CollectionDistributionError } from "./collection-distribution-snapshot";
import { checkCollectionDistributionError as check, readCollectionDistribution } from "./collection-distribution-read.server";
import type { DistributionDecision } from "./collection-distribution";
import { projectGoalCollectionMasses, summarizeCollectionOwnerMasses } from "@/lib/environmental-impact-estimator/collection-goal-mass-projection";

export { CollectionDistributionError };
export { readCollectionDistribution } from "./collection-distribution-read.server";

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
  // Rebuild the participant's canonical badge state after a decision or correction.
  let recognitionReconciliation: "completed" | "pending" = "pending";
  try {
    const { reconcileUserGamification } = await import("@/lib/gamification/reconciliation/gamification-reconciliation");
    await reconcileUserGamification(getSupabaseServerClient(true), person.user_id, {
      reconcileTerritorialLegends: false, persistReceipt: false, reasonCategory: "other",
    });
    recognitionReconciliation = "completed";
  } catch {
    // The existing reconciliation workflow can retry from the canonical evidence.
  }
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
    return { ...data, recognitionReconciliation, goalReconciliation: refresh.error ? "pending" : "completed" };
  } catch {
    return { ...data, recognitionReconciliation, goalReconciliation: "pending" };
  }
}

export async function readOrganizationCollectionDistribution(actor: string, organizationId: string) {
  let reconciled: Awaited<ReturnType<typeof readReconciledCollectionBalance>>;
  try {
    reconciled = await readReconciledCollectionBalance({ kind: "organization", id: organizationId }, actor);
  } catch (error) {
    if (error instanceof GoalError) throw new CollectionDistributionError(error.status);
    throw error;
  }
  const { ids, views, metrics: reconciledMetrics } = reconciled;
  const metrics = (key: "wasteKg" | "butts") => {
    let organized: number | null = 0, coorganized: number | null = 0;
    for (const view of views) {
      const physical = view.projection[key].physical;
      if (view.organizationRole === "organizer") organized = physical === null || organized === null ? null : organized + physical;
      if (view.organizationRole === "coorganizer") coorganized = physical === null || coorganized === null ? null : coorganized + physical;
    }
    let historical = 0, collective = 0, received = 0, internal = 0, external = 0, known = 0;
    for (const view of views) {
      const value = view.projection[key].organizations.get("org:" + organizationId);
      if (view.projection[key].unassigned === null) continue;
      if (!value) continue;
      known++; historical += value.historical; collective += value.collective; received += value.received;
      internal += value.internal; external += value.external;
    }
    const balanced = reconciledMetrics[key];
    return { organized, coorganized, historical: known ? historical : null, collective: known ? collective : null,
      received: known ? received : null, internal: known ? internal : null, external: known ? external : null,
      transferred: known ? historical - collective : null, effective: balanced.assigned,
      known: balanced.known, unknown: balanced.unknown,
      mobilized: balanced.mobilized, available: balanced.available };
  };
  const contributors = new Set<string>();
  let participations = 0;
  for (const view of views) {
    for (const person of view.source.participants) {
      if (person.participation_status !== "confirmed" || person.collection_status === "not_collected") continue;
      const positive = (["wasteKg", "butts"] as const).some(key =>
        view.projection[key].unassigned !== null && (view.projection[key].historical.get(person.id) ?? 0) > 0);
      if (!positive || (!view.organizationRole && !(person.decision === "organization" && person.organizationId === organizationId))) continue;
      contributors.add(person.user_id);
      participations++;
    }
  }
  const decisions = views.flatMap((view, index) => view.source.participants
    .filter(p => p.decision === "organization" && p.organizationId === organizationId)
    .map(p => ({ actionId: ids[index], participantId: p.id, sourceRevision: view.revision, expectedRevision: p.revision })));
  if (decisions.length > 1000) throw new CollectionDistributionError(400);
  return { actionCount: ids.length, uniqueContributors: contributors.size, participations, organizedCount: views.filter(v => v.organizationRole === "organizer").length,
    coorganizedCount: views.filter(v => v.organizationRole === "coorganizer").length,
    assignedMasses: summarizeCollectionOwnerMasses(projectGoalCollectionMasses(new Map(ids.map((id, i) => [id, views[i]])), "org:" + organizationId, []).available.values()),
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
  let reconciled: Awaited<ReturnType<typeof readReconciledCollectionBalance>>;
  try {
    reconciled = await readReconciledCollectionBalance({ kind: "personal" }, actor);
  } catch (error) {
    if (error instanceof GoalError) throw new CollectionDistributionError(error.status);
    throw error;
  }
  const { ids, views, metrics: reconciledMetrics } = reconciled;
  const metrics = (key: "wasteKg" | "butts") => {
    let historical = 0, known = 0;
    for (const view of views) {
      const person = view.source.participants.find(p => p.user_id === actor && p.participation_status === "confirmed");
      const value = person ? view.projection[key].historical.get(person.id) : undefined;
      if (value === undefined || !person) continue;
      known++; historical += value;
    }
    const balanced = reconciledMetrics[key];
    return { historical: known ? historical : null, assigned: balanced.assigned,
      mobilized: balanced.mobilized, available: balanced.available, known: balanced.known, unknown: balanced.unknown };
  };
  const history = views.flatMap((view, index) => {
    const person = view.source.participants.find(p => p.user_id === actor && p.participation_status === "confirmed");
    if (!person || (person.decision !== "collective" && person.decision !== "organization")) return [];
    const amount = (key: "wasteKg" | "butts") => view.projection[key].unassigned === null
      ? null : view.projection[key].historical.get(person.id) ?? null;
    const wasteKg = amount("wasteKg"), butts = amount("butts");
    if (!(wasteKg !== null && wasteKg > 0) && !(butts !== null && butts > 0)) return [];
    return [{ actionId: ids[index], decision: person.decision, organizationId: person.organizationId, wasteKg, butts }];
  });
  return { actionCount: ids.length, collectiveActionCount: history.length, history,
    assignedMasses: summarizeCollectionOwnerMasses(projectGoalCollectionMasses(new Map(ids.map((id, i) => [id, views[i]])), "personal:" + actor, []).available.values()),
    wasteKg: metrics("wasteKg"), butts: metrics("butts") };
}
