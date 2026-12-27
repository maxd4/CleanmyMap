import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), config: vi.fn(), submit: vi.fn(), withdraw: vi.fn(), verifyMedia: vi.fn(),
  SelectionError: class extends Error { constructor(message: string, readonly kind: "forbidden" | "conflict" | "unavailable" | "validation") { super(message); } },
}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/actions/media/media-storage-verification", () => ({ verifyMediaStorageObject: mocks.verifyMedia }));
vi.mock("@/lib/spogomi/team-selection-service", () => ({ SpogomiTeamSelectionError: mocks.SelectionError, loadSpogomiTeamSelectionConfig: mocks.config, submitSpogomiTeamApplication: mocks.submit, withdrawSpogomiTeamApplication: mocks.withdraw }));
import { DELETE, GET, POST } from "./route";

const eventId = "11111111-1111-4111-8111-111111111111";
const divisionId = "22222222-2222-4222-8222-222222222222";
const memberIds = ["33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555"];
const params = (id = eventId) => ({ params: Promise.resolve({ eventId: id }) });
function makeSupabase(listResult: { data: unknown; error: unknown } = { data: [], error: null }) {
  const query: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order"]) query[method] = vi.fn(() => query);
  query.then = (resolve: (value: typeof listResult) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(listResult).then(resolve, reject);
  const upload = vi.fn(async () => ({ data: { path: "stored" }, error: null }));
  const remove = vi.fn(async () => ({ data: [], error: null }));
  const storageFrom = vi.fn(() => ({ upload, remove }));
  return { client: { from: vi.fn(() => query), storage: { from: storageFrom } }, query, upload, remove, storageFrom };
}
function formData(photo?: File, overrides: Record<string, string> = {}) {
  const form = new FormData();
  form.set("divisionId", divisionId);
  form.set("teamName", "Équipe synthétique");
  form.set("challengeComment", "Défi de démonstration");
  form.set("membersConsent", "yes");
  form.set("members", JSON.stringify(memberIds.map((memberId, index) => ({ memberId, name: `Membre ${index + 1}` }))));
  form.set("answers", JSON.stringify({ q1: "oui" }));
  if (photo) form.set("photo", photo);
  for (const [key, value] of Object.entries(overrides)) form.set(key, value);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ ok: true, userId: "referrer-1" });
  mocks.rate.mockResolvedValue(null);
  mocks.config.mockResolvedValue({ enabled: true, questions: [] });
  mocks.verifyMedia.mockResolvedValue("valid");
  mocks.submit.mockResolvedValue({ id: "application-1", status: "pending" });
  mocks.withdraw.mockResolvedValue({ withdrawn: true });
});
describe("team application applicant route confidentiality", () => {
  it("rejects all applicant data mutations and reads before storage or database access", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect((await GET(new Request("https://example.test"), params())).status).toBe(401);
    expect((await POST(new Request("https://example.test", { method: "POST" }), params())).status).toBe(401);
    expect((await DELETE(new Request("https://example.test", { method: "DELETE" }), params())).status).toBe(401);
    expect(mocks.supabase).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });

  it("lists only the authenticated applicant's applications and hides provider details", async () => {
    const database = makeSupabase({ data: [{ id: "application-1", team_name: "Équipe privée", status: "pending" }], error: null });
    mocks.supabase.mockReturnValue(database.client);
    const response = await GET(new Request("https://example.test"), params());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ applications: [{ id: "application-1", team_name: "Équipe privée", status: "pending" }] });
    expect(database.query.eq).toHaveBeenNthCalledWith(1, "event_id", eventId);
    expect(database.query.eq).toHaveBeenNthCalledWith(2, "referrer_clerk_id", "referrer-1");
    const failedDb = makeSupabase({ data: null, error: new Error("private provider detail") });
    mocks.supabase.mockReturnValue(failedDb.client);
    const failed = await GET(new Request("https://example.test"), params());
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private provider detail");
  });

  it("blocks oversized, malformed, incomplete, closed, and invalid-photo submissions before upload", async () => {
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect((await POST(new Request("https://example.test", { method: "POST" }), params())).status).toBe(429);
    mocks.rate.mockResolvedValue(null);
    const oversized = new Request("https://example.test", { method: "POST", headers: { "content-length": "9000000" }, body: formData() });
    expect((await POST(oversized, params())).status).toBe(422);
    expect((await POST(new Request("https://example.test", { method: "POST", body: formData() }), params("bad"))).status).toBe(422);
    const malformed = new FormData();
    malformed.set("members", "{");
    expect((await POST(new Request("https://example.test", { method: "POST", body: malformed }), params())).status).toBe(422);
    expect((await POST(new Request("https://example.test", { method: "POST", body: formData(undefined, { membersConsent: "no" }) }), params())).status).toBe(422);
    const badPhoto = new File(["not an image"], "proof.txt", { type: "text/plain" });
    expect((await POST(new Request("https://example.test", { method: "POST", body: formData(badPhoto) }), params())).status).toBe(422);
    mocks.config.mockResolvedValue({ enabled: false });
    const disabled = new Request("https://example.test", { method: "POST", body: formData(badPhoto) });
    expect((await POST(disabled, params())).status).toBe(403);
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.verifyMedia).not.toHaveBeenCalled();
  });

  it("validates a real image, verifies storage, and submits the three-member application", async () => {
    const imageBytes = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 12, g: 34, b: 56, alpha: 1 } } }).jpeg().toBuffer();
    const photo = new File([imageBytes], "challenge.jpg", { type: "image/jpeg" });
    const database = makeSupabase();
    mocks.supabase.mockReturnValue(database.client);
    const response = await POST(new Request("https://example.test", { method: "POST", body: formData(photo) }), params());
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ application: { id: "application-1", status: "pending" } });
    expect(database.storageFrom).toHaveBeenCalledWith("spogomi-team-applications");
    expect(database.upload).toHaveBeenCalledOnce();
    expect(mocks.verifyMedia).toHaveBeenCalledWith(database.client, expect.objectContaining({ bucket: "spogomi-team-applications", mimeType: "image/jpeg", sizeBytes: photo.size }));
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ supabase: database.client, eventId, divisionId, actorClerkId: "referrer-1", membersConsent: true, challengeComment: "Défi de démonstration" }));
  });

  it("removes an uploaded photo when verification or application submission fails", async () => {
    const imageBytes = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 12, g: 34, b: 56, alpha: 1 } } }).jpeg().toBuffer();
    const photo = new File([imageBytes], "challenge.jpg", { type: "image/jpeg" });
    const database = makeSupabase();
    mocks.supabase.mockReturnValue(database.client);
    mocks.verifyMedia.mockResolvedValue("invalid");
    const response = await POST(new Request("https://example.test", { method: "POST", body: formData(photo) }), params());
    expect(response.status).toBe(500);
    expect(database.remove).toHaveBeenCalledOnce();
    expect(mocks.submit).not.toHaveBeenCalled();
    mocks.verifyMedia.mockResolvedValue("valid");
    mocks.submit.mockRejectedValue(new Error("private submit detail"));
    const failed = await POST(new Request("https://example.test", { method: "POST", body: formData(photo) }), params());
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private submit detail");
    expect(database.remove).toHaveBeenCalledTimes(2);
  });

  it("validates withdrawals and maps team-selection errors without leaking provider details", async () => {
    expect((await DELETE(new Request("https://example.test", { method: "DELETE", headers: { "content-type": "application/json" }, body: "{" }), params())).status).toBe(500);
    expect((await DELETE(new Request("https://example.test", { method: "DELETE", body: JSON.stringify({ applicationId: "bad" }) }), params())).status).toBe(422);
    const database = makeSupabase();
    mocks.supabase.mockReturnValue(database.client);
    const applicationId = "22222222-2222-4222-8222-222222222222";
    expect((await DELETE(new Request("https://example.test", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationId }) }), params())).status).toBe(200);
    expect(mocks.withdraw).toHaveBeenCalledWith({ supabase: database.client, eventId, applicationId, actorClerkId: "referrer-1" });
    mocks.withdraw.mockRejectedValue(new mocks.SelectionError("application is closed", "conflict"));
    const conflict = await DELETE(new Request("https://example.test", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationId }) }), params());
    expect(conflict.status).toBe(409);
    mocks.withdraw.mockRejectedValue(new Error("private provider detail"));
    const failed = await DELETE(new Request("https://example.test", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationId }) }), params());
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private provider detail");
  });
});
