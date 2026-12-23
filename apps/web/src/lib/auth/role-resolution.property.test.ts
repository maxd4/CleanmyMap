import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import { extractRole, isAdminRole } from "./role-resolution";

const roles = ["benevole", "coordinateur", "scientifique", "entreprise", "elu", "admin", "max"] as const;

describe("role resolution properties", () => {
  it("normalizes only canonical public role values", async () => {
    await fc.assert(fc.property(fc.constantFrom(...roles), fc.boolean(), (role, upper) => {
      const supplied = upper ? role.toUpperCase() : role;
      expect(extractRole({ role: `  ${supplied}  ` })).toBe(role);
    }), propertyTestOptions);
  });

  it("does not grant admin from private or legacy role fields", async () => {
    await fc.assert(fc.property(fc.string(), (untrustedRole) => {
      expect(isAdminRole({
        publicMetadata: { role_name: "admin", app_role: "admin" },
        privateMetadata: { role: untrustedRole },
      })).toBe(false);
    }), propertyTestOptions);
  });
});
