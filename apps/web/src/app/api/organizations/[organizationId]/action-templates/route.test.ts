import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), list: vi.fn(), blank: vi.fn(), fromAction: vi.fn(),
  update: vi.fn(), archive: vi.fn(), duplicate: vi.fn(), prefill: vi.fn(),
  TemplateError: class extends Error { constructor(public status: number) { super(); } },
}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/organizations/action-templates", () => ({
  ActionTemplateServiceError: mocks.TemplateError,
  listActionTemplates: mocks.list,
  createBlankActionTemplate: mocks.blank,
  createActionTemplateFromAction: mocks.fromAction,
  updateActionTemplate: mocks.update,
  archiveActionTemplate: mocks.archive,
  duplicateActionTemplate: mocks.duplicate,
  readActionTemplatePrefill: mocks.prefill,
}));

const organizationId = "00000000-0000-4000-8000-000000000001";
const templateId = "00000000-0000-4000-8000-000000000002";
const collectionContext = { params: Promise.resolve({ organizationId }) };
const itemContext = { params: Promise.resolve({ organizationId, templateId }) };
function request(method: string, url: string, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

describe("organization action-template API", () => {
  beforeEach(() => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "clerk-a" });
    mocks.rate.mockResolvedValue(null);
    mocks.list.mockResolvedValue([]);
    mocks.blank.mockResolvedValue({ id: templateId });
    mocks.fromAction.mockResolvedValue({ id: templateId });
    mocks.update.mockResolvedValue({ id: templateId });
    mocks.archive.mockResolvedValue({ id: templateId, archived_at: "2026-12-30T00:00:00Z" });
    mocks.duplicate.mockResolvedValue({ id: templateId });
    mocks.prefill.mockResolvedValue({ title: "Action réutilisable", routeCalibrationContext: null });
  });
  afterEach(() => vi.resetAllMocks());

  it("requires authentication for collection reads and applies private caching", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401 });
    const { GET } = await import("./route");
    const response = await GET(request("GET", "/api/organizations/x/action-templates"), collectionContext);
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("lists with the authenticated actor and forwards organization denial as 403", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("GET", "/api/organizations/x/action-templates"), collectionContext);
    expect(response.status).toBe(200);
    expect(mocks.list).toHaveBeenCalledWith("clerk-a", organizationId);
    mocks.list.mockRejectedValue(new mocks.TemplateError(403));
    const denied = await GET(request("GET", "/api/organizations/x/action-templates"), collectionContext);
    expect(denied.status).toBe(403);
    expect(await denied.text()).not.toContain(organizationId);
  });

  it("strictly creates a blank or source-derived template", async () => {
    const { POST } = await import("./route");
    const invalid = await POST(request("POST", "/api/organizations/x/action-templates", { source: "blank", name: "T", role: "owner" }), collectionContext);
    expect(invalid.status).toBe(400);
    expect(mocks.blank).not.toHaveBeenCalled();
    const blank = await POST(request("POST", "/api/organizations/x/action-templates", { source: "blank", name: "  Modèle  ", configuration: { title: "Nettoyage" } }), collectionContext);
    expect(blank.status).toBe(201);
    expect(mocks.blank).toHaveBeenCalledWith("clerk-a", organizationId, "Modèle", { title: "Nettoyage" });
    const source = await POST(request("POST", "/api/organizations/x/action-templates", { source: "action", name: "Source", actionId: templateId }), collectionContext);
    expect(source.status).toBe(201);
    expect(mocks.fromAction).toHaveBeenCalledWith("clerk-a", organizationId, "Source", templateId);
  });

  it("updates only strict patches and archives without a hard-delete endpoint", async () => {
    const { PATCH, DELETE } = await import("./[templateId]/route");
    const invalid = await PATCH(request("PATCH", "/api/organizations/x/action-templates/x", { organizationId, name: "Nom" }), itemContext);
    expect(invalid.status).toBe(400);
    const updated = await PATCH(request("PATCH", "/api/organizations/x/action-templates/x", { name: " Nom " }), itemContext);
    expect(updated.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith("clerk-a", organizationId, templateId, { name: "Nom" });
    const archived = await DELETE(request("DELETE", "/api/organizations/x/action-templates/x"), itemContext);
    expect(archived.status).toBe(200);
    expect(mocks.archive).toHaveBeenCalledWith("clerk-a", organizationId, templateId);
  });

  it("duplicates and returns a sanitized independent prefill, denying out-of-scope callers", async () => {
    const duplicateRoute = await import("./[templateId]/duplicate/route");
    const prefillRoute = await import("./[templateId]/prefill/route");
    const invalid = await duplicateRoute.POST(request("POST", "/api/organizations/x/action-templates/x/duplicate", { name: "Copie", organizationId }), itemContext);
    expect(invalid.status).toBe(400);
    const duplicate = await duplicateRoute.POST(request("POST", "/api/organizations/x/action-templates/x/duplicate", { name: "Copie" }), itemContext);
    expect(duplicate.status).toBe(201);
    expect(mocks.duplicate).toHaveBeenCalledWith("clerk-a", organizationId, templateId, "Copie");
    const prefill = await prefillRoute.GET(request("GET", "/api/organizations/x/action-templates/x/prefill"), itemContext);
    expect(prefill.status).toBe(200);
    expect(await prefill.json()).toEqual({ prefill: { title: "Action réutilisable", routeCalibrationContext: null } });
    mocks.prefill.mockRejectedValue(new mocks.TemplateError(403));
    const denied = await prefillRoute.GET(request("GET", "/api/organizations/x/action-templates/x/prefill"), itemContext);
    expect(denied.status).toBe(403);
    expect(denied.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
