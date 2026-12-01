import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminAccess: vi.fn(),
  redirect: vi.fn((destination: string): never => {
    throw new Error(`redirect:${destination}`);
  }),
  enhancedAdmin: vi.fn(() => "FEATURE_FLAGS_PANEL"),
}));

vi.mock("@/lib/authz", () => ({ requireAdminAccess: mocks.requireAdminAccess }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: mocks.redirect,
}));
vi.mock("@/components/admin/enhanced-admin", () => ({ EnhancedAdmin: mocks.enhancedAdmin }));

import AdminFormPage from "./page";

describe("/admin/forms access boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["anonymous", { ok: false, status: 401, error: "Unauthorized" }, "/auth/signin", false],
    ["benevole", { ok: false, status: 403, error: "Forbidden" }, "/", false],
    ["admin", { ok: true, userId: "admin-1" }, null, true],
    ["max", { ok: true, userId: "max-1" }, null, true],
  ] as const)("enforces the canonical admin guard for %s", async (_role, access, redirectTo, allowed) => {
    mocks.requireAdminAccess.mockResolvedValueOnce(access);

    if (!allowed) {
      await expect(AdminFormPage()).rejects.toThrow(`redirect:${redirectTo}`);
      expect(mocks.redirect).toHaveBeenCalledWith(redirectTo);
      expect(mocks.enhancedAdmin).not.toHaveBeenCalled();
      return;
    }

    const markup = renderToStaticMarkup(await AdminFormPage());

    expect(mocks.requireAdminAccess).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(markup).toContain("FEATURE_FLAGS_PANEL");
    expect(mocks.enhancedAdmin).toHaveBeenCalledTimes(1);
  });
});
