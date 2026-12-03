import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  loadCanonicalActionOrganizerIdsForAction,
  resolveActionOrganizers,
  resolveActionParticipants,
  resolveDefaultActionOrganizerIds,
} from "./organizers";
import { syncActionOrganizers } from "./organizer-sync";

const clerkGetUserListMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn().mockResolvedValue({
    users: { getUserList: clerkGetUserListMock },
  }),
}));
vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  env: {
    CLERK_IMU_OWNER_USER_ID: "owner-1",
  },
}));

beforeEach(() => {
  clerkGetUserListMock.mockReset().mockImplementation(async (params: { userId?: string[] }) => ({
    data: (params.userId ?? []).map((id) => ({
      id,
      username: null,
      firstName: null,
      lastName: null,
      publicMetadata: {},
      emailAddresses: [],
    })),
  }));
});

function createSupabaseMock(profileRows: Array<{ id: string; display_name: string | null; handle: string | null }>) {
  const state: { eq: Record<string, string> } = { eq: {} };

  type ProfilesChain = {
    select: (columns: string) => ProfilesChain;
    eq: (field: string, value: string) => ProfilesChain;
    ilike: (field: string, value: string) => ProfilesChain;
    maybeSingle: () => Promise<{
      data: { id: string; display_name: string | null; handle: string | null } | null;
      error: null;
    }>;
  };

  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn((field: string, value: string) => {
      state.eq[field] = value;
      return chain;
    }),
    ilike: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => {
      const id = state.eq["id"];
      if (id) {
        const row = profileRows.find((profile) => profile.id === id);
        return { data: row ?? null, error: null };
      }
      const handle = state.eq["handle"];
      if (handle) {
        const row = profileRows.find((profile) => profile.handle === handle);
        return { data: row ?? null, error: null };
      }
      return { data: null, error: null };
    }),
    limit: vi.fn(async () => ({ data: [], error: null })),
  } as ProfilesChain;

  return {
    from: vi.fn((table: string) => {
      if (table !== "public_profiles") {
        throw new Error(`Unexpected table ${table}`);
      }
      state.eq = {};
      return chain;
    }),
  } as unknown as SupabaseClient;
}

