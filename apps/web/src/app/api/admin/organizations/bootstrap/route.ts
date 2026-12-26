import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { requireAdminAccess } from "@/lib/authz";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActionOrganizer } from "@/lib/actions/organizer-directory-registry";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";

export const runtime = "nodejs";
type BootstrapQueueRow = {
  entry_id: string;
  organization_name: string;
  organization_type: "entreprise" | "commerce" | "association";
  legal_identity: string | null;
  submitted_by_clerk_id: string;
};
// Explicit administrator verification, separate from ordinary partner publication.
const schema = z.object({ entryId: z.string().trim().min(1).max(255), organizerRef: z.string().trim().min(1).max(255), mandateVerified: z.literal(true), cleanMyMapFounderVerified: z.boolean().optional(), requestId: z.string().uuid() }).strict();
const reviewSchema = z.object({ claimId: z.string().uuid(), approve: z.boolean(),
  organizerRef: z.string().trim().min(1).max(255).nullable(), mandateVerified: z.boolean(),
  founderVerified: z.boolean().default(false), requestId: z.string().uuid() }).strict();
// Justification: mandate and applicant identity data must never enter a shared cache.
function json(body: unknown, status = 200) { return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }); }

type ClaimReview = z.infer<typeof reviewSchema>;
type BootstrapRequest = z.infer<typeof schema>;
type BootstrapClient = ReturnType<typeof getSupabaseServerClient>;
type AcceptedBootstrapSource = {
  submitted_by_user_id: string;
  status: string;
  organization_type: string;
  legal_identity: string | null;
  organization_name: string;
};

async function loadAcceptedBootstrapSource(
  client: BootstrapClient,
  request: BootstrapRequest,
): Promise<{ source: AcceptedBootstrapSource } | { response: Response }> {
  const entry = await client.from("partner_annuaire_entries").select("source_request_id,publication_status")
    .eq("id", request.entryId).maybeSingle();
  if (entry.error) return { response: json({ error: "Source indisponible." }, 503) };
  if (!entry.data || entry.data.publication_status !== "accepted") {
    return { response: json({ error: "Mandat non admissible." }, 409) };
  }

  const source = await client.from("partner_onboarding_requests")
    .select("submitted_by_user_id,status,organization_type,legal_identity,organization_name")
    .eq("id", entry.data.source_request_id).maybeSingle();
  if (source.error) return { response: json({ error: "Source indisponible." }, 503) };
  if (!source.data || source.data.status !== "accepted"
    || !["entreprise", "commerce", "association"].includes(source.data.organization_type)
    || source.data.legal_identity !== request.organizerRef) {
    return { response: json({ error: "Mandat non admissible." }, 409) };
  }
  return { source: source.data };
}

async function resolveVerifiedBootstrapOrganizer(
  client: BootstrapClient,
  source: AcceptedBootstrapSource,
  request: BootstrapRequest,
): Promise<{ organizerId: string } | { response: Response }> {
  const organizer = await resolveActionOrganizer({
    supabase: client,
    organizerType: source.organization_type === "association" ? "association" : "company",
    organizerId: request.organizerRef,
  });
  if (organizer.organizerId !== request.organizerRef) {
    return { response: json({ error: "Référence non vérifiée." }, 409) };
  }
  return { organizerId: organizer.organizerId };
}

async function cleanMyMapFounderReportResponse(client: BootstrapClient, organizationId: string) {
  const persistedReport = await client.from("organization_environmental_reports")
    .select("id, organization_environmental_report_versions!inner(version, source)")
    .eq("organization_id", organizationId)
    .eq("organization_environmental_report_versions.version", 1)
    .eq("organization_environmental_report_versions.source", "cleanmymap_2027")
    .limit(1)
    .maybeSingle();
  if (persistedReport.error) return json({ organizationId, founderReportInitialized: null, pendingReportRecovery: null });
  const founderReportInitialized = Boolean(persistedReport.data?.id);
  return json({ organizationId, founderReportInitialized, pendingReportRecovery: !founderReportInitialized });
}

async function reviewClaim(client: BootstrapClient, claim: ClaimReview, userId: string): Promise<Response> {
  if (claim.approve && (!claim.mandateVerified || !claim.organizerRef)) return json({ error: "Mandat vérifié requis." }, 400);
  const queue = await client.rpc("list_organization_directory_claims");
  const row = (queue.data as { claim_id: string; claimant: string; organization_type: string; organization_name: string; legal_identity: string | null }[] | null)
    ?.find((item) => item.claim_id === claim.claimId);
  if (queue.error || !row) return json({ error: "Demande indisponible." }, 409);
  if (claim.approve) {
    const founderIdentityMatches = !claim.founderVerified || row.organization_name.trim().toLowerCase() === "cleanmymap";
    if (!founderIdentityMatches || row.legal_identity !== claim.organizerRef) return json({ error: "Identité incompatible." }, 409);
    await (await clerkClient()).users.getUser(row.claimant);
    const organizer = await resolveActionOrganizer({
      supabase: client,
      organizerType: row.organization_type === "association" ? "association" : "company",
      organizerId: claim.organizerRef,
    });
    if (organizer.organizerId !== claim.organizerRef) return json({ error: "Référence non vérifiée." }, 409);
  }
  const { error } = await client.rpc("review_organization_directory_claim", {
    p_claim: claim.claimId,
    p_ref: claim.organizerRef,
    p_admin: userId,
    p_approve: claim.approve,
    p_request: claim.requestId,
    p_founder: claim.approve && claim.founderVerified,
  });
  return error ? json({ error: "Vérification refusée." }, error.code === "42501" ? 403 : 409) : json({ ok: true });
}

