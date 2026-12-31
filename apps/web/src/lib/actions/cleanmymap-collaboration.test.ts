import { describe, expect, it } from "vitest";
import { isDirectCleanMyMapCollaborationEligible } from "./cleanmymap-collaboration";

const confirmedAction = {
  creation_origin: "native_cleanmymap",
  organizer_type: "association",
  organizer_id: "directory-org-1",
  status: "approved",
  moderation_visibility: "visible",
  access_mode: "public",
  cancelled_at: null,
  published_at: "2026-12-30T12:00:00Z",
  cleanmymap_collaboration_declared: true,
  cleanmymap_collaboration_confirmed_at: "2026-12-30T12:30:00Z",
  cleanmymap_collaboration_confirmed_by_clerk_id: "admin-1",
};

describe("isDirectCleanMyMapCollaborationEligible", () => {
  it("requires native origin, qualified organizer, public eligibility, declaration and moderation confirmation", () => {
    expect(isDirectCleanMyMapCollaborationEligible(confirmedAction)).toBe(true);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, status: "approved", cleanmymap_collaboration_confirmed_at: null })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, creation_origin: "admin_import" })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, creation_origin: undefined })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, organizer_type: "spontaneous" })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, organizer_id: null })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, access_mode: "internal" })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, moderation_visibility: "hidden" })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, cancelled_at: "2026-12-30T13:00:00Z" })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, cleanmymap_collaboration_declared: false })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible({ ...confirmedAction, cleanmymap_collaboration_confirmed_by_clerk_id: null })).toBe(false);
    expect(isDirectCleanMyMapCollaborationEligible(null)).toBe(false);
  });
});
