import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExternalActionEvent, ExternalActionSubscription } from "./types";

const createActionSubmissionMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/create-submission", () => ({ createActionSubmission: createActionSubmissionMock }));
vi.mock("@/lib/actions/create-submission-effects", () => ({ invalidateActionSnapshots: vi.fn() }));
vi.mock("@/lib/actions/participation/organizers", () => ({ loadCanonicalActionOrganizerIdsForAction: vi.fn() }));
vi.mock("@/lib/actions/publish-pre-action", () => ({ publishPreActionCanonical: vi.fn() }));
vi.mock("@/lib/actions/store", () => ({ loadActionById: vi.fn() }));

import { createSupabaseExternalActionSyncStore } from "./store-supabase";

describe("Supabase external sync creation origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createActionSubmissionMock.mockResolvedValue({ kind: "action", id: "action-sync" });
  });

  it("marks an authorized imported pre-action as external_sync", async () => {
    const subscription: ExternalActionSubscription = {
      id: "subscription-1",
      organizerDirectoryId: "org-directory-1",
      sourceId: "jagis_pour_la_nature",
      ownerUserId: "owner-1",
      coOrganizerUserIds: [],
      sourceStructureRef: "org-directory-1",
      sourceUrl: null,
      accessMode: "authorized_feed",
      enabled: true,
      authorizationRef: "mandate-1",
      syncStartDate: "2026-01-01",
      consentGrantedAt: "2026-01-01T00:00:00.000Z",
      revokedAt: null,
      lastSyncAt: null,
      lastSyncStatus: null,
      lastSyncSummary: {},
      lastError: null,
    };
    const event: ExternalActionEvent = {
      source: "jagis_pour_la_nature",
      externalId: "event-1",
      externalUrl: "https://example.test/event-1",
      title: "Collecte externe",
      actionDate: "2027-01-10",
      timezone: "Europe/Paris",
      description: null,
      observedAt: "2026-12-31T00:00:00.000Z",
      externalStatus: "published",
    };
    const client = {
      rpc: vi.fn().mockResolvedValue({ data: [{
        id: subscription.id,
        organizer_directory_id: subscription.organizerDirectoryId,
        source_id: subscription.sourceId,
        owner_user_id: subscription.ownerUserId,
        co_organizer_user_ids: [],
        source_structure_ref: subscription.sourceStructureRef,
        source_url: null,
        access_mode: subscription.accessMode,
        enabled: true,
        authorization_ref: subscription.authorizationRef,
        sync_start_date: subscription.syncStartDate,
        consent_granted_at: subscription.consentGrantedAt,
        revoked_at: null,
      }], error: null }),
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: { id: "owner-1" }, error: null }) })),
        })),
      })),
    } as unknown as SupabaseClient;

    await createSupabaseExternalActionSyncStore(client).createPreAction({
      subscription,
      event,
      idempotencyKey: "external-sync:event-1",
    });

    expect(createActionSubmissionMock).toHaveBeenCalledWith(expect.objectContaining({
      creationOrigin: "external_sync",
      userId: "owner-1",
      idempotencyKey: "external-sync:event-1",
    }));
  });
});