describe("resolveActionOrganizers", () => {
  it("does not add the creator automatically for non-spontaneous actions", async () => {
    const supabase = createSupabaseMock([
      {
        id: "user-organizer",
        display_name: "Organisateur explicite",
        handle: "orga",
      },
    ]);

    const result = await resolveActionOrganizers({
      supabase,
      creator: {
        userId: "user-creator",
        displayName: "Déclarant",
        handle: "declarant",
        username: "declarant",
        email: "declarant@example.org",
      },
      organizerAccounts: ["user-organizer"],
      includeCreatorAsPrimary: false,
    });

    expect(result.unresolvedTokens).toEqual([]);
    expect(result.organizers).toHaveLength(1);
    expect(result.organizers[0]).toMatchObject({
      userId: "user-organizer",
      displayName: "Organisateur explicite",
      isPrimary: false,
    });
  });

  it("never adds the creator automatically for spontaneous actions", async () => {
    const supabase = createSupabaseMock([]);

    const result = await resolveActionOrganizers({
      supabase,
      creator: {
        userId: "user-creator",
        displayName: "Déclarant",
        handle: "declarant",
        username: "declarant",
        email: "declarant@example.org",
      },
      organizerAccounts: [],
      includeCreatorAsPrimary: true,
    });

    expect(result.unresolvedTokens).toEqual([]);
    expect(result.organizers).toEqual([]);
  });

  it("verifies all Supabase profile IDs in one bounded Clerk batch and excludes marked accounts", async () => {
    const supabase = createSupabaseMock([
      { id: "user-real", display_name: "Réel", handle: "reel" },
      { id: "user-e2e", display_name: "Test", handle: "test" },
    ]);
    clerkGetUserListMock.mockImplementationOnce(async ({ userId }: { userId?: string[] }) => ({
      data: (userId ?? []).map((id) => ({
        id,
        username: null,
        firstName: null,
        lastName: null,
        publicMetadata: { cleanmymapE2E: id === "user-e2e" },
        emailAddresses: [],
      })),
    }));

    const result = await resolveActionOrganizers({
      supabase,
      creator: { userId: "creator", displayName: "Créateur" },
      organizerAccounts: ["user-real", "user-e2e"],
    });

    expect(result.organizers.map((organizer) => organizer.userId)).toEqual(["user-real"]);
    expect(result.unresolvedTokens).toEqual(["user-e2e"]);
    expect(clerkGetUserListMock).toHaveBeenCalledTimes(1);
    expect(clerkGetUserListMock).toHaveBeenCalledWith({ userId: ["user-real", "user-e2e"], limit: 2 });
  });

  it("does not persist an E2E organizer selected by direct ID", async () => {
    clerkGetUserListMock.mockImplementationOnce(async ({ userId }: { userId?: string[] }) => ({
      data: (userId ?? []).map((id) => ({
        id,
        username: null,
        firstName: null,
        lastName: null,
        publicMetadata: { cleanmymapE2E: true },
        emailAddresses: [],
      })),
    }));
    const supabase = createSupabaseMock([
      { id: "user-e2e", display_name: "Test", handle: "test" },
    ]);
    const rpc = vi.fn().mockResolvedValue({ error: null });
    (supabase as unknown as { rpc: typeof rpc }).rpc = rpc;

    const result = await syncActionOrganizers({
      supabase,
      actionId: "action-1",
      creator: { userId: "creator", displayName: "Créateur" },
      organizerAccounts: ["user-e2e"],
    });

    expect(result.organizers).toEqual([]);
    expect(result.unresolvedTokens).toEqual(["user-e2e"]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fails closed on participant resolution when Clerk verification fails", async () => {
    clerkGetUserListMock.mockRejectedValueOnce(new Error("Clerk unavailable"));
    const supabase = createSupabaseMock([
      { id: "user-profile", display_name: "Profil", handle: "profil" },
    ]);

    await expect(resolveActionParticipants({
      supabase,
      creator: { userId: "creator", displayName: "Créateur" },
      participantAccounts: ["user-profile"],
    })).rejects.toThrow("Clerk unavailable");
  });

  it("includes the creator as a participant when explicitly selected", async () => {
    const supabase = createSupabaseMock([
      { id: "creator", display_name: "Créateur", handle: "createur" },
    ]);
    const result = await resolveActionParticipants({
      supabase,
      creator: { userId: "creator", displayName: "Créateur" },
      participantAccounts: ["creator"],
    });
    expect(result.participants.map(({ userId }) => userId)).toEqual(["creator"]);
  });
});

describe("resolveDefaultActionOrganizerIds", () => {
  it("does not invent an organizer from the creator role", () => {
    expect(
      resolveDefaultActionOrganizerIds({
        creatorUserId: "user-admin-1",
        creatorIsGlobalAdmin: true,
      }),
    ).toEqual([]);
  });

  it("does not fall back to the legacy admin allowlist", () => {
    expect(
      resolveDefaultActionOrganizerIds({
        creatorUserId: "user-creator",
        creatorIsGlobalAdmin: false,
      }),
    ).toEqual([]);
  });
});

describe("loadCanonicalActionOrganizerIdsForAction", () => {
  function createOrganizerRelationQuery(
    data: Array<{ organizer_clerk_id: string }>,
  ) {
    const relationQuery = {
      select: vi.fn(() => relationQuery),
      eq: vi.fn(() => relationQuery),
      order: vi
        .fn()
        .mockImplementationOnce(() => relationQuery)
        .mockResolvedValueOnce({ data, error: null }),
    };
    return relationQuery;
  }

  it("returns only persisted organizer relations, even when an admin allowlist exists", async () => {
    const relationQuery = createOrganizerRelationQuery([
      { organizer_clerk_id: " organizer-1 " },
      { organizer_clerk_id: "organizer-1" },
    ]);
    const supabase = {
      from: vi.fn((table: string) => {
        expect(table).toBe("action_organizers");
        return relationQuery;
      }),
    } as unknown as SupabaseClient;

    await expect(
      loadCanonicalActionOrganizerIdsForAction(supabase, "action-1"),
    ).resolves.toEqual(["organizer-1"]);
  });

  it("preserves an absent relation instead of inventing an admin or creator organizer", async () => {
    const relationQuery = createOrganizerRelationQuery([]);
    const supabase = {
      from: vi.fn(() => relationQuery),
    } as unknown as SupabaseClient;

    await expect(
      loadCanonicalActionOrganizerIdsForAction(supabase, "action-without-organizer"),
    ).resolves.toEqual([]);
  });
});

describe("syncActionOrganizers", () => {
  it("persists the selected CleanMyMap account ids by canonical id", async () => {
    const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const currentRows: Array<Record<string, unknown>> = [];
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "public_profiles") {
          const profileChain = {
            select: vi.fn(() => profileChain),
            eq: vi.fn((field: string, value: string) => {
              if (field === "id") {
                profileChain.maybeSingle = vi.fn().mockResolvedValue({
                  data: value === "user-new"
                    ? { id: "user-new", display_name: "Nouvel organisateur", handle: "nouveau" }
                    : null,
                  error: null,
                });
              }
              return profileChain;
            }),
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            ilike: vi.fn(() => profileChain),
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
          return profileChain;
        }
        if (table === "action_organizers") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn()
                  .mockImplementationOnce(() => ({
                    order: vi.fn().mockResolvedValue({ data: currentRows, error: null }),
                  })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
      rpc: vi.fn((name: string, args: Record<string, unknown>) => {
        rpcCalls.push({ name, args });
        return Promise.resolve({ error: null });
      }),
    } as unknown as SupabaseClient;

    const result = await syncActionOrganizers({
      supabase,
      actionId: "action-1",
      creator: {
        userId: "user-creator",
        displayName: "Déclarant",
        handle: "declarant",
        username: "declarant",
        email: "declarant@example.org",
      },
      organizerAccounts: ["@user-new", "user-new"],
    });

    expect(result.unresolvedTokens).toEqual([]);
    expect(result.organizers.map((organizer) => organizer.userId)).toEqual(["user-new"]);
    expect(rpcCalls).toEqual([{
      name: "replace_action_organizers",
      args: {
        p_action_id: "action-1",
        p_organizers: [{
          organizer_clerk_id: "user-new",
          organizer_label: "Nouvel organisateur",
          organizer_handle: "nouveau",
          is_primary: false,
        }],
      },
    }]);
  });

  it("keeps the current primary only when it remains selected", async () => {
    const currentRows = [
      {
        action_id: "action-1",
        organizer_clerk_id: "user-keep",
        organizer_label: "Principal actuel",
        organizer_handle: "principal",
        is_primary: true,
        created_at: "2026-01-01T00:00:00.000Z",
      },
      {
        action_id: "action-1",
        organizer_clerk_id: "user-new",
        organizer_label: "Second compte",
        organizer_handle: "second",
        is_primary: false,
        created_at: "2026-01-02T00:00:00.000Z",
      },
    ];
    const profiles = new Map([
      ["user-keep", { id: "user-keep", display_name: "Principal actuel", handle: "principal" }],
      ["user-new", { id: "user-new", display_name: "Second compte", handle: "second" }],
    ]);
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "public_profiles") {
          const chain = {
            select: vi.fn(() => chain),
            eq: vi.fn((field: string, value: string) => {
              if (field === "id") {
                chain.maybeSingle = vi.fn().mockResolvedValue({
                  data: profiles.get(value) ?? null,
                  error: null,
                });
              }
              return chain;
            }),
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            ilike: vi.fn(() => chain),
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
          return chain;
        }
        if (table === "action_organizers") {
          const query = {
            select: vi.fn(() => query),
            eq: vi.fn(() => query),
            order: vi.fn()
              .mockImplementationOnce(() => ({
                order: vi.fn().mockResolvedValue({ data: currentRows, error: null }),
              })),
          };
          return query;
        }
        throw new Error(`Unexpected table ${table}`);
      }),
      rpc,
    } as unknown as SupabaseClient;

    const result = await syncActionOrganizers({
      supabase,
      actionId: "action-1",
      creator: { userId: "user-creator", displayName: "Déclarant" },
      organizerAccounts: ["user-new", "user-keep"],
    });

    expect(result.organizers.map((organizer) => organizer.isPrimary)).toEqual([true, false]);
    expect(rpc).toHaveBeenCalledWith("replace_action_organizers", {
      p_action_id: "action-1",
      p_organizers: [
        expect.objectContaining({ organizer_clerk_id: "user-keep", is_primary: true }),
        expect.objectContaining({ organizer_clerk_id: "user-new", is_primary: false }),
      ],
    });
    expect(result.organizers.filter((organizer) => organizer.isPrimary)).toHaveLength(1);
  });

  it("allows revoking a legacy primary without requiring a successor", async () => {
    const currentRows = [{
      action_id: "action-1",
      organizer_clerk_id: "user-primary",
      organizer_label: "Principal actuel",
      organizer_handle: "principal",
      is_primary: true,
      created_at: "2026-01-01T00:00:00.000Z",
    }];
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "public_profiles") {
          const chain = {
            select: vi.fn(() => chain),
            eq: vi.fn((field: string, value: string) => {
              if (field === "id") chain.maybeSingle = vi.fn().mockResolvedValue({ data: value === "user-successor" ? { id: value, display_name: "Successeur", handle: "successeur" } : null, error: null });
              return chain;
            }),
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            ilike: vi.fn(() => chain),
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
          return chain;
        }
        if (table === "action_organizers") {
          const query = { select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn().mockImplementationOnce(() => ({ order: vi.fn().mockResolvedValue({ data: currentRows, error: null }) })) };
          return query;
        }
        throw new Error(`Unexpected table ${table}`);
      }),
      rpc,
    } as unknown as SupabaseClient;

    await syncActionOrganizers({
      supabase,
      actionId: "action-1",
      creator: { userId: "creator", displayName: "Créateur" },
      organizerAccounts: ["user-successor"],
    });
    expect(rpc).toHaveBeenCalledWith("replace_action_organizers", expect.objectContaining({
      p_organizers: [expect.objectContaining({ organizer_clerk_id: "user-successor", is_primary: false })],
    }));
  });

  it("does not mutate relations when an account cannot be resolved", async () => {
    const rpc = vi.fn();
    const supabase = createSupabaseMock([]);
    (supabase as unknown as { rpc: typeof rpc }).rpc = rpc;

    const result = await syncActionOrganizers({
      supabase,
      actionId: "action-1",
      creator: { userId: "user-creator", displayName: "Déclarant" },
      organizerAccounts: ["unknown-account"],
    });

    expect(result.unresolvedTokens).toEqual(["unknown-account"]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
