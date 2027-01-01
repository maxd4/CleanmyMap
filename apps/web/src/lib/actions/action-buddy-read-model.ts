import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionBuddyAvailabilityRow, ActionBuddyProposalRow, ActionBuddyRequestRow } from "@/types/database";

export const AVAILABILITY_COLUMNS = "action_id, mentor_user_id, created_at, updated_at";
export const REQUEST_COLUMNS = "id, action_id, requester_user_id, status, matched_mentor_user_id, created_at, updated_at, matched_at";
export const PROPOSAL_COLUMNS = "id, request_id, mentor_user_id, status, created_at, resolved_at";

export class ActionBuddyNotFoundError extends Error {
  constructor(message = "Action buddy resource not found.") {
    super(message);
    this.name = "ActionBuddyNotFoundError";
  }
}

export class ActionBuddyForbiddenError extends Error {
  constructor(message = "Action buddy access forbidden.") {
    super(message);
    this.name = "ActionBuddyForbiddenError";
  }
}

export class ActionBuddyConflictError extends Error {
  constructor(message = "Action buddy conflict.") {
    super(message);
    this.name = "ActionBuddyConflictError";
  }
}

export type ActionBuddyProposalView = Pick<ActionBuddyProposalRow, "id" | "status">;

export type ActionBuddyState = {
  actionId: string;
  availability: ActionBuddyAvailabilityRow | null;
  request: ActionBuddyRequestRow | null;
  proposals: ActionBuddyProposalView[];
  sentProposals: ActionBuddyProposalView[];
  receivedProposals: ActionBuddyProposalView[];
  openRequests: Array<Pick<ActionBuddyRequestRow, "id" | "created_at">>;
  matchedRequest: ActionBuddyRequestRow | null;
  matchedPartner: {
    userId: string;
    displayName: string;
    handle: string | null;
    previousHandle: string | null;
  } | null;
};

function throwDatabaseError(error: { message?: string } | null): never {
  throw new Error(error?.message || "Action buddy database operation failed.");
}

export function projectProposal(proposal: ActionBuddyProposalRow): ActionBuddyProposalView {
  return { id: proposal.id, status: proposal.status };
}

export async function loadLatestRequest(
  supabase: SupabaseClient,
  actionId: string,
  requesterUserId: string,
): Promise<ActionBuddyRequestRow | null> {
  const result = await supabase
    .from("action_buddy_requests")
    .select(REQUEST_COLUMNS)
    .eq("action_id", actionId)
    .eq("requester_user_id", requesterUserId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  return result.data as ActionBuddyRequestRow | null;
}

export async function loadRequestById(
  supabase: SupabaseClient,
  actionId: string,
  requestId: string,
): Promise<ActionBuddyRequestRow> {
  const result = await supabase
    .from("action_buddy_requests")
    .select(REQUEST_COLUMNS)
    .eq("id", requestId)
    .eq("action_id", actionId)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  if (!result.data) throw new ActionBuddyNotFoundError("Action buddy request not found.");
  return result.data as ActionBuddyRequestRow;
}

export async function loadProposal(
  supabase: SupabaseClient,
  proposalId: string,
): Promise<ActionBuddyProposalRow> {
  const result = await supabase
    .from("action_buddy_proposals")
    .select(PROPOSAL_COLUMNS)
    .eq("id", proposalId)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  if (!result.data) throw new ActionBuddyNotFoundError("Action buddy proposal not found.");
  return result.data as ActionBuddyProposalRow;
}

export async function loadAvailability(
  supabase: SupabaseClient,
  actionId: string,
  mentorUserId: string,
): Promise<ActionBuddyAvailabilityRow | null> {
  const result = await supabase
    .from("action_buddy_availability")
    .select(AVAILABILITY_COLUMNS)
    .eq("action_id", actionId)
    .eq("mentor_user_id", mentorUserId)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  return result.data as ActionBuddyAvailabilityRow | null;
}

export async function loadRequestProposals(
  supabase: SupabaseClient,
  requestId: string,
): Promise<ActionBuddyProposalRow[]> {
  const result = await supabase
    .from("action_buddy_proposals")
    .select(PROPOSAL_COLUMNS)
    .eq("request_id", requestId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (result.error) throwDatabaseError(result.error);
  return (result.data ?? []) as ActionBuddyProposalRow[];
}

export async function loadMentorProposals(
  supabase: SupabaseClient,
  actionId: string,
  mentorUserId: string,
): Promise<ActionBuddyProposalRow[]> {
  const result = await supabase
    .from("action_buddy_proposals")
    .select(`${PROPOSAL_COLUMNS}, request:action_buddy_requests!inner(action_id)`)
    .eq("mentor_user_id", mentorUserId)
    .eq("request.action_id", actionId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (result.error) throwDatabaseError(result.error);
  return (result.data ?? []).map((row) => {
    const proposal = { ...row } as ActionBuddyProposalRow & { request?: unknown };
    delete proposal.request;
    return proposal;
  });
}

export async function loadOpenRequests(
  supabase: SupabaseClient,
  actionId: string,
  excludedRequesterUserId: string,
): Promise<Array<Pick<ActionBuddyRequestRow, "id" | "created_at">>> {
  const result = await supabase
    .from("action_buddy_requests")
    .select("id, created_at")
    .eq("action_id", actionId)
    .eq("status", "open")
    .neq("requester_user_id", excludedRequesterUserId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (result.error) throwDatabaseError(result.error);
  return (result.data ?? []) as Array<Pick<ActionBuddyRequestRow, "id" | "created_at">>;
}

export async function loadMatchedRequestForMentor(
  supabase: SupabaseClient,
  actionId: string,
  mentorUserId: string,
): Promise<ActionBuddyRequestRow | null> {
  const result = await supabase
    .from("action_buddy_requests")
    .select(REQUEST_COLUMNS)
    .eq("action_id", actionId)
    .eq("status", "matched")
    .eq("matched_mentor_user_id", mentorUserId)
    .order("matched_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  return result.data as ActionBuddyRequestRow | null;
}

export async function loadMatchedPartner(
  supabase: SupabaseClient,
  currentUserId: string,
  request: ActionBuddyRequestRow | null,
): Promise<ActionBuddyState["matchedPartner"]> {
  if (!request || request.status !== "matched" || !request.matched_mentor_user_id) return null;
  const partnerUserId = request.requester_user_id === currentUserId
    ? request.matched_mentor_user_id
    : request.requester_user_id;
  const result = await supabase
    .from("public_profiles")
    .select("id, display_name, handle, previous_handle")
    .eq("id", partnerUserId)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  if (!result.data) return { userId: partnerUserId, displayName: "Membre", handle: null, previousHandle: null };
  return {
    userId: partnerUserId,
    displayName: typeof result.data.display_name === "string" && result.data.display_name.trim()
      ? result.data.display_name.trim()
      : "Membre",
    handle: typeof result.data.handle === "string" && result.data.handle.trim()
      ? result.data.handle.trim()
      : null,
    previousHandle: typeof result.data.previous_handle === "string" && result.data.previous_handle.trim()
      ? result.data.previous_handle.trim()
      : null,
  };
}
