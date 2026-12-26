import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadConfirmedReportRegistrationActionIds } from "./report-action-registration";

function registrationClient(page: { data: Array<{ action_id: string }>; error: null | { message: string } }) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order"]) chain[method] = (...args: unknown[]) => { calls.push({ method, args }); return chain; };
  chain.range = (...args: unknown[]) => { calls.push({ method: "range", args }); return Promise.resolve(page); };
  const from = vi.fn(() => chain);
  return { client: { from } as unknown as SupabaseClient, calls, from };
}

describe("confirmed report registrations", () => {
  it("uses action_registrations and only confirmed registrations for the authenticated user", async () => {
    const { client, calls, from } = registrationClient({ data: [{ action_id: "registered" }], error: null });
    await expect(loadConfirmedReportRegistrationActionIds(client, { userId: "user-1", eligibleActionIds: ["registered", "eligible"] })).resolves.toEqual(new Set(["registered"]));
    expect(from).toHaveBeenCalledWith("action_registrations");
    expect(calls).toContainEqual({ method: "eq", args: ["user_id", "user-1"] });
    expect(calls).toContainEqual({ method: "eq", args: ["registration_status", "confirmed"] });
    expect(calls).toContainEqual({ method: "in", args: ["action_id", ["registered", "eligible"]] });
  });

  it("fails closed when the registration source is unavailable", async () => {
    const { client } = registrationClient({ data: [], error: { message: "unavailable" } });
    await expect(loadConfirmedReportRegistrationActionIds(client, { userId: "user-1", eligibleActionIds: ["eligible"] })).rejects.toThrow("Confirmed report registrations are unavailable.");
  });
});
