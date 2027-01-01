import { afterEach, describe, expect, it, vi } from "vitest";
import { postAdminModeration } from "./moderation-client";

describe("moderation client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns parsed moderation payload on success", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          entityType: "action",
          id: "a1",
          sourceTable: "actions",
          copiedToLocalValidatedStore: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await postAdminModeration({
      entityType: "action",
      id: "a1",
      status: "approved",
      confirmPhrase: "CONFIRMER MODERATION",
    });
    expect(result.status).toBe("ok");
    expect(result.sourceTable).toBe("actions");
    expect(result.copiedToLocalValidatedStore).toBe(true);
  });

  it("maps 403 into permission_denied error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Admin access required" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      postAdminModeration({
        entityType: "action",
        id: "a1",
        status: "approved",
        confirmPhrase: "CONFIRMER MODERATION",
      }),
    ).rejects.toMatchObject({
      name: "ModerationClientError",
      code: "permission_denied",
    });
  });

  it("maps network failure into network_error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("socket"));

    await expect(
      postAdminModeration({
        entityType: "clean_place",
        id: "c1",
        status: "validated",
        confirmPhrase: "CONFIRMER MODERATION",
      }),
    ).rejects.toMatchObject({
      name: "ModerationClientError",
      code: "network_error",
    });
  });

  it("maps 409 into invalid_payload", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          message: "Explicit confirmation phrase required",
          hint: "Retry with phrase",
          operationId: "op-123",
        }),
        {
          status: 409,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await expect(
      postAdminModeration({
        entityType: "action",
        id: "a1",
        status: "approved",
        confirmPhrase: "WRONG",
      }),
    ).rejects.toMatchObject({
      name: "ModerationClientError",
      code: "invalid_payload",
      hint: "Retry with phrase",
      operationId: "op-123",
    });
  });

  it("preserves an optimistic concurrency conflict as state_conflict", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ code: "state_conflict", message: "Action changed" }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(postAdminModeration({
      entityType: "action",
      id: "a1",
      status: "approved",
      confirmPhrase: "CONFIRMER MODERATION",
      expectedUpdatedAt: "2027-01-05T12:00:00.000Z",
      reason: "Correction test",
      edits: { wasteKg: 4 },
    })).rejects.toMatchObject({ code: "state_conflict", status: 409 });
  });
});
