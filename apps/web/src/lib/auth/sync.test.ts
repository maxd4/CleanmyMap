import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFallbackHandle } from "@/lib/domain/auth/identity-handle";

const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const getSupabaseClerkRlsClientMock = vi.hoisted(() => vi.fn(async () => null));
const requestAllowedServerResourceMock = vi.hoisted(() => vi.fn());
const assertAccountNotFrozenMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@/lib/account-erasure/server", () => ({
  assertAccountNotFrozen: assertAccountNotFrozenMock,
}));

vi.mock("@/lib/supabase/clerk-rls", () => ({
  getSupabaseClerkRlsClient: getSupabaseClerkRlsClientMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: getSupabaseAdminClientMock,
}));

vi.mock("@/lib/env", () => ({
  env: { CLERK_IMU_OWNER_USER_ID: "user_max" },
}));

vi.mock("@/lib/security/server-outbound-request", () => ({
  requestAllowedServerResource: requestAllowedServerResourceMock,
}));

import { syncClerkUserToSupabase, trySyncClerkUserToSupabase } from "./sync";

type MockState = {
  select: string | null;
  filterColumn: string | null;
  filterValue: string | null;
};

const clerkUser = (overrides: Record<string, unknown>) => ({
  id: "user_default",
  username: "default_user",
  emailAddresses: [],
  imageUrl: "https://example.com/avatar.png",
  publicMetadata: {},
  privateMetadata: {},
  firstName: "Default",
  lastName: "User",
  ...overrides,
});

const silenceSyncLogs = () => ({
  consoleErrorSpy: vi.spyOn(console, "error").mockImplementation(() => {}),
  consoleWarnSpy: vi.spyOn(console, "warn").mockImplementation(() => {}),
});

function createSupabaseMock(options: {
  existingProfile?: {
    id: string;
    handle: string | null;
    display_name_mode?: string | null;
    metadata?: Record<string, unknown> | null;
    paris_arrondissement?: number | null;
  } | null;
  takenHandles?: Record<string, string | null>;
  reservedHandles?: Record<string, string | null>;
  upsertError?: unknown;
}) {
  const state: MockState = {
    select: null,
    filterColumn: null,
    filterValue: null,
  };

  const single = vi.fn(async () => ({
    data: options.upsertError ? null : { id: "user", handle: "resolved_handle" },
    error: options.upsertError ?? null,
  }));
  const upload = vi.fn(async () => ({
    data: { path: "profiles/user/avatar.jpg" },
    error: null,
  }));
  const getPublicUrl = vi.fn((path: string) => ({
    data: {
      publicUrl: `https://supabase.test/storage/v1/object/public/avatars/${path}`,
    },
  }));

  const upsert = vi.fn(() => ({
    select: () => ({
      single,
    }),
  }));

  const maybeSingle = vi.fn(async () => {
    if (state.select?.includes("display_name_mode") && state.filterColumn === "id") {
      return {
        data: options.existingProfile ?? null,
        error: null,
      };
    }

    if (state.select === "id" && state.filterColumn === "handle") {
      const matchedId = options.takenHandles?.[state.filterValue ?? ""];
      return {
        data: matchedId ? { id: matchedId, handle: state.filterValue } : null,
        error: null,
      };
    }

    if (state.select === "id" && state.filterColumn === "previous_handle") {
      const matchedId = options.reservedHandles?.[state.filterValue ?? ""];
      return {
        data: matchedId ? { id: matchedId } : null,
        error: null,
      };
    }

    return { data: null, error: null };
  });

  const eq = vi.fn((column: string, value: string) => {
    state.filterColumn = column;
    state.filterValue = value;
    return chain;
  });

  const select = vi.fn((columns: string) => {
    state.select = columns;
    return chain;
  });

  const chain = {
    select,
    eq,
    gt: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    maybeSingle,
    upsert,
  };

  const supabase = {
    from: vi.fn(() => chain),
    storage: {
      from: vi.fn(() => ({
        upload,
        getPublicUrl,
      })),
    },
  };

  return { supabase, upsert, select, eq, maybeSingle, state, single, upload, getPublicUrl };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  requestAllowedServerResourceMock.mockReset();
});

