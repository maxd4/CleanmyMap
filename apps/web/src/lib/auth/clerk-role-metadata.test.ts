import { describe, expect, it } from "vitest";
import { buildClerkRolePublicMetadata } from "./clerk-role-metadata";

describe("buildClerkRolePublicMetadata", () => {
  it("aligns the canonical role and profile and defaults an absent active role", () => {
    expect(buildClerkRolePublicMetadata({ theme: "dark" }, "admin")).toEqual({
      theme: "dark",
      role: "admin",
      profile: "admin",
      activeRole: "admin",
    });
  });

  it("preserves a lower active role authorized by the new granted role", () => {
    expect(buildClerkRolePublicMetadata({ activeRole: "benevole", profile: "coordinateur" }, "admin")).toEqual({
      role: "admin",
      profile: "admin",
      activeRole: "benevole",
    });
  });

  it("falls back to the granted role when the previous active role is no longer authorized", () => {
    expect(buildClerkRolePublicMetadata({ activeRole: "admin" }, "benevole")).toEqual({
      role: "benevole",
      profile: "benevole",
      activeRole: "benevole",
    });
  });
});
