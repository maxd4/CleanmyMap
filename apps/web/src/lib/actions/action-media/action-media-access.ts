import type { SupabaseClient } from "@supabase/supabase-js";
import { canEditActionForm, canManageAction, type ActionPermissionIdentity } from "@/lib/actions/permissions";
import { loadActionFormEditorIds } from "@/lib/actions/action-form-editors";
import { loadCanonicalActionOrganizerIdsForAction } from "@/lib/actions/participation/organizers";
import type { ActionMediaPurpose } from "./action-media-contract";
import { ActionMediaError } from "./action-media-errors";

export type ActionMediaParent = {
  id: string;
  created_by_clerk_id: string;
  action_phase: "pre_action" | "post_action_complete" | null;
  status: string;
};

async function getAction(supabase: SupabaseClient, actionId: string): Promise<ActionMediaParent> {
  const result = await supabase.from("actions")
    .select("id, created_by_clerk_id, action_phase, status")
    .eq("id", actionId).maybeSingle();
  if (result.error) throw new ActionMediaError("L'action ne peut pas être vérifiée.", "storage_error");
  if (!result.data) throw new ActionMediaError("Action introuvable.", "not_found");
  return result.data as ActionMediaParent;
}

export async function assertActionAccess(params: {
  supabase: SupabaseClient;
  actionId: string;
  userId: string;
  identity: ActionPermissionIdentity | null;
  purpose?: ActionMediaPurpose;
}): Promise<ActionMediaParent> {
  const action = await getAction(params.supabase, params.actionId);
  const organizerIds = await loadCanonicalActionOrganizerIdsForAction(params.supabase, params.actionId);
  const target = { createdByClerkId: action.created_by_clerk_id, actionPhase: action.action_phase ?? undefined };
  const identity = params.identity ?? { userId: params.userId, role: null, activeRole: null };
  const allowed = params.purpose === "route_reference"
    ? canEditActionForm(identity, target, organizerIds, await loadActionFormEditorIds(params.supabase, params.actionId))
    : canManageAction(identity, target, organizerIds);
  if (!allowed) throw new ActionMediaError("Accès refusé.", "forbidden");
  if (action.status === "cancelled" || action.status === "rejected") {
    throw new ActionMediaError("Cette action ne peut plus recevoir de média.", "not_admissible");
  }
  if (params.purpose !== "route_reference" && action.action_phase !== "post_action_complete") {
    throw new ActionMediaError("Les photos de bilan ne sont pas admissibles dans l'état actuel de l'action.", "not_admissible");
  }
  return action;
}