describe("syncClerkUserToSupabase", () => {
  it("returns null without a privileged client when Clerk has no user", async () => {
    getSupabaseAdminClientMock.mockClear();

    await expect(syncClerkUserToSupabase(null)).resolves.toBeNull();
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });

  it("does not use the privileged fallback when explicitly disabled", async () => {
    getSupabaseAdminClientMock.mockClear();

    await expect(
      syncClerkUserToSupabase(clerkUser({}) as never, {
        allowServiceRoleFallback: false,
      }),
    ).resolves.toBeNull();
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
    expect(assertAccountNotFrozenMock).not.toHaveBeenCalled();
  });

  it("checks the durable freeze before profile or avatar writes", async () => {
    const frozen = new Error("frozen");
    assertAccountNotFrozenMock.mockRejectedValueOnce(frozen);
    const { supabase, upsert, upload } = createSupabaseMock({ existingProfile: null });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await expect(syncClerkUserToSupabase(clerkUser({ id: "user_frozen" }) as never)).rejects.toBe(frozen);
    expect(assertAccountNotFrozenMock).toHaveBeenCalledWith("user_frozen");
    expect(upsert).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it("preserves an existing handle on update", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: { id: "user_1", handle: "custom_handle" },
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({ id: "user_1", username: "custom_handle", firstName: "Maxence", lastName: "Demo" }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        display_name: "custom_handle",
        display_name_mode: "pseudo",
      }),
      { onConflict: "id" },
    );
    const [payload] = upsert.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(payload).not.toHaveProperty("leaderboard_public_opt_in");
    expect(payload).not.toHaveProperty("notification_preferences");
    expect(payload).not.toHaveProperty("handle");
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("generates a unique fallback handle when the base handle is taken", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
      takenHandles: {
        max: "user_other",
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({ id: "user_abcdef123456", username: "max", firstName: "Max", lastName: "" }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        handle: "max_8385344e03390f66",
        display_name: "max_8385344e03390f66",
        display_name_mode: "pseudo",
      }),
      { onConflict: "id" },
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("does not promote profile metadata admin into the Supabase role label", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_admin",
        username: "admin",
        publicMetadata: { profile: "admin" },
        firstName: "Ada",
        lastName: "Admin",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        role_label: "benevole",
        display_name: buildFallbackHandle("user_admin"),
        display_name_mode: "pseudo",
      }),
      { onConflict: "id" },
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("syncs canonical max metadata without using email", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_max",
        username: "max",
        publicMetadata: { role: "max" },
        firstName: "Max",
        lastName: "Owner",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        role_label: "max",
        display_name: "max",
        display_name_mode: "pseudo",
      }),
      { onConflict: "id" },
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["admin", "benevole", "benevole"],
    ["max", "scientifique", "scientifique"],
    ["elu", "admin", "elu"],
    ["admin", "elu", "admin"],
  ] as const)("projects GRANTED_ROLE=%s and ACTIVE_ROLE=%s separately", async (grantedRole, activeRole, expectedActiveRole) => {
    const { supabase, upsert } = createSupabaseMock({ existingProfile: null });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await syncClerkUserToSupabase(
      clerkUser({
        id: grantedRole === "max" ? "user_max" : `user_${grantedRole}_${activeRole}`,
        username: "role_projection",
        publicMetadata: { role: grantedRole, activeRole },
        firstName: "Role",
        lastName: "Projection",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        role_label: grantedRole,
        active_role_label: expectedActiveRole,
      }),
      { onConflict: "id" },
    );
  });

  it("does not promote a normal user from primary or secondary contact emails", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_email_only",
        username: "email_only",
        emailAddresses: [
          { emailAddress: "contact@cleanmymap.fr" },
          { emailAddress: "secondary@cleanmymap.fr" },
        ],
        primaryEmailAddress: { emailAddress: "contact@cleanmymap.fr" },
        firstName: "Email",
        lastName: "Only",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ role_label: "benevole" }),
      { onConflict: "id" },
    );
  });

  it("uses the non-sensitive handle fallback when username and email are absent", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_contact_only",
        username: null,
        emailAddresses: [{ emailAddress: "contact@cleanmymap.fr" }],
        primaryEmailAddress: { emailAddress: "contact@cleanmymap.fr" },
        firstName: "Contact",
        lastName: "Only",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        handle: buildFallbackHandle("user_contact_only"),
        display_name: buildFallbackHandle("user_contact_only"),
      }),
      { onConflict: "id" },
    );
  });

  it("derives the arrondissement from a district zone name during sync", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_zone",
        username: "zone_user",
        publicMetadata: { zoneName: "5e arrondissement" },
        firstName: "Zone",
        lastName: "User",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        paris_arrondissement: 5,
      }),
      { onConflict: "id" },
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("backfills new territory metadata from the legacy arrondissement column", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: {
        id: "user_legacy",
        handle: "legacy_handle",
        display_name_mode: null,
        metadata: null,
        paris_arrondissement: 15,
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_legacy",
        username: "legacy_handle",
        firstName: "Legacy",
        lastName: "Profile",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        paris_arrondissement: 15,
        metadata: expect.objectContaining({
          territoryCountry: "FR",
          territoryLevel: "arrondissement",
          territoryLabel: "Paris 15e",
          territoryArrondissement: 15,
          territoryLocationType: "residence",
          zoneName: "Paris 15e",
          parisArrondissement: 15,
          parisLocationType: "residence",
        }),
      }),
      { onConflict: "id" },
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("updates the Supabase projection and clears Paris after a canonical foreign change", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: {
        id: "user_international",
        handle: "international",
        display_name_mode: null,
        metadata: {
          territoryPreferences: {
            residence: {
              country: "FR",
              level: "arrondissement",
              label: "Paris 15e",
              subtitle: "Paris",
              arrondissement: 15,
              arrondissementCity: "Paris",
            },
            work: null,
          },
          territoryCountry: "FR",
          territoryLabel: "Paris 15e",
          territoryArrondissement: 15,
          parisArrondissement: 15,
          unrelatedPreference: "keep",
        },
        paris_arrondissement: 15,
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_international",
        username: "international",
        unsafeMetadata: {
          territoryPreferences: {
            residence: {
              country: "CA",
              level: "province",
              label: "Québec",
              subtitle: "Canada",
              arrondissement: null,
              arrondissementCity: null,
              administrativeCode: "QC",
            },
            work: null,
          },
        },
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        paris_arrondissement: null,
        metadata: expect.objectContaining({
          territoryCountry: "CA",
          territoryLabel: "Québec",
          territoryAdministrativeCode: "QC",
          unrelatedPreference: "keep",
        }),
      }),
      { onConflict: "id" },
    );
    const [payload] = upsert.mock.calls.at(-1) as unknown as [Record<string, unknown>];
    expect(payload.metadata).not.toHaveProperty("parisArrondissement");
    expect(payload.metadata).not.toHaveProperty("territoryArrondissement");
  });

  it("preserves a pseudo display preference during sync", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: {
        id: "user_2",
        handle: "custom_handle",
        display_name_mode: "pseudo",
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_2",
        username: "handle_mode",
        firstName: "Mode",
        lastName: "Pseudo",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        display_name_mode: "pseudo",
        display_name: "custom_handle",
      }),
      { onConflict: "id" },
    );
    const [payload] = upsert.mock.calls.at(-1) as unknown as [Record<string, unknown>];
    expect(payload).not.toHaveProperty("handle");
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("uses the resolved non-sensitive handle for pseudo mode without a username", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_contact_only",
        username: null,
        emailAddresses: [{ emailAddress: "private@example.org" }],
        primaryEmailAddress: { emailAddress: "private@example.org" },
        primaryPhoneNumber: { phoneNumber: "+33612345678" },
        publicMetadata: { display_name_mode: "pseudo" },
        firstName: "",
        lastName: "",
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        handle: buildFallbackHandle("user_contact_only"),
        display_name_mode: "pseudo",
        display_name: buildFallbackHandle("user_contact_only"),
      }),
      { onConflict: "id" },
    );
  });

  it("uses Clerk metadata for the display mode when the profile projection is stale", async () => {
    const { supabase, upsert } = createSupabaseMock({
      existingProfile: { id: "user_clerk_mode", handle: "clerk_handle", display_name_mode: null },
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_clerk_mode",
        username: "clerk_handle",
        firstName: "Ada",
        lastName: "Lovelace",
        unsafeMetadata: { display_name_mode: "pseudo" },
      }) as never,
    );

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ display_name_mode: "pseudo", display_name: "clerk_handle" }),
      { onConflict: "id" },
    );
  });

  it("mirrors Clerk avatars into Supabase Storage when available", async () => {
    const { supabase, upsert, upload } = createSupabaseMock({
      existingProfile: null,
    });
    getSupabaseAdminClientMock.mockReturnValue(supabase);
    requestAllowedServerResourceMock.mockResolvedValue(
      new Response(new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)], { type: "image/jpeg" }), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );

    const { consoleErrorSpy, consoleWarnSpy } = silenceSyncLogs();

    await syncClerkUserToSupabase(
      clerkUser({
        id: "user_clerk_avatar",
        username: "avatar_user",
        imageUrl: "https://img.clerk.com/avatar.jpg",
        firstName: "Avatar",
        lastName: "User",
      }) as never,
    );

    expect(upload).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        avatar_url: expect.stringContaining("/storage/v1/object/public/avatars/"),
      }),
      { onConflict: "id" },
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });
});

describe("trySyncClerkUserToSupabase", () => {
  it("returns the delegated sync result and forwards options", async () => {
    const user = clerkUser({ id: "user_safe" }) as never;
    const result = { id: "user_safe" };
    const sync = vi.fn().mockResolvedValue(result);

    await expect(
      trySyncClerkUserToSupabase(user, sync, { allowServiceRoleFallback: false }),
    ).resolves.toBe(result);
    expect(sync).toHaveBeenCalledWith(user, { allowServiceRoleFallback: false });
  });

  it("converts delegated sync errors into a null result", async () => {
    const sync = vi.fn().mockRejectedValue(new Error("sync failed"));

    await expect(trySyncClerkUserToSupabase(clerkUser({}) as never, sync)).resolves.toBeNull();
  });
});
