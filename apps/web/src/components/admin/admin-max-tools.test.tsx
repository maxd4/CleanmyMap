import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listManagedRoleAccounts: vi.fn(async () => []),
}));

vi.mock("@/lib/admin/role-management", () => ({
  listManagedRoleAccounts: mocks.listManagedRoleAccounts,
}));
vi.mock("./role-management-panel", () => ({
  RoleManagementPanel: () => null,
}));

import { AdminMaxTools } from "./admin-max-tools";

describe("max-only administrative entry points", () => {
  it("places system control and Brigade Verte in the advanced administration panel", async () => {
    const markup = renderToStaticMarkup(await AdminMaxTools({
      displayName: "Compte max",
      identity: { userId: "max-1", role: "max", activeRole: "max" },
    }));

    expect(markup).toContain('href="/admin/godmode"');
    expect(markup).toContain("Contrôle système");
    expect(markup).toContain('href="/admin/brigade-verte"');
    expect(markup).toContain("Brigade Verte");
  });
});
