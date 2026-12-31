import { describe, expect, it } from "vitest";
import {
  classifyFeedbackErasureRecord,
  formatDeletedAuthorLabel,
  resolveLastOwnerTransition,
} from "./collective-rules";

describe("collective account-erasure rules", () => {
  it("strips direct contact fields and retains workflow while requiring review of text and media", () => {
    const result = classifyFeedbackErasureRecord({
      table: "community_bug_reports",
      submittedByUserId: "clerk_private_fixture_id",
      submittedByDisplayName: "Synthetic Reporter",
      submittedByEmail: "reporter@example.test",
      title: "Mon email reporter@example.test apparaît ici",
      description: "Capture où l'adresse est visible",
      pagePath: "/reglages?email=reporter@example.test",
      hasMedia: true,
      status: "treated",
      decision: "accepted",
    });

    expect(result).toEqual({
      directPii: {
        classification: "STRIP_DIRECT_PII",
        fields: ["submitted_by_user_id", "submitted_by_display_name", "submitted_by_email"],
      },
      content: {
        classification: "REQUIRES_MANUAL_REVIEW",
        fields: ["title", "description", "page_path", "media"],
        mediaAttached: true,
      },
      workflow: { status: "treated", decision: "accepted" },
    });
    expect(JSON.stringify(result)).not.toContain("reporter@example.test");
    expect(JSON.stringify(result)).not.toContain("clerk_private_fixture_id");
  });

  it("does not require manual review when text is empty and no media is attached", () => {
    const result = classifyFeedbackErasureRecord({
      table: "contact_requests",
      submittedByUserId: null,
      submittedByEmail: "person@example.test",
      subject: "   ",
      message: null,
      pagePath: null,
      hasMedia: false,
      status: "sent",
      decision: null,
    });

    expect(result.directPii).toEqual({
      classification: "STRIP_DIRECT_PII",
      fields: ["submitted_by_email"],
    });
    expect(result.content).toEqual({
      classification: "NO_MANUAL_REVIEW",
      fields: [],
      mediaAttached: false,
    });
    expect(result.workflow).toEqual({ status: "sent", decision: null });
  });

  it("suspends a future resource when the target is its last responsible person", () => {
    expect(resolveLastOwnerTransition({
      resource: "future_action",
      targetIsActiveResponsible: true,
      otherActiveResponsibleCount: 0,
    })).toEqual({
      decision: "SUSPEND_PENDING_HANDOVER",
      resource: "future_action",
      assignTo: null,
    });
  });

  it("removes only the target membership when another active responsible person remains", () => {
    expect(resolveLastOwnerTransition({
      resource: "organization",
      targetIsActiveResponsible: true,
      otherActiveResponsibleCount: 2,
    })).toEqual({
      decision: "REMOVE_MEMBERSHIP_ONLY",
      resource: "organization",
      assignTo: null,
    });
  });

  it("leaves a resource unchanged when the target is not an active responsible person", () => {
    expect(resolveLastOwnerTransition({
      resource: "spogomi_event",
      targetIsActiveResponsible: false,
      otherActiveResponsibleCount: 0,
    })).toEqual({
      decision: "NO_CHANGE",
      resource: "spogomi_event",
      assignTo: null,
    });
  });

  it.each([
    {
      input: {
        preserveHandle: true,
        handle: "new_handle [ex old_handle]",
        deletedAt: "2026-12-31T23:59:59Z",
      },
      expected: "new_handle [Utilisateur supprimé le 31/12/2026]",
    },
    {
      input: {
        preserveHandle: false,
        handle: "private_handle",
        deletedAt: "2026-12-31",
      },
      expected: "Utilisateur supprimé le 31/12/2026",
    },
    {
      input: { preserveHandle: true, handle: "old_handle [ex prior_handle]" },
      expected: "old_handle [Utilisateur supprimé]",
    },
    {
      input: { preserveHandle: true, handle: "INVALID Clerk/private ID", deletedAt: "unknown" },
      expected: "Utilisateur supprimé",
    },
    {
      input: { preserveHandle: false, deletedAt: "2026-02-31" },
      expected: "Utilisateur supprimé",
    },
  ])("formats the canonical deleted-author label", ({ input, expected }) => {
    expect(formatDeletedAuthorLabel(input)).toBe(expected);
    expect(formatDeletedAuthorLabel(input)).not.toContain("clerk_private_fixture_id");
  });

  it("rejects an invalid active-responsible count", () => {
    expect(() => resolveLastOwnerTransition({
      resource: "spogomi_event",
      targetIsActiveResponsible: true,
      otherActiveResponsibleCount: -1,
    })).toThrow(RangeError);
  });
});
