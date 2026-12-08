import { beforeEach, describe, expect, it, vi } from "vitest";

type RlsClientOptions = {
  auth: {
    persistSession: boolean;
    autoRefreshToken: boolean;
    detectSessionInUrl: boolean;
  };
  accessToken: () => Promise<string | null>;
};

const getTokenMock = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const createClientMock = vi.hoisted(() => vi.fn<(
  url: string,
  key: string,
  options: RlsClientOptions,
) => unknown>());
const mockEnv = vi.hoisted(() => ({
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_test_abcdefghijklmnopqrstuvwxyz",
  NEXT_PUBLIC_CLERK_SUPABASE_JWT_TEMPLATE: "clerk-supabase",
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({
    getToken: getTokenMock,
  }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

vi.mock("@/lib/env", () => ({
  env: mockEnv,
}));

describe("getSupabaseClerkRlsClient", () => {
  beforeEach(() => {
    mockEnv.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    mockEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_test_abcdefghijklmnopqrstuvwxyz";
    mockEnv.NEXT_PUBLIC_CLERK_SUPABASE_JWT_TEMPLATE = "clerk-supabase";
    vi.stubEnv("CMM_SUPABASE_TEST_ENVIRONMENT", "");
    vi.stubEnv("CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION", "");
    getTokenMock.mockReset();
    createClientMock.mockReset();
  });

  it("creates a native Clerk/Supabase client using the session token", async () => {
    getTokenMock.mockResolvedValue("native-session-token");
    const client = { from: vi.fn() };
    createClientMock.mockReturnValue(client);

    const { getSupabaseClerkRlsClient } = await import("./clerk-rls");
    await expect(getSupabaseClerkRlsClient()).resolves.toBe(client);

    expect(getTokenMock).toHaveBeenCalledTimes(1);
    expect(getTokenMock).toHaveBeenCalledWith({
      template: "clerk-supabase",
    });
    expect(createClientMock).toHaveBeenCalledTimes(1);

    const call = createClientMock.mock.calls[0];
    expect(call).toBeDefined();
    if (!call) throw new Error("Supabase client creation call is missing.");
    const options = call[2];
    expect(options).toEqual(
      expect.objectContaining({
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }),
    );
    expect(typeof options.accessToken).toBe("function");
    await expect(options.accessToken()).resolves.toBe("native-session-token");
  });

  it("returns null when no Clerk session token is available", async () => {
    getTokenMock.mockResolvedValue(null);

    const { getSupabaseClerkRlsClient } = await import("./clerk-rls");
    await expect(getSupabaseClerkRlsClient()).resolves.toBeNull();

    expect(getTokenMock).toHaveBeenCalledTimes(1);
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("throws when a required RLS client cannot be created", async () => {
    getTokenMock.mockResolvedValue(null);

    const { requireSupabaseClerkRlsClient } = await import("./clerk-rls");

    await expect(requireSupabaseClerkRlsClient()).rejects.toMatchObject({
      code: "CLERK_SESSION_TOKEN_UNAVAILABLE",
    });
  });

  it("allows HTTP only for the explicitly authorized loopback ephemeral Supabase API", async () => {
    mockEnv.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    vi.stubEnv("CMM_SUPABASE_TEST_ENVIRONMENT", "ephemeral");
    vi.stubEnv("CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION", "I_UNDERSTAND_EPHEMERAL_ONLY");
    getTokenMock.mockResolvedValue("native-session-token");
    const client = { from: vi.fn() };
    createClientMock.mockReturnValue(client);

    const { getSupabaseClerkRlsClient } = await import("./clerk-rls");
    await expect(getSupabaseClerkRlsClient()).resolves.toBe(client);
    expect(createClientMock).toHaveBeenCalledWith(
      "http://127.0.0.1:54321",
      "sb_test_abcdefghijklmnopqrstuvwxyz",
      expect.any(Object),
    );
  });

  it("rejects local HTTP unless both ephemeral guards are present", async () => {
    mockEnv.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    getTokenMock.mockResolvedValue("native-session-token");

    const { requireSupabaseClerkRlsClient } = await import("./clerk-rls");
    await expect(requireSupabaseClerkRlsClient()).rejects.toMatchObject({ code: "SUPABASE_URL_REJECTED" });
    expect(createClientMock).not.toHaveBeenCalled();
  });
});
