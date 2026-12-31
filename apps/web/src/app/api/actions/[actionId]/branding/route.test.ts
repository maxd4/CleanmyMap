import { describe, expect, it, vi } from "vitest";
const project = vi.hoisted(() => vi.fn());
vi.mock("@/lib/partners/organization-branding", () => ({ projectVerifiedActionBranding: project }));
import { GET, runtime } from "./route";

describe("verified action branding route", () => {
  it("rejects invalid action ids and declares the Node runtime", async () => {
    const response = await GET(new Request("https://example.test/api/actions/not-an-id/branding"), { params: Promise.resolve({ actionId: "not-an-id" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ organizations: [] });
    expect(project).not.toHaveBeenCalled();
    expect(runtime).toBe("nodejs");
  });
});
