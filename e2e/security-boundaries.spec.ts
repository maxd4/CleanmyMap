import { expect, test, type APIResponse } from "@playwright/test";

// These probes must prove an authentication refusal, not merely a non-200.
// Invalid mutation payloads prevent side effects even if a guard regresses.
async function expectAnonymousRefusal(response: APIResponse, canonicalEnvelope = true) {
  expect(response.status()).toBe(401);
  expect(response.headers()["content-type"]).toMatch(/application\/json/i);
  const body: unknown = await response.json();
  expect(body).toMatchObject(canonicalEnvelope
    ? { kind: "permission", code: "unauthorized", error: expect.any(String) }
    : { error: expect.any(String) });
}

test.describe("security boundaries without development auth bypass", () => {
  test("admin API is not anonymously successful", async ({ request }) => {
    await expectAnonymousRefusal(await request.get("/api/admin/codex-usage", { maxRedirects: 0 }));
  });

  test("admin mutation refuses anonymous access before payload validation", async ({ request }) => {
    await expectAnonymousRefusal(await request.post("/api/admin/codex-usage", {
      maxRedirects: 0,
      data: { sessionCount: -1 },
    }));
  });

  test("email test API is not anonymously successful", async ({ request }) => {
    await expectAnonymousRefusal(await request.post("/api/email/test", {
      maxRedirects: 0,
      data: { to: "invalid-email-address" },
    }));
  });

  test("legacy send API does not accept an arbitrary test token anonymously", async ({ request }) => {
    await expectAnonymousRefusal(await request.post("/api/send", {
      maxRedirects: 0,
      headers: { "x-resend-test-token": "not-the-configured-token" },
      data: { to: "invalid-email-address" },
    }));
  });

  test("shared web and native mission creation refuses anonymous access", async ({ request }) => {
    await expectAnonymousRefusal(await request.post("/api/missions", {
      maxRedirects: 0,
      data: { actionId: "invalid", label: "" },
    }), false);
  });
});
