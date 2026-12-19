import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock("@/lib/rate-limit/server", () => ({ withServerRateLimit: (_request: Request, _options: unknown, handler: () => Promise<Response>) => handler() }));
vi.mock("@/lib/actions/participation/collection-directory.server", () => ({ resolveCollectionDirectoryIdentities: mocks.resolve }));
import { GET } from "./route";

describe("collection identity endpoint", () => {
  it("validates and deduplicates requested IDs", async () => {
    mocks.resolve.mockResolvedValueOnce({ org: "directory" });
    const response = await GET(new Request("https://example.test/?organizerId=org&organizerId=org"));
    expect(await response.json()).toEqual({ identities: { org: "directory" } });
    expect(mocks.resolve).toHaveBeenCalledWith(["org"]);
    expect((await GET(new Request("https://example.test/?organizerId="))).status).toBe(400);
  });
  it("reports directory failure without exposing details", async () => {
    mocks.resolve.mockRejectedValueOnce(new Error("private"));
    const response = await GET(new Request("https://example.test/?organizerId=org"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "directory_unavailable" });
  });
});
