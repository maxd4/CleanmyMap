import { describe, expect, it } from "vitest";
import { POST } from "./route";

describe("legacy mobile account-deletion endpoint", () => {
  it("rejects one-step submissions and directs clients to the shared confirmation flow", async () => {
    const response = await POST();
    expect(response.status).toBe(410);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ confirmationRequired: true });
  });
});
