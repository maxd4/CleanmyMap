import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireAdminAccess: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAdminAccess: mocks.requireAdminAccess }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import InstitutionalRelationsAdminPage, { dynamic, metadata } from "./page";

describe("institutional relations admin route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redirect.mockImplementation((path: string) => { throw new Error(`redirect:${path}`); });
  });

  it("redirects unauthorized requests before rendering the private CRM", async () => {
    mocks.requireAdminAccess.mockResolvedValue({ ok: false, status: 403 });
    await expect(InstitutionalRelationsAdminPage()).rejects.toThrow("redirect:/");
  });

  it("retains private dynamic route metadata", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
