import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createGroupJoinAction, createGroupJoinParticipant, createGroupJoinProfile, createGroupJoinSupabaseMock, groupJoinMocks, postActionGroupJoin, seedApprovedActionParticipants, seedGroupJoinTestDefaults, type GroupJoinParticipantRow } from "@/__tests__/support/group-join-action-id-route";

const captureActionParticipantImpactSnapshotMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/action-participant-impact-notifications", () => ({
  captureActionParticipantImpactSnapshot: captureActionParticipantImpactSnapshotMock,
  emitActionParticipantImpactNotifications: vi.fn(),
}));
const { authMock, canAccessOrganizationActionMock, getCurrentUserIdentityMock, getSupabaseServerClientMock, appendActionModerationAuditMock, hasPersistedAdministrativeParticipantRejectionMock, rebuildUserGamificationBadgesMock, refreshProgressionProfileMock } = groupJoinMocks;

function createPendingParticipant(
  id = "participant-1",
  userId = "user-2",
  joined = false,
): GroupJoinParticipantRow {
  return createGroupJoinParticipant({
    id,
    created_at: "2026-06-01T10:00:00Z",
    joined_at: joined ? "2026-06-01T10:00:00Z" : undefined,
    participation_status: "pending",
    participation_source: "group_form",
    action_id: "action-1",
    user_id: userId,
  });
}

function prepareOrganizerModeration() {
  authMock.mockResolvedValueOnce({ userId: "organizer-1" });
  getCurrentUserIdentityMock
    .mockResolvedValueOnce({ role: "benevole", activeRole: "benevole" })
    .mockResolvedValueOnce({ role: "benevole", activeRole: "benevole" });
  groupJoinMocks.loadActionOrganizerIdsForActionMock.mockResolvedValueOnce(["organizer-1"]);
}

function createAliceProfile() {
  return createGroupJoinProfile({ id: "user-2", display_name: "Alice", handle: "alice" });
}

type GroupJoinModerationBody = {
  status?: string;
  participationStatus?: string;
  participationSource?: string;
  participantId?: string;
  participantUserId?: string;
  participantsCount?: number;
  details?: Record<string, string[]>;
};

const groupJoinModerationBodySchema = z.object({
  status: z.string().optional(),
  participationStatus: z.string().optional(),
  participationSource: z.string().optional(),
  participantId: z.string().optional(),
  participantUserId: z.string().optional(),
  participantsCount: z.number().optional(),
  details: z.record(z.string(), z.array(z.string())).optional(),
}).passthrough();

async function postActionGroupJoinJson<T>(
  payload: Record<string, unknown> | string,
  options: { requestActionId?: string; paramsActionId?: string } = {},
) {
  const response = await postActionGroupJoin(payload, options);
  return { response, body: groupJoinModerationBodySchema.parse(await response.json()) as T };
}

function lastAudit() {
  return appendActionModerationAuditMock.mock.calls.at(-1)?.[0];
}

function auditFor(operation: string) {
  return appendActionModerationAuditMock.mock.calls
    .map(([entry]) => entry)
    .find((entry) => entry?.operation === operation);
}

