import {
  loadActionOrganizerRowsForAction,
  resolveActionOrganizers,
  type ActionAccountResolutionParams,
  type ActionOrganizerResolution,
  uniqueTokens,
} from "./organizers";

export async function syncActionOrganizers(
  params: ActionAccountResolutionParams & {
    actionId: string;
    organizerAccounts?: string[] | null;
  },
): Promise<ActionOrganizerResolution> {
  const requestedAccounts = uniqueTokens(params.organizerAccounts ?? []);
  const resolution = await resolveActionOrganizers({
    supabase: params.supabase,
    creator: params.creator,
    organizerAccounts: requestedAccounts,
  });
  if (resolution.unresolvedTokens.length > 0) {
    return resolution;
  }

  const currentRows = await loadActionOrganizerRowsForAction(
    params.supabase,
    params.actionId,
  );
  const currentPrimaryId = currentRows.find((row) => row.is_primary)?.organizer_clerk_id.trim();
  // Legacy primary rows may remain until their relation is next edited. Removing
  // an organizer is now a normal action-scoped revocation; no successor is needed.
  const resolvedOrganizers = resolution.organizers.map((organizer) => ({
    ...organizer,
    // Keep an existing legacy primary unchanged; never create a new one.
    isPrimary: organizer.userId === currentPrimaryId,
  }));
  const nextOrganizers = currentPrimaryId
    ? [
        ...resolvedOrganizers.filter((organizer) => organizer.userId === currentPrimaryId),
        ...resolvedOrganizers.filter((organizer) => organizer.userId !== currentPrimaryId),
      ]
    : resolvedOrganizers;

  const replacement = await params.supabase.rpc("replace_action_organizers", {
    p_action_id: params.actionId,
    p_organizers: nextOrganizers.map((organizer) => ({
      organizer_clerk_id: organizer.userId,
      organizer_label: organizer.displayName,
      organizer_handle: organizer.handle,
      is_primary: organizer.isPrimary,
    })),
  });
  if (replacement.error) {
    throw new Error(replacement.error.message);
  }

  return { ...resolution, organizers: nextOrganizers };
}
