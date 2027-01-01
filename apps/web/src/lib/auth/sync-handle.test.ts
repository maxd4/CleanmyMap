import type { User } from "@clerk/nextjs/server";
import { describe, expect, it, vi } from "vitest";
import { resolveUniqueHandle } from "./sync-handle";

function makeSupabase(
  occupiedHandles: ReadonlySet<string>,
  reservedHandles: ReadonlySet<string> = new Set(),
) {
  const supabase = {
    from: vi.fn(() => {
      let column = "";
      let handle = "";
      const chain = {
        select: vi.fn(() => chain),
        eq: vi.fn((nextColumn: string, value: string) => {
          column = nextColumn;
          handle = value;
          return chain;
        }),
        gt: vi.fn(() => chain),
        neq: vi.fn(() => chain),
        maybeSingle: vi.fn(async () => {
          const matches = column === "previous_handle"
            ? reservedHandles.has(handle)
            : occupiedHandles.has(handle);
          return matches
            ? { data: { id: "another-user" }, error: null }
            : { data: null, error: null };
        }),
      };
      return chain;
    }),
  };
  return supabase as never;
}

function clerkUser(id: string, username: string | null): Pick<User, "id" | "username"> {
  return { id, username };
}

describe("resolveUniqueHandle", () => {
  it("keeps valid existing handles unchanged", async () => {
    await expect(
      resolveUniqueHandle(makeSupabase(new Set()), clerkUser("user_new", "changed"), "chosen_name"),
    ).resolves.toBe("chosen_name");
  });

  it("does not assign a handle reserved as another profile's current previous handle", async () => {
    const handle = await resolveUniqueHandle(
      makeSupabase(new Set(), new Set(["reserved_name"])),
      clerkUser("user_reserved", "reserved_name"),
      null,
    );

    expect(handle).not.toBe("reserved_name");
    expect(handle).toMatch(/^reserved_name_[a-f0-9]{16}$/u);
  });

  it.each(["ab", "admin", "@@invalid", ""])("replaces a short, invalid, or reserved Clerk username with a safe initial handle: %s", async (username) => {
    const handle = await resolveUniqueHandle(
      makeSupabase(new Set()),
      clerkUser("x", username),
      null,
    );

    expect(handle).toMatch(/^[a-z0-9]+(?:_[a-z0-9]+)*$/u);
    expect(handle.length).toBeGreaterThanOrEqual(3);
    expect(handle.length).toBeLessThanOrEqual(30);
    expect(handle).not.toBe("admin");
  });

  it("uses stable Clerk identity when long usernames normalize to the same handle", async () => {
    const first = await resolveUniqueHandle(
      makeSupabase(new Set(["abcdefghijklmnopqrstuvwx123456"])),
      clerkUser("user_0123456789abcdef", "abcdefghijklmnopqrstuvwx1234567890"),
      null,
    );
    const second = await resolveUniqueHandle(
      makeSupabase(new Set(["abcdefghijklmnopqrstuvwx123456"])),
      clerkUser("user_fedcba9876543210", "abcdefghijklmnopqrstuvwx1234567890"),
      null,
    );

    expect(first).not.toBe(second);
    expect(first).toHaveLength(30);
    expect(second).toHaveLength(30);
    expect(first).toMatch(/^[a-z0-9_]+$/);
    expect(second).toMatch(/^[a-z0-9_]+$/);
  });

  it("does not use email as the handle identity input", async () => {
    const resolveForEmail = (email: string) => {
      const user = { ...clerkUser("user_stable", "same_name"), emailAddresses: [{ emailAddress: email }] };
      return resolveUniqueHandle(makeSupabase(new Set(["same_name"])), user, null);
    };

    await expect(resolveForEmail("first@example.test")).resolves.toBe(
      await resolveForEmail("changed@example.test"),
    );
  });

  it("keeps Unicode lookalikes in ASCII handles distinct when normalized candidates are occupied", async () => {
    const existing = new Set(["alice_example", "lice_example"]);
    const latin = await resolveUniqueHandle(
      makeSupabase(existing), clerkUser("user_latin", "alice@example"), null,
    );
    const unicode = await resolveUniqueHandle(
      makeSupabase(existing), clerkUser("user_unicode", "аlice@example"), null,
    );

    expect(latin).not.toBe(unicode);
    expect(latin).toMatch(/^[a-z0-9_]+$/);
    expect(unicode).toMatch(/^[a-z0-9_]+$/);
  });

  it("checks every fallback and fails closed when all candidates are occupied", async () => {
    const id = "user_exhausted";
    const suffix = (await import("node:crypto")).createHash("sha256").update(id).digest("hex").slice(0, 16);
    const handles = new Set<string>(["taken_name"]);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const attemptSuffix = attempt === 0 ? suffix : `${suffix}${attempt}`;
      handles.add(`taken_name_${attemptSuffix}`.slice(0, 30));
    }

    await expect(
      resolveUniqueHandle(makeSupabase(handles), clerkUser(id, "taken_name"), null),
    ).rejects.toThrow("Unable to resolve an available handle");
  });
});