function expectAcceptedGroupJoin(
  response: Response,
  body: GroupJoinModerationBody,
  participants: GroupJoinParticipantRow[],
) {
  expect(response.status).toBe(200);
  expect(body.participantId).toBe("participant-1");
  expect(body.participationStatus).toBe("confirmed");
  expect(body.participationSource).toBe("group_form");
  expect(participants[0]?.participation_status).toBe("confirmed");
}
describe("POST /api/actions/:actionId/group-join admin moderation", () => {
  beforeEach(() => {
    seedGroupJoinTestDefaults();
    authMock.mockResolvedValue({ userId: "admin-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ role: "admin", activeRole: "admin" });
    refreshProgressionProfileMock.mockResolvedValue(undefined);
    appendActionModerationAuditMock.mockResolvedValue(undefined);
    hasPersistedAdministrativeParticipantRejectionMock.mockResolvedValue(false);
  });

  it("adds a participant directly from search", async () => {
    const participants: GroupJoinParticipantRow[] = [];
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({
          createdByClerkId: "user-1",
          status: "approved",
          groupJoinEnabled: true,
        }),
        participants,
      }),
    );

    const response = await postActionGroupJoin({
      participantUserId: "user-2",
      reason: "Ajout direct demandé par le référent.",
    });

    const body = (await response.json()) as {
      status?: string;
      participantId?: string;
      participantUserId?: string;
      participationStatus?: string;
      participationSource?: string;
      participantsCount?: number;
    };

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.participantUserId).toBe("user-2");
    expect(body.participationStatus).toBe("confirmed");
    expect(body.participationSource).toBe("admin_override");
    expect(body.participantsCount).toBe(1);
    expect(participants[0]?.user_id).toBe("user-2");
    expect(participants[0]?.participation_status).toBe("confirmed");
    expect(auditFor("admin_add_participant")).toMatchObject({
        actorUserId: "admin-1",
        targetActionId: "action-1",
        operation: "admin_add_participant",
        outcome: "success",
        reason: "Ajout direct demandé par le référent.",
        targetUserId: "user-2",
        previousValue: null,
        newValue: {
          participationStatus: "confirmed",
          participationSource: "admin_override",
        },
    });
  }, 15000);

  it("rejects an elected account while ACTIVE_ROLE=elu from a global participant override", async () => {
    authMock.mockResolvedValueOnce({ userId: "elu-1" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "elu-1",
      role: "elu",
      activeRole: "elu",
    });
    const participants = seedApprovedActionParticipants();
    groupJoinMocks.loadActionOrganizerIdsForActionMock.mockResolvedValueOnce([]);

    const response = await postActionGroupJoin({
      participantUserId: "user-2",
      reason: "Ajout élu non autorisé.",
    });

    expect(response.status).toBe(403);
    expect(participants).toHaveLength(0);
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  }, 15000);

  it("allows an admin account with ACTIVE_ROLE=admin to use the audited participant override", async () => {
    authMock.mockResolvedValueOnce({ userId: "admin-1" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "admin-1",
      role: "admin",
      activeRole: "admin",
    });
    const participants = seedApprovedActionParticipants();

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantUserId: "user-2",
      reason: "Ajout administratif justifié.",
    });

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.participantUserId).toBe("user-2");
    expect(body).toMatchObject({
      participationStatus: "confirmed",
      participationSource: "admin_override",
    });
    expect(body.participantsCount).toBe(1);
    expect(participants).toHaveLength(1);
    expect(participants[0]).toMatchObject({
      user_id: "user-2",
      participation_status: "confirmed",
      participation_source: "admin_override",
    });
    expect(appendActionModerationAuditMock).toHaveBeenCalledTimes(1);
    expect(auditFor("admin_add_participant")).toMatchObject({
        actorUserId: "admin-1",
        targetActionId: "action-1",
        targetUserId: "user-2",
        operation: "admin_add_participant",
        outcome: "success",
        reason: "Ajout administratif justifié.",
        previousValue: null,
        newValue: {
          participationStatus: "confirmed",
          participationSource: "admin_override",
        },
    });
  }, 15000);

  it("excludes an accepted participant through moderation", async () => {
    const participants = [
      createGroupJoinParticipant({
        id: "participant-1",
        created_at: "2026-06-01T10:00:00Z",
        joined_at: "2026-06-01T10:00:00Z",
        participation_status: "confirmed",
        participation_source: "group_form",
        action_id: "action-1",
        user_id: "user-2",
      }),
    ];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "user-1",
      profiles: [createAliceProfile()],
    });

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "participant-1",
      decision: "reject",
      reason: "Participant indisponible confirmé.",
    });

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.participationStatus).toBe("cancelled");
    expect(body.participantsCount).toBe(0);
    expect(participants[0]?.participation_status).toBe("cancelled");
    expect(rebuildUserGamificationBadgesMock).toHaveBeenCalledWith(expect.anything(), "user-2");
    expect(refreshProgressionProfileMock).toHaveBeenCalledWith(expect.anything(), "user-2", {
      reconcileLegacyImpact: true,
    });
    expect(lastAudit()).toMatchObject({
        actorUserId: "admin-1",
        targetActionId: "action-1",
        operation: "admin_remove_participant",
        outcome: "success",
        reason: "Participant indisponible confirmé.",
        previousValue: {
          participationStatus: "confirmed",
          participationSource: "group_form",
        },
        newValue: {
          participationStatus: "cancelled",
          participationSource: "group_form",
        },
    });
  }, 15000);

  it("does not rebuild badges from a stale projection when a confirmed rejection refresh fails", async () => {
    const participants = [
      createGroupJoinParticipant({
        id: "participant-1",
        created_at: "2026-06-01T10:00:00Z",
        joined_at: "2026-06-01T10:00:00Z",
        participation_status: "confirmed",
        participation_source: "group_form",
        action_id: "action-1",
        user_id: "user-2",
      }),
    ];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "user-1",
      profiles: [createAliceProfile()],
    });
    refreshProgressionProfileMock.mockRejectedValueOnce(new Error("scientific read unavailable"));

    const { response } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "participant-1",
      decision: "reject",
      reason: "Participant indisponible confirmé.",
    });

    expect(response.status).toBe(200);
    expect(rebuildUserGamificationBadgesMock).not.toHaveBeenCalled();
  }, 15000);

  it("retries the persisted administrative rejection without rewriting it", async () => {
    const participants = [
      createGroupJoinParticipant({
        id: "participant-retry",
        created_at: "2026-06-01T10:00:00Z",
        action_id: "action-1",
        user_id: "user-2",
        participation_status: "confirmed",
        participation_source: "group_form",
      }),
    ];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "user-1",
      profiles: [createAliceProfile()],
    });
    refreshProgressionProfileMock.mockRejectedValueOnce(new Error("scientific read unavailable"));

    const first = await postActionGroupJoin({
      participantId: "participant-retry",
      decision: "reject",
      reason: "Participant indisponible confirmé.",
    });

    expect(first.status).toBe(200);
    expect(participants[0]?.participation_status).toBe("cancelled");
    const persistedUpdatedAt = participants[0]?.updated_at;
    appendActionModerationAuditMock.mockClear();
    refreshProgressionProfileMock.mockResolvedValue(undefined);
    hasPersistedAdministrativeParticipantRejectionMock.mockResolvedValue(true);

    const retry = await postActionGroupJoin({
      participantId: "participant-retry",
      decision: "reject",
      reason: "Reprise de réconciliation scientifique.",
    });

    expect(retry.status).toBe(200);
    expect(participants[0]?.participation_status).toBe("cancelled");
    expect(participants[0]?.updated_at).toBe(persistedUpdatedAt);
    expect(refreshProgressionProfileMock).toHaveBeenLastCalledWith(expect.anything(), "user-2", {
      reconcileLegacyImpact: true,
    });
    expect(rebuildUserGamificationBadgesMock).toHaveBeenLastCalledWith(expect.anything(), "user-2");
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  }, 15000);

  it("does not reinterpret a voluntary cancellation as an administrative rejection retry", async () => {
    const participants = [
      createGroupJoinParticipant({
        id: "participant-voluntary-cancel",
        created_at: "2026-06-01T10:00:00Z",
        action_id: "action-1",
        user_id: "user-2",
        participation_status: "cancelled",
        participation_source: "group_form",
      }),
    ];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "user-1",
      profiles: [createAliceProfile()],
    });

    const response = await postActionGroupJoin({
      participantId: "participant-voluntary-cancel",
      decision: "reject",
      reason: "Rejet administratif demandé.",
    });

    expect(response.status).toBe(422);
    expect(refreshProgressionProfileMock).not.toHaveBeenCalled();
    expect(rebuildUserGamificationBadgesMock).not.toHaveBeenCalled();
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      }),
    );
  }, 15000);

  it("rejects admin direct participant add without a valid reason", async () => {
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({
          createdByClerkId: "user-1",
          status: "approved",
          groupJoinEnabled: true,
        }),
        participants: [],
      }),
    );

    const response = await postActionGroupJoin({
      participantUserId: "user-2",
      reason: "non",
    });

    expect(response.status).toBe(400);
    expect(appendActionModerationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "admin_add_participant",
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      }),
    );
  }, 15000);

  it("audits a participation update error before any write", async () => {
    const participants = [createPendingParticipant()];
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({
          createdByClerkId: "user_123",
          status: "approved",
          groupJoinEnabled: true,
        }),
        participants,
        errors: { participantUpdate: "vendor database detail" },
      }),
    );

    const response = await postActionGroupJoin({
      participantId: "participant-1",
      decision: "accept",
      reason: "Validation administrative.",
    });

    expect(response.status).toBe(500);
    expect(participants[0]?.participation_status).toBe("pending");
    expect(appendActionModerationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "admin_review_accept",
        outcome: "error",
        targetUserId: "user-2",
        details: { stage: "participation_update", partialMutation: false },
      }),
    );
    expect(JSON.stringify(appendActionModerationAuditMock.mock.calls[0]?.[0])).not.toContain(
      "vendor database detail",
    );
  }, 15000);

  it("marks an admin add as partial when the post-update count fails", async () => {
    const participants: GroupJoinParticipantRow[] = [];
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({
          createdByClerkId: "user_123",
          status: "approved",
          groupJoinEnabled: true,
        }),
        participants,
        errors: { participantCount: "vendor database detail" },
      }),
    );

    const response = await postActionGroupJoin({
      participantUserId: "user-2",
      reason: "Ajout administratif justifié.",
    });

    expect(response.status).toBe(500);
    expect(participants).toHaveLength(1);
    expect(appendActionModerationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "admin_add_participant",
        outcome: "error",
        targetUserId: "user-2",
        details: { stage: "post_update", partialMutation: true },
      }),
    );
    expect(JSON.stringify(appendActionModerationAuditMock.mock.calls[0]?.[0])).not.toContain(
      "vendor database detail",
    );
  }, 15000);

  it("audits an admin participation not-found before any write", async () => {
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({ id: "other-action" }),
      }),
    );

    const response = await postActionGroupJoin({
      requestActionId: "missing-action",
      participantUserId: "user-2",
      reason: "Ajout administratif justifié.",
    });

    expect(response.status).toBe(404);
    expect(appendActionModerationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "admin_add_participant",
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      }),
    );
  }, 15000);
});
describe("POST /api/actions/:actionId/group-join", () => {
  beforeEach(() => {
    seedGroupJoinTestDefaults();
    authMock.mockResolvedValue({ userId: "user-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ role: "admin", activeRole: "admin" });
    refreshProgressionProfileMock.mockResolvedValue(undefined);
    appendActionModerationAuditMock.mockResolvedValue(undefined);
  });

  it("does not expose internal registrations to an organizer after organization access ends", async () => {
    getSupabaseServerClientMock.mockReturnValueOnce(createGroupJoinSupabaseMock({
      action: createGroupJoinAction({ createdByClerkId: "user-1", accessMode: "internal" }),
    }));
    const response = await postActionGroupJoin({ participantUserId: "user-2", reason: "requested" });
    expect(response.status).toBe(404);
    expect(canAccessOrganizationActionMock).toHaveBeenCalledWith("user-1", "action-1");
  });

  it("does not read the impact projection before a denied review", async () => {
    authMock.mockResolvedValueOnce({ userId: "outsider-1" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "outsider-1",
      role: "benevole",
      activeRole: "benevole",
    });
    groupJoinMocks.loadActionOrganizerIdsForActionMock.mockResolvedValueOnce([]);
    const participants = seedApprovedActionParticipants([
      createPendingParticipant(),
    ], { createdByClerkId: "owner-1" });

    const response = await postActionGroupJoin({
      participantId: "participant-1",
      decision: "accept",
    });

    expect(response.status).toBe(403);
    expect(captureActionParticipantImpactSnapshotMock).not.toHaveBeenCalled();
    expect(participants[0]?.participation_status).toBe("pending");
  });
  it("accepts a pending request", async () => {
    const participants = [createPendingParticipant("participant-1", "user-2", true)];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "user-1",
      profiles: [createAliceProfile()],
    });

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "participant-1",
      decision: "accept",
    });

    expectAcceptedGroupJoin(response, body, participants);
    expect(rebuildUserGamificationBadgesMock).toHaveBeenCalledWith(expect.anything(), "user-2");
    expect(refreshProgressionProfileMock).toHaveBeenCalledWith(expect.anything(), "user-2", {
      reconcileLegacyImpact: true,
    });
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "user-1",
        targetActionId: "action-1",
        operation: "admin_review_accept",
        outcome: "success",
      }),
    );
  }, 15000);

  it("rejects an unauthenticated moderation request", async () => {
    authMock.mockResolvedValueOnce({ userId: null });

    const response = await postActionGroupJoin({
      participantId: "participant-1",
      decision: "accept",
    });

    expect(response.status).toBe(401);
  }, 15000);

  it("reviews a pending pre-action through the pre-action eligibility branch", async () => {
    const participants = [createPendingParticipant("participant-pending-action")];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "user-owner",
      status: "pending",
      actionPhase: "pre_action",
    });

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "participant-pending-action",
      decision: "accept",
    });

    expect(response.status).toBe(200);
    expect(body.participationStatus).toBe("confirmed");
  }, 15000);

  it("does not let an organizer accept a pending manual invitation", async () => {
    authMock.mockResolvedValueOnce({ userId: "organizer-1" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "organizer-1",
      role: "benevole",
      activeRole: "benevole",
    });
    groupJoinMocks.loadActionOrganizerIdsForActionMock.mockResolvedValueOnce(["organizer-1"]);
    const participants = [
      createGroupJoinParticipant({
        id: "manual-invitation-1",
        action_id: "action-1",
        user_id: "invitee-1",
        created_at: "2026-06-01T10:00:00Z",
        registration_status: "pending",
        registration_source: "manual_add" as never,
      }),
    ];
    seedApprovedActionParticipants(participants, {
      createdByClerkId: "action-owner",
      profiles: [createGroupJoinProfile({ id: "invitee-1", display_name: "Alice", handle: "alice" })],
    });

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "manual-invitation-1",
      decision: "accept",
    });

    expect(response.status).toBe(422);
    expect(body.details?.participantId?.[0]).toContain("destinataire");
    expect(participants[0]?.registration_status).toBe("pending");
    expect(rebuildUserGamificationBadgesMock).not.toHaveBeenCalled();
    expect(refreshProgressionProfileMock).not.toHaveBeenCalled();
  }, 15000);

  it("keeps an already confirmed participant idempotent", async () => {
    const participants = [
      createGroupJoinParticipant({
        id: "participant-confirmed",
        created_at: "2026-06-01T10:00:00Z",
        action_id: "action-1",
        user_id: "user-2",
        participation_status: "confirmed",
        participation_source: "group_form",
      }),
    ];
    seedApprovedActionParticipants(participants);

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "participant-confirmed",
      decision: "accept",
    });

    expect(response.status).toBe(200);
    expect(body.participationStatus).toBe("confirmed");
    expect(rebuildUserGamificationBadgesMock).toHaveBeenCalledWith(expect.anything(), "user-2");
  }, 15000);

  it("keeps an existing admin override add idempotent", async () => {
    const participants = [
      createGroupJoinParticipant({
        id: "participant-admin",
        created_at: "2026-06-01T10:00:00Z",
        action_id: "action-1",
        user_id: "user-2",
        participation_status: "confirmed",
        participation_source: "admin_override",
      }),
    ];
    seedApprovedActionParticipants(participants);

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantUserId: "user-2",
      reason: "Déjà ajouté par le référent.",
    });

    expect(response.status).toBe(200);
    expect(body.participationStatus).toBe("confirmed");
    expect(participants).toHaveLength(1);
  }, 15000);

  it("lets an action organizer accept a pending request without admin audit", async () => {
    prepareOrganizerModeration();
    const participants = [createPendingParticipant("participant-1", "user-2", true)];
    seedApprovedActionParticipants(participants, {
      profiles: [createAliceProfile()],
    });

    const { response, body } = await postActionGroupJoinJson<GroupJoinModerationBody>({
      participantId: "participant-1",
      decision: "accept",
    });

    expect(response.status).toBe(200);
    expect(body.participationStatus).toBe("confirmed");
    expect(body.participationSource).toBe("group_form");
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  }, 15000);

  it("lets an action organizer add a participant directly without admin audit", async () => {
    authMock.mockResolvedValueOnce({ userId: "organizer-1" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({ role: "benevole", activeRole: "benevole" });
    groupJoinMocks.loadActionOrganizerIdsForActionMock.mockResolvedValueOnce([
      "organizer-1",
    ]);
    const participants: GroupJoinParticipantRow[] = [];
    seedApprovedActionParticipants(participants);

    const response = await postActionGroupJoin({ participantUserId: "user-2" });

    const body = groupJoinModerationBodySchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.participantUserId).toBe("user-2");
    expect(body.participationStatus).toBe("confirmed");
    expect(body.participantsCount).toBe(1);
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  }, 15000);

  it("rejects users that are not organizers or admin-like moderators", async () => {
    authMock.mockResolvedValueOnce({ userId: "user-9" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({ role: "benevole", activeRole: "benevole" });
    groupJoinMocks.loadActionOrganizerIdsForActionMock.mockResolvedValueOnce([
      "organizer-1",
    ]);
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({
          createdByClerkId: "user-owner",
          status: "approved",
          groupJoinEnabled: true,
        }),
        participants: [
          createGroupJoinParticipant({
            id: "participant-1",
            created_at: "2026-06-01T10:00:00Z",
            joined_at: "2026-06-01T10:00:00Z",
            participation_status: "pending",
            participation_source: "group_form",
            action_id: "action-1",
            user_id: "user-2",
          }),
        ],
      }),
    );

    const response = await postActionGroupJoin({
      participantId: "participant-1",
      decision: "accept",
    });

    expect(response.status).toBe(403);
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  }, 15000);

  it("rejects malformed JSON before loading the action", async () => {
    const response = await postActionGroupJoin("not-json");

    expect(response.status).toBe(400);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  }, 15000);

  it("rejects an empty action id after validating the moderation body", async () => {
    const response = await postActionGroupJoin(
      { participantUserId: "user-2" },
      { requestActionId: "", paramsActionId: "  " },
    );

    expect(response.status).toBe(422);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  }, 15000);

  it("returns not found when the reviewed participant does not exist", async () => {
    seedApprovedActionParticipants();

    const response = await postActionGroupJoin({
      participantId: "missing",
      decision: "accept",
    });

    expect(response.status).toBe(404);
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      }),
    );
  }, 15000);

  it("returns a validation error when a participant was already cancelled", async () => {
    getSupabaseServerClientMock.mockReturnValue(
      createGroupJoinSupabaseMock({
        action: createGroupJoinAction({
          createdByClerkId: "user-owner",
          status: "approved",
          groupJoinEnabled: true,
        }),
        participants: [
          createGroupJoinParticipant({
            id: "participant-cancelled",
            created_at: "2026-06-01T10:00:00Z",
            action_id: "action-1",
            user_id: "user-2",
            participation_status: "cancelled",
            participation_source: "group_form",
          }),
        ],
      }),
    );

    const response = await postActionGroupJoin({
      participantId: "participant-cancelled",
      decision: "accept",
    });

    expect(response.status).toBe(422);
    expect(appendActionModerationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      }),
    );
  }, 15000);

  it("handles a missing participant for an organizer without an admin audit identity", async () => {
    prepareOrganizerModeration();
    seedApprovedActionParticipants();

    const response = await postActionGroupJoin({
      participantId: "missing",
      decision: "accept",
    });

    expect(response.status).toBe(404);
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  }, 15000);

  it("does not duplicate an audit when the first success audit fails", async () => {
    appendActionModerationAuditMock.mockRejectedValueOnce(new Error("audit unavailable"));
    const participants = [
      createGroupJoinParticipant({
        id: "participant-audit-error",
        created_at: "2026-06-01T10:00:00Z",
        action_id: "action-1",
        user_id: "user-2",
        participation_status: "pending",
        participation_source: "group_form",
      }),
    ];
    seedApprovedActionParticipants(participants);

    const response = await postActionGroupJoin({
      participantId: "participant-audit-error",
      decision: "accept",
    });

    expect(response.status).toBe(500);
    expect(appendActionModerationAuditMock).toHaveBeenCalledTimes(1);
  }, 15000);
});
