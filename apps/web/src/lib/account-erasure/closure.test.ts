import { describe, expect, it, vi } from "vitest";
import "server-only";
import {
  createAccountErasureClosure,
  REQUIRED_ACCOUNT_ERASURE_HANDLERS,
  type AccountErasureClosureRepository,
  type AccountErasureIdentityFinalizer,
} from "./closure";
import type { AccountErasureDomainHandler, AccountErasureState } from "./server";

vi.mock("server-only", () => ({}));

function makeFixture(params: { state?: AccountErasureState; incomplete?: string; fail?: string } = {}) {
  const calls: string[] = [];
  let state = params.state ?? "processing";
  const repository: AccountErasureClosureRepository = {
    resolveRequest: vi.fn(async () => ({ owner: "synthetic-owner", state })),
    transition: vi.fn(async (_id: string, expected: AccountErasureState, next: AccountErasureState) => {
      if (state !== expected) throw new Error("synthetic state conflict");
      state = next;
      calls.push("state:" + next);
    }),
  };
  const handlers: AccountErasureDomainHandler[] = REQUIRED_ACCOUNT_ERASURE_HANDLERS.map((id) => ({
    id,
    dryRun: vi.fn(async () => ({ handlerId: id, classification: "DELETE" as const, eligibleRecords: 0, retainedRecords: 0, warnings: [] })),
    execute: vi.fn(async () => {
      calls.push("handler:" + id);
      if (params.fail === id) throw new Error("synthetic handler failure");
    }),
    verify: vi.fn(async () => ({ complete: params.incomplete !== id, warnings: params.incomplete === id ? ["synthetic incomplete handler"] : [] })),
  }));
  const finalizer: AccountErasureIdentityFinalizer = {
    revokeSessions: vi.fn(async () => { calls.push("sessions:revoke"); }),
    verifySessionsRevoked: vi.fn(async () => { calls.push("sessions:verify"); return true; }),
    deleteProfile: vi.fn(async () => { calls.push("profile:delete"); }),
    verifyProfileAbsent: vi.fn(async () => { calls.push("profile:verify"); return true; }),
    deleteClerkUser: vi.fn(async () => { calls.push("clerk:delete"); }),
    verifyClerkUserAbsent: vi.fn(async () => { calls.push("clerk:verify"); return true; }),
  };
  return { calls, repository, handlers, finalizer, state: () => state };
}

