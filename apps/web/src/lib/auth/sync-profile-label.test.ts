import { describe, expect, it } from "vitest";
import { resolveDisplayNameForUser, resolveDisplayNameModeForUser } from "./sync-profile-label";

function user(overrides: Record<string, unknown> = {}) {
  return {
    id: "user_private_id",
    firstName: "Ada",
    lastName: "Lovelace",
    username: null,
    unsafeMetadata: {},
    publicMetadata: {},
    privateMetadata: {},
    ...overrides,
  } as never;
}

function profile(display_name_mode: string | null) {
  return {
    id: "user_private_id",
    handle: "ada_l",
    display_name_mode,
    avatar_url: null,
    metadata: null,
    paris_arrondissement: null,
  };
}

describe("Clerk profile label projection", () => {
  it("defaults a new account without a saved choice to pseudo and preserves explicit full name", () => {
    expect(resolveDisplayNameModeForUser(user(), null)).toBe("pseudo");
    expect(resolveDisplayNameModeForUser(user(), profile("full_name"))).toBe("full_name");
    expect(resolveDisplayNameModeForUser(user({ unsafeMetadata: { display_name_mode: "pseudo" } }), profile("full_name"))).toBe("pseudo");
  });

  it("writes a safe pseudonym projection without Clerk name or id fallbacks", () => {
    const newUser = user();
    expect(resolveDisplayNameForUser(newUser, "pseudo", "ada_l")).toBe("ada_l");
    expect(resolveDisplayNameForUser(newUser, "pseudo", "")).toBe("Membre");
    expect(resolveDisplayNameForUser(newUser, "full_name", "")).toBe("Ada Lovelace");
    expect(resolveDisplayNameForUser(user({ firstName: null, lastName: null }), "full_name", "")).toBe("Membre");
  });
});
