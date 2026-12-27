import type { SupabaseClient } from "@supabase/supabase-js";
import { persistManualParticipantDiff } from "./manual-participant-sync";
import { resolveActionAccountsByTokens, uniqueTokens } from "./organizer-account-lookup";
import type {
  ActionAccountResolutionParams,
  ActionOrganizerResolution,
  ResolvedActionParticipant,
  ResolvedActionOrganizer,
} from "./organizer-account-lookup";
export { uniqueTokens } from "./organizer-account-lookup";
export type {
  ActionAccountResolutionParams,
  ActionOrganizerResolution,
  ResolvedActionParticipant,
  ResolvedActionOrganizer,
} from "./organizer-account-lookup";

export async function resolveActionOrganizers(params: {
  supabase: SupabaseClient;
  creator: {
    userId: string;
    displayName: string;
    handle?: string | null;
    username?: string | null;
    email?: string | null;
  };
  organizerAccounts?: string[] | null;
  /** @deprecated Kept for source compatibility; creators are never implicitly organizers. */
  includeCreatorAsPrimary?: boolean;
}): Promise<ActionOrganizerResolution> {
  const organizers: ResolvedActionOrganizer[] = [];

  const unresolvedTokens: string[] = [];
  const tokens = uniqueTokens(params.organizerAccounts ?? []);
  const seen = new Set<string>();
  const selectableTokens = tokens;
  const resolution = await resolveActionAccountsByTokens({
    supabase: params.supabase,
    tokens: selectableTokens,
  });
  unresolvedTokens.push(...resolution.unresolvedTokens);

  for (const token of selectableTokens) {
    const resolved = resolution.accountsByToken.get(token);
    if (!resolved) continue;
    if (seen.has(resolved.userId)) continue;
    seen.add(resolved.userId);

    organizers.push({
      ...resolved,
      isPrimary: false,
    });
  }

  return {
    organizers,
    unresolvedTokens,
  };
}

export async function resolveActionParticipants(params: ActionAccountResolutionParams & {
  participantAccounts?: string[] | null;
  organizerIds?: string[] | null;
}): Promise<{
  participants: ResolvedActionParticipant[];
  unresolvedTokens: string[];
}> {
  const unresolvedTokens: string[] = [];
  const participants: ResolvedActionParticipant[] = [];
  const tokens = uniqueTokens(params.participantAccounts ?? []);
  const resolution = await resolveActionAccountsByTokens({ supabase: params.supabase, tokens });
  unresolvedTokens.push(...resolution.unresolvedTokens);
  const seen = new Set<string>();

  for (const token of tokens) {
    const resolved = resolution.accountsByToken.get(token);
    if (!resolved) continue;
    if (seen.has(resolved.userId)) continue;
    seen.add(resolved.userId);

    participants.push(resolved);
  }

  return {
    participants,
    unresolvedTokens,
  };
}

export async function syncActionManualParticipants(params: ActionAccountResolutionParams & {
  actionId: string;
  participantAccounts?: string[] | null;
  organizerIds?: string[] | null;
}): Promise<{
  participants: ResolvedActionParticipant[];
  unresolvedTokens: string[];
}> {
  const resolution = await resolveActionParticipants({
    supabase: params.supabase,
    creator: params.creator,
    participantAccounts: params.participantAccounts,
    organizerIds: params.organizerIds,
  });

  // A partial or failed account resolution must not be interpreted as an
  // explicit removal. Resolve the complete requested set before changing any
  // existing registration.
  if (resolution.unresolvedTokens.length === 0) {
    await persistManualParticipantDiff({
      supabase: params.supabase,
      actionId: params.actionId,
      participants: resolution.participants,
    });
  }
  return resolution;
}

export async function loadActionOrganizerRowsForAction(
  supabase: SupabaseClient,
  actionId: string,
): Promise<
  Array<{
    action_id: string;
    organizer_clerk_id: string;
    organizer_label: string;
    organizer_handle: string | null;
    is_primary: boolean;
    created_at: string;
  }>
> {
  const result = await supabase
    .from("action_organizers")
    .select(
      "action_id, organizer_clerk_id, organizer_label, organizer_handle, is_primary, created_at",
    )
    .eq("action_id", actionId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: true });

  if (result.error) {
    throw new Error(result.error.message);
  }

  return (result.data ?? []) as Array<{
    action_id: string;
    organizer_clerk_id: string;
    organizer_label: string;
    organizer_handle: string | null;
    is_primary: boolean;
    created_at: string;
  }>;
}

/** Returns only the persisted action_organizers relation. */
export async function loadCanonicalActionOrganizerIdsForAction(
  supabase: SupabaseClient,
  actionId: string,
): Promise<string[]> {
  const rows = await loadActionOrganizerRowsForAction(supabase, actionId);
  return [...new Set(rows.map((row) => row.organizer_clerk_id.trim()).filter(Boolean))];
}

/**
 * No implicit organizer default. Callers must provide an explicit account when
 * the canonical action_organizers relation is intended to be created; this
 * helper must never be used as a read-time ownership or authorization fallback.
 */
export function resolveDefaultActionOrganizerIds(params: {
  creatorUserId: string;
  creatorIsGlobalAdmin: boolean;
}): string[] {
  void params;
  // No authorization identity may be turned into an implicit organizer.
  // The caller must provide an explicit account for the canonical relation.
  return [];
}
