type DirectCleanMyMapCollaborationCandidate = {
  creation_origin?: unknown;
  organizer_type?: unknown;
  organizer_id?: unknown;
  status?: unknown;
  moderation_visibility?: unknown;
  access_mode?: unknown;
  cancelled_at?: unknown;
  published_at?: unknown;
  cleanmymap_collaboration_declared?: unknown;
  cleanmymap_collaboration_confirmed_at?: unknown;
  cleanmymap_collaboration_confirmed_by_clerk_id?: unknown;
};

/** The only server predicate for exposing a direct CleanMyMap relationship. */
export function isDirectCleanMyMapCollaborationEligible(
  action: DirectCleanMyMapCollaborationCandidate | null | undefined,
): boolean {
  if (!action) return false;
  return hasNativeQualifiedIdentity(action) && isPubliclyAdmissible(action) && hasActiveConfirmedDeclaration(action);
}

function hasNativeQualifiedIdentity(action: DirectCleanMyMapCollaborationCandidate): boolean {
  const nativeOrigin = action.creation_origin === "native_cleanmymap";
  const organizerTypeQualified = typeof action.organizer_type === "string" && action.organizer_type !== "spontaneous";
  const organizerReferenceQualified = typeof action.organizer_id === "string" && action.organizer_id.trim().length > 0;
  return nativeOrigin && organizerTypeQualified && organizerReferenceQualified;
}

function isPubliclyAdmissible(action: DirectCleanMyMapCollaborationCandidate): boolean {
  const approvedVisiblePublic = action.status === "approved" &&
    action.moderation_visibility === "visible" && action.access_mode === "public";
  const notCancelledAndPublished = action.cancelled_at == null &&
    typeof action.published_at === "string" && action.published_at.length > 0;
  return approvedVisiblePublic && notCancelledAndPublished;
}

function hasActiveConfirmedDeclaration(action: DirectCleanMyMapCollaborationCandidate): boolean {
  const declared = action.cleanmymap_collaboration_declared === true;
  const moderatorAndTimePresent = typeof action.cleanmymap_collaboration_confirmed_at === "string" &&
    typeof action.cleanmymap_collaboration_confirmed_by_clerk_id === "string" &&
    action.cleanmymap_collaboration_confirmed_by_clerk_id.trim().length > 0;
  return declared && moderatorAndTimePresent;
}
