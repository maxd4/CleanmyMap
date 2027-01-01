import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, eligibility, getSettings, saveSettings } = vi.hoisted(() => ({
  auth: vi.fn(), eligibility: vi.fn(), getSettings: vi.fn(), saveSettings: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: auth }));
vi.mock("@/lib/minor-consent-server", () => ({ getUserOptionalConsentEligibility: eligibility }));
vi.mock("@/lib/profile-publication", () => ({ getProfilePublicationSettings: getSettings, saveProfilePublicationSettings: saveSettings }));

import { GET, PATCH } from "./route";

const settings = { pageEnabled: false, bio: null, shareGamification: false, shareActivity: false, shareAffiliations: false, shareTerritory: false };
const allowed = { status: "verified", ageBand: "15_or_over", parentalConsentVerified: false };

describe("public page settings API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.mockResolvedValue({ ok: true, userId: "user-a" });
    eligibility.mockResolvedValue(allowed);
    getSettings.mockResolvedValue(settings);
    saveSettings.mockResolvedValue(settings);
  });

  it("returns only the authenticated owner's settings without shared caching", async () => {
    const response = await GET();
    expect(getSettings).toHaveBeenCalledWith("user-a");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("keeps consecutive account reads scoped to the current session owner", async () => {
    auth.mockResolvedValueOnce({ ok: true, userId: "user-a" }).mockResolvedValueOnce({ ok: true, userId: "user-b" });
    await GET();
    await GET();
    expect(getSettings).toHaveBeenNthCalledWith(1, "user-a");
    expect(getSettings).toHaveBeenNthCalledWith(2, "user-b");
  });

  it("rejects activation when age eligibility is unavailable and does not write", async () => {
    eligibility.mockResolvedValue({ status: "unavailable", ageBand: "unknown", parentalConsentVerified: false });
    const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ ...settings, pageEnabled: true }) }));
    expect(response.status).toBe(403);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("allows activation for a minor only when the canonical parental verification flag is true", async () => {
    eligibility.mockResolvedValue({ status: "verified", ageBand: "under_15", parentalConsentVerified: true });
    const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ ...settings, pageEnabled: true }) }));
    expect(response.status).toBe(200);
    expect(saveSettings).toHaveBeenCalledOnce();
  });

  it("writes the supplied choices against the session owner", async () => {
    const next = { ...settings, pageEnabled: true, bio: "<script>ordinary text</script>", shareActivity: true };
    const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(next) }));
    expect(response.status).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith("user-a", next);
  });

  it("rejects an anonymous request", async () => {
    auth.mockResolvedValue({ ok: false });
    expect((await GET()).status).toBe(401);
  });
});
