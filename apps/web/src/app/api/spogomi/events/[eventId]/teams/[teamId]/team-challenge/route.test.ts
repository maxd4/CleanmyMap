import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), authorize: vi.fn(), assertAccess: vi.fn(), submit: vi.fn(), decide: vi.fn(), validate: vi.fn(), verifyMedia: vi.fn(), upload: vi.fn(),
}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/route-auth", () => ({ loadAuthorizedSpogomiEvent: mocks.authorize }));
vi.mock("@/lib/spogomi/team-validation-service", () => ({ assertSpogomiTeamChallengeSubmissionAccess: mocks.assertAccess, submitSpogomiTeamChallenge: mocks.submit, decideSpogomiTeamChallenge: mocks.decide, SpogomiTeamValidationError: class extends Error {} }));
vi.mock("@/lib/actions/media/media-upload-validation", () => ({ validateMediaUploadInput: mocks.validate }));
vi.mock("@/lib/actions/media/media-storage-verification", () => ({ verifyMediaStorageObject: mocks.verifyMedia }));
import { GET, PATCH, POST } from "./route";

const eventId = "11111111-1111-4111-8111-111111111111";
const teamId = "22222222-2222-4222-8222-222222222222";
const divisionId = "33333333-3333-4333-8333-333333333333";
const submissionId = "44444444-4444-4444-8444-444444444444";
const params = { params: Promise.resolve({ eventId, teamId }) };
function makeClient(overrides: Record<string, { data: unknown; error: unknown }> = {}) {
  const queries: Record<string, Record<string, unknown>> = {};
  for (const table of ["spogomi_participants", "spogomi_team_challenge_submissions", "spogomi_team_application_decisions", "spogomi_team_challenge_decisions"]) {
    const result = overrides[table] ?? { data: null, error: null };
    const query: Record<string, unknown> = {};
    for (const method of ["select", "eq", "limit", "not", "order"]) query[method] = vi.fn(() => query);
    query.maybeSingle = vi.fn(async () => result);
    query.then = (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
    queries[table] = query;
  }
  const upload = vi.fn(async () => ({ data: { path: "proof" }, error: null }));
  const remove = vi.fn(async () => ({ data: [], error: null }));
  const createSignedUrl = vi.fn<() => Promise<{ data: { signedUrl: string } | null; error: Error | null }>>(async () => ({ data: { signedUrl: "https://private.example/proof" }, error: null }));
  const storageFrom = vi.fn(() => ({ upload, remove, createSignedUrl }));
  const client = { from: vi.fn((table: string) => queries[table] ?? Object.values(queries)[0]), storage: { from: storageFrom } };
  return { client, queries, upload, remove, createSignedUrl, storageFrom };
}
function details(photo?: File, comment = "Défi validé") {
  const body = new FormData();
  body.set("divisionId", divisionId);
  body.set("comment", comment);
  if (photo) body.set("photo", photo);
  return body;
}

beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" }); mocks.rate.mockResolvedValue(null); mocks.authorize.mockResolvedValue({ supabase: null, authorized: { ok: true } }); mocks.assertAccess.mockResolvedValue(undefined); mocks.validate.mockImplementation(() => undefined); mocks.verifyMedia.mockResolvedValue("valid"); mocks.submit.mockResolvedValue({ id: submissionId, status: "pending" }); mocks.decide.mockResolvedValue({ id: "decision-1", decision: "approved" }); });

describe("team challenge route confidentiality", () => {
  it("rejects unauthenticated challenge submission before reading or storing a photo", async () => {
    const response = await POST(new Request("https://example.test", { method: "POST" }), { params: Promise.resolve({ eventId: "event", teamId: "team" }) });
    expect(response.status).toBe(401);
    expect(mocks.supabase).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("returns the already approved collective challenge without requiring or uploading another photo", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "member-1" });
    mocks.rate.mockResolvedValue(null);
    const makeQuery = (result: unknown) => {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "limit", "not", "order"]) query[method] = vi.fn(() => query);
      query.maybeSingle = vi.fn(async () => result);
      return query;
    };
    const supabase = { from: vi.fn((table: string) => table === "spogomi_participants" ? makeQuery({ data: { id: "place-1" }, error: null }) : makeQuery({ data: { id: "submission-1", submission_revision: 1, source_application_id: "application-1" }, error: null })), storage: { from: vi.fn() } };
    mocks.supabase.mockReturnValue(supabase);
    const form = new FormData();
    form.set("divisionId", "11111111-1111-4111-8111-111111111111");
    const response = await POST(new Request("https://example.test", { method: "POST", body: form }), { params: Promise.resolve({ eventId: "22222222-2222-4222-8222-222222222222", teamId: "33333333-3333-4333-8333-333333333333" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ submission: { submissionId: "submission-1", status: "approved", reusedCollectiveApplication: true } });
    expect(supabase.storage.from).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated challenge decisions before organizer access or persistence", async () => {
    const response = await PATCH(new Request("https://example.test", { method: "PATCH", body: "{}" }), { params: Promise.resolve({ eventId: "event", teamId: "team" }) });
    expect(response.status).toBe(401);
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(mocks.decide).not.toHaveBeenCalled();
  });
  it("does not expose private photo URLs without authenticated organizer access", async () => {
    const response = await GET(new Request("https://example.test?divisionId=division"), { params: Promise.resolve({ eventId: "event", teamId: "team" }) });
    expect(response.status).toBe(401);
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("rejects malformed, oversized, incomplete, and undecodable submissions without upload", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "member-1" });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect((await POST(new Request("https://example.test", { method: "POST" }), params)).status).toBe(429);
    mocks.rate.mockResolvedValue(null);
    expect((await POST(new Request("https://example.test", { method: "POST", headers: { "content-length": "9000000" }, body: details() }), params)).status).toBe(413);
    expect((await POST(new Request("https://example.test", { method: "POST", body: details() }), { params: Promise.resolve({ eventId: "bad", teamId }) })).status).toBe(422);
    const client = makeClient({ spogomi_participants: { data: { id: "member" }, error: null } });
    mocks.supabase.mockReturnValue(client.client);
    expect((await POST(new Request("https://example.test", { method: "POST", body: details() }), params)).status).toBe(422);
    const invalid = new File(["not image"], "proof.txt", { type: "text/plain" });
    expect((await POST(new Request("https://example.test", { method: "POST", body: details(invalid) }), params)).status).toBe(422);
    expect(client.upload).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("stores and verifies a decoded photo before submitting exact challenge details", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "member-1" });
    const client = makeClient({ spogomi_participants: { data: { id: "membership" }, error: null } });
    mocks.supabase.mockReturnValue(client.client);
    const bytes = await sharp({ create: { width: 3, height: 3, channels: 3, background: "red" } }).jpeg().toBuffer();
    const photo = new File([bytes], "proof.jpg", { type: "image/jpeg" });
    const response = await POST(new Request("https://example.test", { method: "POST", body: details(photo) }), params);
    expect(response.status).toBe(201);
    expect(client.storageFrom).toHaveBeenCalledWith("spogomi-team-challenge-proofs");
    expect(mocks.assertAccess).toHaveBeenCalledWith(expect.objectContaining({ eventId, teamId, divisionId, actorClerkId: "member-1" }));
    expect(mocks.verifyMedia).toHaveBeenCalledWith(client.client, expect.objectContaining({ bucket: "spogomi-team-challenge-proofs", mimeType: "image/jpeg", sizeBytes: photo.size }));
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ eventId, divisionId, teamId, actorClerkId: "member-1", comment: "Défi validé", challengeVersion: "spogomi-team-challenge-v1" }));
  });

  it("cleans up a rejected upload and hides provider details", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "member-1" });
    const client = makeClient({ spogomi_participants: { data: { id: "membership" }, error: null } });
    mocks.supabase.mockReturnValue(client.client);
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).jpeg().toBuffer();
    const photo = new File([bytes], "proof.jpg", { type: "image/jpeg" });
    mocks.verifyMedia.mockResolvedValue("missing");
    const response = await POST(new Request("https://example.test", { method: "POST", body: details(photo) }), params);
    expect(response.status).toBe(500);
    expect(client.remove).toHaveBeenCalledOnce();
    mocks.verifyMedia.mockResolvedValue("valid");
    mocks.submit.mockRejectedValue(new Error("private provider detail"));
    const failed = await POST(new Request("https://example.test", { method: "POST", body: details(photo) }), params);
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private provider detail");
    expect(client.remove).toHaveBeenCalledTimes(2);
    mocks.verifyMedia.mockResolvedValue("missing");
    client.remove.mockRejectedValueOnce(new Error("cleanup provider detail"));
    const cleanupFailed = await POST(new Request("https://example.test", { method: "POST", body: details(photo) }), params);
    expect(cleanupFailed.status).toBe(500);
    expect(client.remove).toHaveBeenCalledTimes(3);
  });

  it("returns empty submissions, private-photo absence, and signed challenge decisions", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "organizer" });
    mocks.authorize.mockResolvedValue({ supabase: null, authorized: { ok: true } });
    const empty = makeClient();
    mocks.authorize.mockResolvedValue({ supabase: empty.client, authorized: { ok: true } });
    expect(await (await GET(new Request(`https://example.test?divisionId=${divisionId}`), params)).json()).toEqual({ submission: null });
    const proof = { id: submissionId, division_id: divisionId, challenge_version: "v1", submission_revision: 2, duration_minutes: 60, photo_storage_path: "proof.jpg", photo_bucket_id: null, source_application_id: null, source_application_decision_id: null, comment: "Défi", submitted_at: "2027-01-01" };
    const missingPhoto = makeClient({ spogomi_team_challenge_submissions: { data: proof, error: null } });
    missingPhoto.createSignedUrl.mockResolvedValue({ data: null, error: new Error("private storage") });
    mocks.authorize.mockResolvedValue({ supabase: missingPhoto.client, authorized: { ok: true } });
    expect((await GET(new Request(`https://example.test?divisionId=${divisionId}`), params)).status).toBe(404);
    const decisions = makeClient({ spogomi_team_challenge_submissions: { data: { ...proof, source_application_id: "application-1", source_application_decision_id: "application-decision-1" }, error: null }, spogomi_team_application_decisions: { data: [{ id: "decision-1", decision_revision: 1, team_challenge_decision: "approved", team_challenge_reason: "OK", actor_clerk_id: "organizer", decided_at: "2027-01-01" }], error: null } });
    mocks.authorize.mockResolvedValue({ supabase: decisions.client, authorized: { ok: true } });
    const response = await GET(new Request(`https://example.test?divisionId=${divisionId}`), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ submission: { photoUrl: "https://private.example/proof", reusedCollectiveApplication: true, decisions: [{ decision: "approved", reason: "OK" }] } });
    const localDecisions = makeClient({ spogomi_team_challenge_submissions: { data: proof, error: null }, spogomi_team_challenge_decisions: { data: [{ id: "local-decision", submission_id: submissionId, decision_revision: 1, decision: "rejected", reason: "Photo floue", actor_clerk_id: "organizer", decided_at: "2027-01-02" }], error: null } });
    mocks.authorize.mockResolvedValue({ supabase: localDecisions.client, authorized: { ok: true } });
    const local = await GET(new Request(`https://example.test?divisionId=${divisionId}`), params);
    expect(await local.json()).toMatchObject({ submission: { reusedCollectiveApplication: false, decisions: [{ decision: "rejected", reason: "Photo floue" }] } });
  });

  it("validates decisions, authorizes organizers, and maps stale decisions", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "organizer" });
    const invalid = await PATCH(new Request("https://example.test", { method: "PATCH", body: "{" }), params);
    expect(invalid.status).toBe(422);
    const body = { divisionId, submissionId, decision: "approved", reason: "Conforme", expectedDecisionRevision: 3 };
    mocks.authorize.mockResolvedValue({ supabase: null, authorized: { response: new Response("forbidden", { status: 403 }) } });
    expect((await PATCH(new Request("https://example.test", { method: "PATCH", body: JSON.stringify(body) }), params)).status).toBe(403);
    mocks.authorize.mockResolvedValue({ supabase: "db", authorized: { ok: true } });
    expect((await PATCH(new Request("https://example.test", { method: "PATCH", body: JSON.stringify(body) }), params)).status).toBe(200);
    expect(mocks.decide).toHaveBeenCalledWith(expect.objectContaining({ eventId, teamId, divisionId, submissionId, actorClerkId: "organizer", decision: "approved", reason: "Conforme", expectedDecisionRevision: 3 }));
    mocks.decide.mockRejectedValueOnce(new Error("private decision provider"));
    const failed = await PATCH(new Request("https://example.test", { method: "PATCH", body: JSON.stringify(body) }), params);
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private decision provider");
  });
});