describe("account erasure closure engine", () => {
  it("aggregates handler dry-runs and reports missing required handlers", async () => {
    const fixture = makeFixture();
    const closure = createAccountErasureClosure({
      handlers: fixture.handlers.filter((handler) => handler.id !== "restoration-suppression"),
    });
    const result = await closure.dryRun("synthetic-request");
    expect(result.ready).toBe(false);
    expect(result.handlerResults).toHaveLength(REQUIRED_ACCOUNT_ERASURE_HANDLERS.length - 1);
    expect(result.warnings.join(" ")).toContain("restoration-suppression");
  });

  it("keeps production execution locked before reading the request", async () => {
    const fixture = makeFixture();
    const closure = createAccountErasureClosure({ ...fixture, handlers: fixture.handlers });
    await expect(closure.execute("synthetic-request", "synthetic-key")).rejects.toThrow(/disabled/i);
    expect(fixture.repository.resolveRequest).not.toHaveBeenCalled();
    expect(fixture.finalizer.revokeSessions).not.toHaveBeenCalled();
  });

  it("runs all handlers, revokes sessions, deletes profile, then Clerk", async () => {
    const fixture = makeFixture();
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.execute("synthetic-request", "synthetic-key")).resolves.toMatchObject({ complete: true, state: "closed" });
    expect(fixture.calls).toEqual([
      ...REQUIRED_ACCOUNT_ERASURE_HANDLERS.map((id) => "handler:" + id),
      "state:verifying", "sessions:revoke", "sessions:verify", "profile:delete", "profile:verify",
      "clerk:delete", "clerk:verify", "state:closed",
    ]);
  });

  it("returns to retrying when profile deletion fails and never deletes Clerk", async () => {
    const fixture = makeFixture();
    vi.mocked(fixture.finalizer.deleteProfile).mockRejectedValue(new Error("synthetic profile deletion failure"));
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });

    await expect(closure.execute("synthetic-request", "synthetic-key")).rejects.toThrow("synthetic profile deletion failure");
    expect(fixture.state()).toBe("retrying");
    expect(fixture.calls).toContain("state:verifying");
    expect(fixture.calls.at(-1)).toBe("state:retrying");
    expect(fixture.finalizer.deleteClerkUser).not.toHaveBeenCalled();
  });

  it("moves a domain failure to retrying and does not touch identity providers", async () => {
    const fixture = makeFixture({ fail: "collective-data" });
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.execute("synthetic-request", "synthetic-key")).rejects.toThrow("synthetic handler failure");
    expect(fixture.state()).toBe("retrying");
    expect(fixture.finalizer.revokeSessions).not.toHaveBeenCalled();
    expect(fixture.finalizer.deleteProfile).not.toHaveBeenCalled();
    expect(fixture.finalizer.deleteClerkUser).not.toHaveBeenCalled();
  });

  it("moves an unverified domain to awaiting_exception before account deletion", async () => {
    const fixture = makeFixture({ incomplete: "provider-data" });
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.execute("synthetic-request", "synthetic-key")).resolves.toMatchObject({ complete: false, state: "awaiting_exception" });
    expect(fixture.finalizer.revokeSessions).not.toHaveBeenCalled();
    expect(fixture.finalizer.deleteProfile).not.toHaveBeenCalled();
    expect(fixture.finalizer.deleteClerkUser).not.toHaveBeenCalled();
  });

  it("does not close when any required domain handler is absent", async () => {
    const fixture = makeFixture();
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers.filter((handler) => handler.id !== "restoration-suppression"),
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.execute("synthetic-request", "synthetic-key")).resolves.toMatchObject({ complete: false, state: "awaiting_exception" });
    expect(fixture.handlers[0]?.execute).not.toHaveBeenCalled();
    expect(fixture.finalizer.revokeSessions).not.toHaveBeenCalled();
  });

  it("treats a closed request as an idempotent replay", async () => {
    const fixture = makeFixture({ state: "closed" });
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.execute("synthetic-request", "synthetic-key")).resolves.toEqual({ complete: true, state: "closed", warnings: [] });
    expect(fixture.handlers.find((handler) => handler.id === "restoration-suppression")?.execute).toHaveBeenCalledWith("synthetic-request", "synthetic-key:restoration-suppression");
    expect(fixture.handlers[0]?.execute).not.toHaveBeenCalled();
    expect(fixture.finalizer.verifyClerkUserAbsent).toHaveBeenCalledWith("synthetic-owner");
    expect(fixture.finalizer.revokeSessions).not.toHaveBeenCalled();
  });

  it("verifies all handlers and the final identity state", async () => {
    const fixture = makeFixture({ state: "verifying" });
    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.verify("synthetic-request")).resolves.toMatchObject({ complete: true, state: "verifying", warnings: [] });
    expect(fixture.finalizer.verifySessionsRevoked).toHaveBeenCalledWith("synthetic-owner");
    expect(fixture.finalizer.verifyProfileAbsent).toHaveBeenCalledWith("synthetic-owner");
    expect(fixture.finalizer.verifyClerkUserAbsent).toHaveBeenCalledWith("synthetic-owner");
  });

  it("replays a synthetic restoration suppression before verifying a closed request", async () => {
    const fixture = makeFixture({ state: "closed" });
    const restored = { profile: true, clerkIdentity: true, privateRows: true, storage: true, jobs: true, providerAccess: true };
    const suppression = fixture.handlers.find((handler) => handler.id === "restoration-suppression");
    if (!suppression) throw new Error("Synthetic suppression handler is missing.");
    vi.mocked(suppression.execute).mockImplementation(async () => {
      Object.keys(restored).forEach((key) => { restored[key as keyof typeof restored] = false; });
    });
    vi.mocked(suppression.verify).mockImplementation(async () => ({
      complete: Object.values(restored).every((present) => !present),
      warnings: Object.entries(restored).filter(([, present]) => present).map(([name]) => name + " remains present"),
    }));
    vi.mocked(fixture.finalizer.verifyProfileAbsent).mockImplementation(async () => !restored.profile);
    vi.mocked(fixture.finalizer.verifySessionsRevoked).mockImplementation(async () => !restored.providerAccess);
    vi.mocked(fixture.finalizer.verifyClerkUserAbsent).mockImplementation(async () => !restored.clerkIdentity);

    const closure = createAccountErasureClosure({
      repository: fixture.repository,
      handlers: fixture.handlers,
      finalizer: fixture.finalizer,
      testExecutionGuard: () => undefined,
    });
    await expect(closure.execute("synthetic-request", "synthetic-key")).resolves.toMatchObject({ complete: true, state: "closed" });
    expect(restored).toEqual({ profile: false, clerkIdentity: false, privateRows: false, storage: false, jobs: false, providerAccess: false });
  });
});