async function bootstrapAcceptedEntry(client: BootstrapClient, request: BootstrapRequest, userId: string): Promise<Response> {
  const sourceResult = await loadAcceptedBootstrapSource(client, request);
  if ("response" in sourceResult) return sourceResult.response;
  const { source } = sourceResult;
  const isCleanMyMap = source.organization_name.trim().toLowerCase() === "cleanmymap";
  if (request.cleanMyMapFounderVerified && !isCleanMyMap) return json({ error: "Identité incompatible." }, 409);
  const organizer = await resolveVerifiedBootstrapOrganizer(client, source, request);
  if ("response" in organizer) return organizer.response;
  await (await clerkClient()).users.getUser(source.submitted_by_user_id);
  const { data, error } = await client.rpc("bootstrap_organization_atomic", {
    p_entry: request.entryId,
    p_ref: organizer.organizerId,
    p_actor: userId,
    p_request: request.requestId,
    p_founder: Boolean(request.cleanMyMapFounderVerified),
  });
  if (error) return json({ error: "Activation non aboutie." }, error.code === "42501" ? 403 : error.code === "23505" || error.code === "22023" ? 409 : 503);
  if (!isCleanMyMap) return json({ organizationId: data, founderReportInitialized: false, pendingReportRecovery: false });
  return cleanMyMapFounderReportResponse(client, data);
}

export async function GET(request: Request) {
  const access = await requireAdminAccess();
  if (!access.ok) return json({ error: "Accès refusé." }, access.status);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 10, window: 60 });
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }

  try {
    const client = getSupabaseServerClient(true);
    if (new URL(request.url).searchParams.get("view") === "claims") {
      const { data, error } = await client.rpc("list_organization_directory_claims");
      if (error) return json({ error: "Demandes indisponibles." }, 503);
      const rows = (data ?? []) as { claim_id: string; entry_id: string; claimant: string; organization_name: string; organization_type: string; legal_identity: string | null }[];
      const ids = [...new Set(rows.slice(0,100).map(row => row.claimant))];
      const users = ids.length ? (await (await clerkClient()).users.getUserList({ userId: ids, limit: ids.length })).data : [];
      return json({ claims: rows.slice(0,100).map(row => {
        const user = users.find(item => item.id === row.claimant);
        return { claimId: row.claim_id, entryId: row.entry_id, name: row.organization_name, type: row.organization_type,
          legalIdentity: row.legal_identity, email: user?.emailAddresses.find(e => e.id === user.primaryEmailAddressId)?.emailAddress ?? null,
          accountAvailable: Boolean(user) };
      }), hasMore: rows.length > 100 });
    }
    const { data: queue, error } = await client.rpc("list_organization_bootstrap_queue");
    if (error) return json({ error: "Demandes indisponibles." }, 503);
    const rows = (queue ?? []) as BootstrapQueueRow[];
    const accountIds = [...new Set(rows.slice(0, 100).map((row) => row.submitted_by_clerk_id))];
    const users = accountIds.length
      ? (await (await clerkClient()).users.getUserList({ userId: accountIds, limit: accountIds.length })).data
      : [];
    const userById = new Map(users.map((user) => [user.id, user]));
    const applications = rows.slice(0, 100).map((row) => {
      const account = userById.get(row.submitted_by_clerk_id) ?? null;
      const primaryEmail = account?.emailAddresses.find((email) => email.id === account.primaryEmailAddressId);
      return {
        entryId: row.entry_id,
        organizationName: row.organization_name,
        legalIdentity: row.legal_identity,
        organizationType: row.organization_type,
        applicantEmail: primaryEmail?.emailAddress ?? null,
        applicantAccountAvailable: account !== null,
      };
    });
    return json({ applications, hasMore: rows.length > 100 });
  } catch {
    return json({ error: "Demandes indisponibles." }, 503);
  }
}

export async function POST(request: Request) {
  const access = await requireAdminAccess();
  if (!access.ok) return json({ error: "Accès refusé." }, access.status);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 5, window: 60 });
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const body: unknown = await request.json().catch(() => null);
  const review = reviewSchema.safeParse(body);
  if (review.success) {
    try {
      const client = getSupabaseServerClient(true);
      return await reviewClaim(client, review.data, access.userId);
    } catch { return json({ error: "Vérification indisponible." }, 503); }
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: "Mandat vérifié et référence obligatoires." }, 400);
  try {
    const client = getSupabaseServerClient(true);
    return await bootstrapAcceptedEntry(client, parsed.data, access.userId);
  } catch { return json({ error: "Activation non aboutie." }, 503); }
}
