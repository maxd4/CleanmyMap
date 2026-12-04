import { getCurrentUserIdentity } from "@/lib/authz";
import { validationErrorResponse } from "@/lib/http/api-errors";
import { resolveActionOrganizers } from "@/lib/actions/participation/organizers";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionRow } from "@/types/database";
import type { ActionUpdateInput } from "@/lib/actions/action-update-audit";

export function validateSpontaneousOrganizerPatch(
  current: Pick<ActionRow, "organizer_type" | "action_phase">,
  parsed: ActionUpdateInput,
  persistedOrganizerIds: string[],
): Response | null {
  void current;
  void parsed;
  void persistedOrganizerIds;
  return null;
}

export async function validatePatchOrganizerAccounts({
  supabase,
  userId,
  identity,
  organizerAccounts,
}: {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  userId: string;
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>;
  organizerAccounts: string[] | undefined;
}): Promise<Response | number> {
  if (!organizerAccounts?.length) return 0;
  const resolvedIdentity = identity ?? {
    displayName: userId,
    handle: userId,
    username: userId,
    email: null,
  };
  const organizerResolution = await resolveActionOrganizers({
    supabase,
    creator: {
      userId,
      displayName: resolvedIdentity.displayName?.trim() || userId,
      handle: resolvedIdentity.handle?.trim() || null,
      username: resolvedIdentity.username?.trim() || null,
      email: resolvedIdentity.email?.trim() || null,
    },
    organizerAccounts,
  });
  if (organizerResolution.unresolvedTokens.length === 0) return organizerResolution.organizers.length;
  return validationErrorResponse({
    organizerAccounts: [
      `Comptes organisateurs introuvables: ${organizerResolution.unresolvedTokens.join(", ")}`,
    ],
  });
}
