import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCollectionDistributionAccess } from "@/lib/actions/participation/collection-distribution-access";
import { assessInterstructureCooperation } from "@/lib/gamification/progression/interstructure-cooperation";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { CollectionDistributionError, readCollectionDistribution, setCollectionDistribution } from "@/lib/actions/participation/collection-distribution.server";

export const runtime = "nodejs";
// Justification cache : les attributions dépendent du participant authentifié et des révisions courantes.
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ actionId: string }> };
const uuid = z.string().uuid();
const command = z.object({
  requestId: uuid, sourceRevision: z.string().regex(/^[a-f0-9]{32}$/), expectedRevision: z.number().int().nonnegative(),
  decision: z.enum(["collective", "personal", "organization"]), organizationId: uuid.nullable(),
  participantId: uuid.optional(), scopeOrg: uuid.optional(), reason: z.string().trim().min(1).max(500).nullable(),
}).strict().refine(c => (c.decision === "organization") === (c.organizationId !== null));

function reply(body: unknown, status = 200) {
  // Justification no-store : les décisions individuelles et leurs révisions restent privées.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
function failure(error: unknown) {
  return reply({ error: "Attribution indisponible ou modification refusée." }, error instanceof CollectionDistributionError ? error.status : 503);
}

async function readAuditDistribution(actionId: string, userId: string, participantId: string, scopeOrg: string | null) {
  const audit = await getSupabaseServerClient(true).rpc("read_collection_part_audit", {
    p_action: actionId, p_actor: userId, p_participant: participantId,
  });
  if (audit.error) return reply({ error: "Audit inaccessible." }, audit.error.code === "42501" ? 403 : 404);
  const view = await readCollectionDistribution(actionId, userId, scopeOrg);
  const entries = z.array(z.object({ revision: z.number().int() }).passthrough()).parse(audit.data);
  return reply({ sourceRevision: view.revision, expectedRevision: Math.max(0, ...entries.map(entry => entry.revision)), audit: entries });
}

async function readParticipantDistribution(actionId: string, userId: string) {
  const view = await readCollectionDistribution(actionId, userId);
  const person = view.source.participants.find(participant => participant.user_id === userId && participant.participation_status === "confirmed");
  if (!person) return reply({ error: "Participation indisponible." }, 404);
  return reply({
    cooperation: assessInterstructureCooperation(view.source)?.id ?? null,
    sourceRevision: view.revision, expectedRevision: person.revision,
    decision: person.decision ?? "collective", organizationId: person.organizationId,
    wasteKg: view.projection.wasteKg.historical.get(person.id) ?? null,
    butts: view.projection.butts.historical.get(person.id) ?? null,
    wasteKind: view.projection.wasteKg.provenance.get(person.id) ?? null,
    massBreakdown: view.massDistribution?.["personal:" + person.id] ?? null,
    historicalMassBreakdown: view.historicalMassDistribution?.["personal:" + person.id] ?? null,
    massQualification: view.massDistribution?.["personal:" + person.id] ? "proportional_estimate" : null,
    buttsKind: view.projection.butts.provenance.get(person.id) ?? null, options: view.options,
  });
}

export async function GET(request: Request, context: Context) {
  const access = await requireCollectionDistributionAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const id = uuid.safeParse((await context.params).actionId);
  const search = new URL(request.url).searchParams;
  const target = uuid.optional().safeParse(search.get("participantId") ?? undefined);
  const scope = uuid.optional().safeParse(search.get("scopeOrg") ?? undefined);
  if (!id.success || !target.success || !scope.success) return reply({ error: "Paramètres invalides." }, 400);
  try {
    return target.data
      ? await readAuditDistribution(id.data, access.userId, target.data, scope.data ?? null)
      : await readParticipantDistribution(id.data, access.userId);
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request, context: Context) {
  const access = await requireCollectionDistributionAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const id = uuid.safeParse((await context.params).actionId);
  const body = command.safeParse(await request.json().catch(() => null));
  if (!id.success || !body.success) return reply({ error: "Paramètres invalides." }, 400);
  try { return reply(await setCollectionDistribution({ ...body.data, actionId: id.data, actor: access.userId })); }
  catch (error) { return failure(error); }
}
