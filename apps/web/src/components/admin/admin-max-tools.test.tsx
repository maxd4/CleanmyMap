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
      identity: {
        userId: "max-1",
        displayName: "Compte max",
        handle: "compte-max",
        firstName: "Compte",
        username: "compte-max",
        email: null,
        currentLevel: 1,
        actorNameOptions: ["Compte", "compte-max"],
        role: "max",
        activeRole: "max",
        activeProfile: "max",
        badges: [],
      },
    }));

    expect(markup).toContain('href="/admin/godmode"');
    expect(markup).toContain("Contrôle système");
    expect(markup).toContain('href="/admin/brigade-verte"');
    expect(markup).toContain("Brigade Verte");
  });
});
