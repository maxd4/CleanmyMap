import { afterEach, describe, expect, it, vi } from "vitest";
import { AttendanceRegistryHttpError, fetchAttendanceRegistry, mutateAttendanceRegistry } from "./attendance-registry-http";

describe("attendance registry HTTP boundary", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads the encoded action path without caching and sends mutations as JSON", async () => {
    const snapshot = { actionId: "action/one", entries: [], teams: [], canMarkPresent: true };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockResolvedValueOnce(Response.json({ teamMutation: { revision: 3 } }));
    vi.stubGlobal("fetch", fetch);
    await expect(fetchAttendanceRegistry("action/one")).resolves.toEqual(snapshot);
    const mutation = { requestId: "request-1", operation: "team_create" as const, teamName: "North" };
    await expect(mutateAttendanceRegistry("action/one", mutation)).resolves.toEqual({ teamMutation: { revision: 3 } });
    expect(fetch).toHaveBeenNthCalledWith(1, "/api/actions/action%2Fone/attendance-registry", { cache: "no-store" });
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/actions/action%2Fone/attendance-registry", {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mutation),
    });
  });

  it("preserves server errors and rejects incomplete or non-JSON responses", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "Revision changed" }, { status: 409 }))
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response("invalid JSON", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await expect(mutateAttendanceRegistry("a", { requestId: "r", operation: "mark" }))
      .rejects.toMatchObject({ name: "AttendanceRegistryHttpError", message: "Revision changed", status: 409 });
    await expect(fetchAttendanceRegistry("a")).rejects.toMatchObject({ status: 503, message: "Le registre de présence n’a pas pu être mis à jour." });
    await expect(fetchAttendanceRegistry("a")).rejects.toEqual(new AttendanceRegistryHttpError("La réponse du registre est incomplète.", 500));
  });

  it("propagates transport failures without converting them into successful snapshots", async () => {
    const failure = new TypeError("network unavailable");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure));
    await expect(fetchAttendanceRegistry("a")).rejects.toBe(failure);
  });
});
