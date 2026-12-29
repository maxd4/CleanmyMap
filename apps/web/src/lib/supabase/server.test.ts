import { beforeEach, describe, expect, it, vi } from "vitest";

const createClientMock = vi.hoisted(() =>
  vi.fn((
    url: string,
    key: string,
    options: {
      global?: { fetch?: () => Promise<never> };
        auth?: {
          persistSession: boolean;
          autoRefreshToken: boolean;
          detectSessionInUrl: boolean;
        };
    },
  ) => {
    return { client: Boolean(url && key && options) };
  }),
);
const testEnv = vi.hoisted(() => ({
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co" as string | undefined,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_test_abcdefghijklmnopqrstuvwxyz" as string | undefined,
  SUPABASE_SERVICE_ROLE_KEY: "service_role_test_abcdefghijklmnopqrstuvwxyz" as string | undefined,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  env: testEnv,
}));

describe("server Supabase client boundary", () => {
  beforeEach(() => {
    createClientMock.mockReset();
    createClientMock.mockReturnValue({ client: true });
    Object.assign(testEnv, {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_test_abcdefghijklmnopqrstuvwxyz",
      SUPABASE_SERVICE_ROLE_KEY: "service_role_test_abcdefghijklmnopqrstuvwxyz",
    });
    vi.unstubAllEnvs();
  });

  it("uses the anon key unless the service role is explicitly requested", async () => {
    const { getSupabaseServerClient, getSupabaseAdminClient } = await import("./server");

    getSupabaseServerClient();
    getSupabaseServerClient(true);
    getSupabaseAdminClient();

    expect(createClientMock.mock.calls.map(([, key]) => key)).toEqual([
      "sb_test_abcdefghijklmnopqrstuvwxyz",
      "service_role_test_abcdefghijklmnopqrstuvwxyz",
      "service_role_test_abcdefghijklmnopqrstuvwxyz",
    ]);
  });

  it("fails closed with an invalid URL outside production", async () => {
    testEnv.NEXT_PUBLIC_SUPABASE_URL = "http://remote.example.supabase.co";
    const { getSupabaseServerClient } = await import("./server");

    const client = getSupabaseServerClient();
    const fetch = createClientMock.mock.calls[0]?.[2].global?.fetch;

    expect(createClientMock).toHaveBeenCalledWith(
      "https://invalid.supabase.local",
      "invalid-key-for-dev",
      expect.any(Object),
    );
    expect(client).toEqual({ client: true });
    if (!fetch) throw new Error("Fail-fast Supabase fetch was not configured");
    await expect(fetch()).rejects.toThrow("NEXT_PUBLIC_SUPABASE_URL is missing or invalid");
  });

  it("fails closed with a missing service-role key outside production", async () => {
    testEnv.SUPABASE_SERVICE_ROLE_KEY = undefined;
    const { getSupabaseServerClient } = await import("./server");

    getSupabaseServerClient(true);

    expect(createClientMock).toHaveBeenCalledWith(
      "https://invalid.supabase.local",
      "invalid-key-for-dev",
      expect.any(Object),
    );
    const fetch = createClientMock.mock.calls[0]?.[2].global?.fetch;
    if (!fetch) throw new Error("Fail-fast Supabase fetch was not configured");
    await expect(fetch()).rejects.toThrow(
      "Supabase service role key is missing or invalid",
    );
  });
});
