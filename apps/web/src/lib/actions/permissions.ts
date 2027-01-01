import type { ActionPhase, ActionStatus } from "@/lib/actions/types";
import type { AppProfile } from "@/lib/profiles";

const ACTION_GLOBAL_ADMIN_ROLES = ["admin", "max"] as const;

type ActionGlobalAdminRole = (typeof ACTION_GLOBAL_ADMIN_ROLES)[number];

export type ActionPermissionIdentity = {
  userId: string;
  /** GRANTED_ROLE, retained for audit and attribution only. */
  role: AppProfile | null | undefined;
  /** ACTIVE_ROLE, the only role used for capability decisions. */
  activeRole: AppProfile | null | undefined;
};

export type ActionPermissionTarget = {
  createdByClerkId?: string | null;
  actionPhase?: ActionPhase | null;
  status?: ActionStatus | null;
};

function normalizeUserId(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function hasGlobalActionCapability(
  role: AppProfile | null | undefined,
): role is ActionGlobalAdminRole {
  return role != null && ACTION_GLOBAL_ADMIN_ROLES.includes(role as ActionGlobalAdminRole);
}

export function canModerateActionsGlobally(
  identity: Pick<ActionPermissionIdentity, "activeRole"> | null | undefined,
): boolean {
  return Boolean(identity && hasGlobalActionCapability(identity.activeRole));
}

export function canManageActionsGlobally(
  identity: Pick<ActionPermissionIdentity, "activeRole"> | null | undefined,
): boolean {
  return Boolean(identity && hasGlobalActionCapability(identity.activeRole));
}

export function canOverrideActionParticipants(
  identity: Pick<ActionPermissionIdentity, "activeRole"> | null | undefined,
): boolean {
  return Boolean(identity && hasGlobalActionCapability(identity.activeRole));
}

export function canManageAction(
  identity: ActionPermissionIdentity | null | undefined,
  _action: ActionPermissionTarget,
  organizerIds: string[],
): boolean {
  if (hasGlobalActionCapability(identity?.activeRole)) {
    return true;
  }

  const userId = normalizeUserId(identity?.userId);
  if (!userId) {
    return false;
  }

  return organizerIds.map((value) => value.trim()).includes(userId);
}

/**
 * Form editing is narrower than action management: an explicitly delegated
 * editor can work on the pre/post action form, but does not inherit organizer,
 * moderation, attendance, invitation, or other action-management rights.
 */
export function canEditActionForm(
  identity: ActionPermissionIdentity | null | undefined,
  action: ActionPermissionTarget,
  organizerIds: string[],
  editorIds: string[],
): boolean {
  const userId = normalizeUserId(identity?.userId);
  return Boolean(userId && (
    normalizeUserId(action.createdByClerkId) === userId ||
    organizerIds.some((organizerId) => normalizeUserId(organizerId) === userId) ||
    editorIds.some((editorId) => normalizeUserId(editorId) === userId) ||
    hasGlobalActionCapability(identity?.activeRole)
  ));
}

/** Only the creator, a coorganizer, or an active global action admin may
 * grant or revoke this action-scoped privilege. */
export function canManageActionFormEditors(
  identity: ActionPermissionIdentity | null | undefined,
  action: ActionPermissionTarget,
  organizerIds: string[],
): boolean {
  if (hasGlobalActionCapability(identity?.activeRole)) return true;
  const userId = normalizeUserId(identity?.userId);
  return Boolean(userId && (
    userId === normalizeUserId(action.createdByClerkId) ||
    organizerIds.some((organizerId) => normalizeUserId(organizerId) === userId)
  ));
}

/**
 * Retrospective ownership is relation-only. A creator without an organizer
 * relation does not gain operational write access from authorship alone.
 */
export function canManageActionByRelation(
  identity: Pick<ActionPermissionIdentity, "userId"> | null | undefined,
  _action: Pick<ActionPermissionTarget, "createdByClerkId">,
  organizerIds: string[],
): boolean {
  const userId = normalizeUserId(identity?.userId);
  if (!userId) return false;
  return organizerIds.some((organizerId) => normalizeUserId(organizerId) === userId);
}

/**
 * Dedicated administrative-requirements capability.
 * The action creator is not a substitute for an organizer relation here.
 */
export function canValidateActionAdministrativeRequirements(
  identity: Pick<ActionPermissionIdentity, "userId" | "activeRole"> | null | undefined,
  _action: ActionPermissionTarget,
  organizerIds: string[],
): boolean {
  const activeRole = identity?.activeRole;
  if (activeRole === "admin" || activeRole === "max" || activeRole === "elu") {
    return true;
  }

  const userId = identity?.userId?.trim();
  return Boolean(userId && organizerIds.some((organizerId) => organizerId.trim() === userId));
}

export function canReviewActionParticipants(
  identity: ActionPermissionIdentity | null | undefined,
  action: ActionPermissionTarget,
  organizerIds: string[],
): boolean {
  return canManageAction(identity, action, organizerIds);
}

export function canEditValidatedImpact(
  identity: Pick<ActionPermissionIdentity, "activeRole"> | null | undefined,
): boolean {
  return Boolean(identity && hasGlobalActionCapability(identity.activeRole));
}

export function canViewActionModerationAudit(
  identity: Pick<ActionPermissionIdentity, "activeRole"> | null | undefined,
): boolean {
  return Boolean(identity && hasGlobalActionCapability(identity.activeRole));
}
