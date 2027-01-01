import { describe, expect, it } from "vitest";
import {
  resolveIdentityActorNameOptions,
  resolveIdentityDisplayNameMode,
  resolveIdentityDisplayName,
  resolveIdentityHandle,
  resolveIdentityNameParts,
} from "./authz-identity-names";
import { buildFallbackHandle } from "@/lib/domain/auth/identity-handle";

function clerkUser(overrides: Record<string, unknown> = {}) {
  return {
    firstName: null,
    lastName: null,
    username: null,
    primaryEmailAddress: null,
    primaryPhoneNumber: null,
    ...overrides,
  } as never;
}

function storedProfile(overrides: Record<string, unknown> = {}) {
  return {
    display_name: null,
    display_name_mode: null,
    handle: null,
    ...overrides,
  } as never;
}

describe("identity username and application handle semantics", () => {
  it("keeps a present Clerk username unchanged", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({ username: "historical_pseudo" }),
    );

    expect(parts.username).toBe("historical_pseudo");
    expect(resolveIdentityHandle(parts.username, "user_present", null)).toBe(
      "historical_pseudo",
    );
  });

  it("reads the durable display mode from Clerk metadata before the projection", () => {
    const user = clerkUser({ unsafeMetadata: { display_name_mode: "pseudo" } });
    expect(resolveIdentityDisplayNameMode("user_metadata_mode", storedProfile(), user)).toBe("pseudo");
  });

  it("defaults accounts without a saved mode to pseudo and preserves explicit historical choices", () => {
    expect(resolveIdentityDisplayNameMode("new-user", null, clerkUser())).toBe("pseudo");
    expect(resolveIdentityDisplayNameMode("existing-user", storedProfile({ display_name_mode: "full_name" }), clerkUser())).toBe("full_name");
    expect(resolveIdentityDisplayNameMode("chosen-user", storedProfile({ display_name_mode: "full_name" }), clerkUser({ unsafeMetadata: { display_name_mode: "pseudo" } }))).toBe("pseudo");
  });

  it("does not expose an email as username when Clerk username is absent", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({ primaryEmailAddress: { emailAddress: "private@example.org" } }),
    );
    const handle = resolveIdentityHandle(parts.username, "user_email_only", null);

    expect(parts.username).toBeNull();
    expect(handle).toBe(buildFallbackHandle("user_email_only"));
    expect(handle).not.toContain("private@example.org");
    expect(resolveIdentityActorNameOptions("", parts.username, handle)).toEqual([
      handle,
    ]);
  });

  it("does not expose a phone number as username when Clerk username is absent", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({ primaryPhoneNumber: { phoneNumber: "+33612345678" } }),
    );

    expect(parts.username).toBeNull();
    expect(
      resolveIdentityDisplayName(
        "",
        "",
        parts.username,
        resolveIdentityHandle(parts.username, "user_phone_only", null),
        "user_phone_only",
        "full_name",
        null,
      ),
    ).not.toContain("+33612345678");
  });

  it("uses full_name without requiring a Clerk username", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({ firstName: "Ada", lastName: "Lovelace" }),
    );
    const handle = resolveIdentityHandle(parts.username, "user_full_name", null);

    expect(parts.username).toBeNull();
    expect(
      resolveIdentityDisplayName(
        parts.firstName,
        parts.lastName,
        parts.username,
        handle,
        "user_full_name",
        "full_name",
        null,
      ),
    ).toBe("Ada Lovelace");
  });

  it("never uses a raw Clerk id when name and handle fallbacks are empty", () => {
    expect(resolveIdentityDisplayName("", "", null, "", "user_private_id", "full_name", null)).toBe("Membre");
  });

  it("keeps legacy pseudo mode safe without a username", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({
        primaryEmailAddress: { emailAddress: "private@example.org" },
        primaryPhoneNumber: { phoneNumber: "+33612345678" },
      }),
    );
    const handle = resolveIdentityHandle(parts.username, "user_legacy_pseudo", storedProfile({
      display_name_mode: "pseudo",
    }));

    expect(parts.username).toBeNull();
    expect(
      resolveIdentityDisplayName(
        parts.firstName,
        parts.lastName,
        parts.username,
        handle,
        "user_legacy_pseudo",
        "pseudo",
        storedProfile({ display_name_mode: "pseudo" }),
      ),
    ).toBe(handle);
    expect(handle).not.toContain("@");
    expect(handle).not.toContain("+");
  });

  it("does not fall back to a real name or stored display name in pseudo mode without a handle", () => {
    expect(resolveIdentityDisplayName(
      "Ada", "Lovelace", null, "", "user_private", "pseudo",
      storedProfile({ display_name: "Ada Lovelace", display_name_mode: "pseudo" }),
    )).toBe("Membre");
  });

  it("uses only a database-contract-valid handle as a public label", () => {
    expect(resolveIdentityDisplayName("Ada", "Lovelace", null, "valid_handle", "user_private", "pseudo", null)).toBe("valid_handle");
    expect(resolveIdentityDisplayName("Ada", "Lovelace", null, "Ada Lovelace", "user_private", "pseudo", null)).toBe("Membre");
    expect(resolveIdentityDisplayName("Ada", "Lovelace", null, "admin", "user_private", "pseudo", null)).toBe("Membre");
  });

  it("preserves historical application handles", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({ username: "old_clerk_username" }),
    );
    const handle = resolveIdentityHandle(
      parts.username,
      "user_historical",
      storedProfile({ handle: "legacy_handle" }),
    );

    expect(parts.username).toBe("old_clerk_username");
    expect(handle).toBe("legacy_handle");
  });

  it("uses the historical application handle when full_name has no name parts", () => {
    const parts = resolveIdentityNameParts(
      clerkUser({ username: "new_clerk_username" }),
    );
    const handle = resolveIdentityHandle(
      parts.username,
      "user_historical",
      storedProfile({ handle: "legacy_handle" }),
    );

    expect(
      resolveIdentityDisplayName(
        parts.firstName,
        parts.lastName,
        parts.username,
        handle,
        "user_historical",
        "full_name",
        storedProfile({ handle: "legacy_handle" }),
      ),
    ).toBe("legacy_handle");
  });
});
