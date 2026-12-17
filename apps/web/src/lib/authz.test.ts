import { describe, expect, it } from "vitest";
import { vi } from "vitest";
import {
  __authz_testables,
  isAdminRole,
  requireAdminAccess,
  requireAuthenticatedAccess,
} from "./authz";
import { resolveIdentityActiveRole } from "./authz-identity";

const authMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock, clerkClient: vi.fn() }));

vi.mock("@/lib/env", () => ({
  env: { CLERK_IMU_OWNER_USER_ID: "owner" },
}));

describe("authz helpers", () => {
  it("returns the authenticated Clerk identity through the server guard", async () => {
    authMock.mockResolvedValue({ userId: "user-1" });

    await expect(requireAuthenticatedAccess()).resolves.toEqual({ ok: true, userId: "user-1" });
  });

  it("rejects an unauthenticated admin access request", async () => {
    authMock.mockResolvedValue({ userId: null });

    await expect(requireAdminAccess()).resolves.toEqual({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });
  });

  it("projects dev-auth bypass roles through the canonical profile resolver", () => {
    expect(__authz_testables.resolveDevAuthBypassRole("owner", "max")).toBe("max");
    expect(__authz_testables.resolveDevAuthBypassRole("user", "admin")).toBe("admin");
    expect(__authz_testables.resolveDevAuthBypassRole("user", "invalid")).toBe("benevole");
  });

  it.each([
    ["benevole", "admin", "benevole"],
    ["benevole", "max", "benevole"],
    ["max", "benevole", "benevole"],
    ["admin", "scientifique", "scientifique"],
    ["admin", "elu", "admin"],
    ["admin", "max", "admin"],
    ["admin", undefined, "admin"],
    ["max", "invalid-profile", "max"],
  ] as const)(
    "resolves ACTIVE_ROLE independently from GRANTED_ROLE (%s, %s)",
    (role, activeProfile, expected) => {
      expect(
        resolveIdentityActiveRole(
          {
            publicMetadata: activeProfile === undefined ? {} : { activeProfile },
            privateMetadata: {},
          } as never,
          role,
        ),
      ).toBe(expected);
    },
  );

  it("falls back to the real role when the public activeProfile is invalid", () => {
    expect(
      resolveIdentityActiveRole(
        {
          publicMetadata: { activeProfile: "not-a-profile" },
          privateMetadata: { activeProfile: "scientifique" },
        } as never,
        "admin",
      ),
    ).toBe("admin");
  });

  it("ignores privileged active metadata when the server-resolved role is benevole", () => {
    expect(
      resolveIdentityActiveRole(
        {
          publicMetadata: {
            role: "max",
            activeRole: "max",
            activeProfile: "admin",
          },
          privateMetadata: { role: "admin", activeRole: "max" },
        } as never,
        "benevole",
      ),
    ).toBe("benevole");
  });
  it("accepts admin role from public metadata", () => {
    expect(
      isAdminRole({ publicMetadata: { role: "admin" }, privateMetadata: {} }),
    ).toBe(true);
  });

  it("does not accept admin role from private metadata", () => {
    expect(
      isAdminRole({ publicMetadata: {}, privateMetadata: { role: "admin" } }),
    ).toBe(false);
  });

  it("does not accept admin role from profile metadata fallback", () => {
    expect(
      isAdminRole({
        publicMetadata: { profile: "admin" },
        privateMetadata: {},
      }),
    ).toBe(false);
  });

  it("does not treat IMU metadata as admin authorization", () => {
    expect(
      isAdminRole({
        publicMetadata: { role: "super_admin" },
        privateMetadata: {},
      }),
    ).toBe(false);
  });

  it("rejects non admin role", () => {
    expect(
      isAdminRole({
        publicMetadata: { role: "member" },
        privateMetadata: { role: "viewer" },
      }),
    ).toBe(false);
  });

  it("extracts badge ids from metadata arrays only", () => {
    expect(
      __authz_testables.extractBadgeIds({ badges: ["pioneer", "mentor"] }),
    ).toEqual(["pioneer", "mentor"]);
    expect(__authz_testables.extractBadgeIds({ badges: "pioneer" })).toEqual(
      [],
    );
  });

  it("maps badge ids to display badges with fallback", () => {
    const badges = __authz_testables.mapBadgeIdsToBadges([
      "admin",
      "custom_badge",
    ]);
    expect(badges.some((badge) => badge.id === "admin")).toBe(true);
    expect(badges.some((badge) => badge.id === "custom_badge")).toBe(true);
  });

  it("builds actor options from first name, username and user id", () => {
    const options = __authz_testables.buildActorNameOptions(
      "Max",
      "max.clean",
      "user_123",
    );
    expect(options).toEqual(["Max", "max.clean", "user_123"]);
  });

  it("resolves actor name from clerk options", () => {
    const selected = __authz_testables.resolveActorNameFromClerk(
      ["Max", "max.clean", "user_123"],
      "max.clean",
    );
    const fallback = __authz_testables.resolveActorNameFromClerk(
      ["Max", "max.clean", "user_123"],
      "unknown",
    );
    expect(selected).toBe("max.clean");
    expect(fallback).toBe("Max");
  });

  it("normalizes the account display name mode", () => {
    expect(__authz_testables.normalizeDisplayNameMode("pseudo")).toBe("pseudo");
    expect(__authz_testables.normalizeDisplayNameMode("full_name")).toBe("full_name");
    expect(__authz_testables.normalizeDisplayNameMode("unknown")).toBe("full_name");
  });

  it("resolves display names from the selected mode", () => {
    expect(
      __authz_testables.resolveAccountDisplayName({
        firstName: "Ada",
        lastName: "Admin",
        username: "ada_admin",
        userId: "user_1",
        mode: "full_name",
      }),
    ).toBe("Ada Admin");
    expect(
      __authz_testables.resolveAccountDisplayName({
        firstName: "Ada",
        lastName: "Admin",
        username: "ada_admin",
        userId: "user_1",
        mode: "pseudo",
      }),
    ).toBe("ada_admin");
    expect(
      __authz_testables.resolveAccountDisplayName({
        firstName: "",
        lastName: "",
        username: "",
        userId: "user_1",
        mode: "pseudo",
      }),
    ).toBe("Membre");
    expect(
      __authz_testables.resolveAccountDisplayName({
        firstName: "Ada",
        lastName: "Admin",
        username: "   ",
        userId: "user_1",
        mode: "pseudo",
      }),
    ).toBe("Membre");
  });
});
