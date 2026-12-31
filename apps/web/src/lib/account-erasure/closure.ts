import "server-only";
import {
  assertDestructiveExecutionDisabled,
  type AccountErasureDomainHandler,
  type AccountErasureState,
} from "./server";

export const REQUIRED_ACCOUNT_ERASURE_HANDLERS = [
  "private-clerk-owned-data",
  "report-data",
  "collective-data",
  "message-data",
  "provider-data",
  "restoration-suppression",
] as const;

export type AccountErasureClosureRepository = {
  resolveRequest(requestId: string): Promise<{ owner: string; state: AccountErasureState }>;
  transition(requestId: string, expected: AccountErasureState, next: AccountErasureState): Promise<void>;
};

export type AccountErasureIdentityFinalizer = {
  revokeSessions(owner: string, idempotencyKey: string): Promise<void>;
  verifySessionsRevoked(owner: string): Promise<boolean>;
  deleteProfile(owner: string, idempotencyKey: string): Promise<void>;
  verifyProfileAbsent(owner: string): Promise<boolean>;
  deleteClerkUser(owner: string, idempotencyKey: string): Promise<void>;
  verifyClerkUserAbsent(owner: string): Promise<boolean>;
};

type AccountErasureClosureResult = {
  complete: boolean;
  state: AccountErasureState;
  warnings: string[];
};

type AccountErasureClosureDryRun = {
  ready: boolean;
  handlerResults: Awaited<ReturnType<AccountErasureDomainHandler["dryRun"]>>[];
  warnings: string[];
};

type AccountErasureClosure = {
  dryRun(requestId: string): Promise<AccountErasureClosureDryRun>;
  execute(requestId: string, idempotencyKey: string): Promise<AccountErasureClosureResult>;
  verify(requestId: string): Promise<AccountErasureClosureResult>;
};

function safeKey(value: string): void {
  if (!value.trim() || value.length > 255) {
    throw new TypeError("A valid account erasure idempotency key is required.");
  }
}

function indexHandlers(handlers: readonly AccountErasureDomainHandler[]): Map<string, AccountErasureDomainHandler> {
  const indexed = new Map<string, AccountErasureDomainHandler>();
  for (const handler of handlers) {
    if (!handler.id.trim() || indexed.has(handler.id)) throw new TypeError("Account erasure handler registry is invalid.");
    indexed.set(handler.id, handler);
  }
  return indexed;
}

function missingHandlers(indexed: ReadonlyMap<string, AccountErasureDomainHandler>): string[] {
  return REQUIRED_ACCOUNT_ERASURE_HANDLERS.filter((id) => !indexed.has(id));
}

function assertSyntheticSeam(params: {
  repository?: AccountErasureClosureRepository;
  finalizer?: AccountErasureIdentityFinalizer;
  testExecutionGuard?: () => void;
}): void {
  if (params.testExecutionGuard && (!params.repository || !params.finalizer)) {
    throw new TypeError("Synthetic repository and identity finalizer are required for test execution.");
  }
  (params.testExecutionGuard ?? assertDestructiveExecutionDisabled)();
}

async function dryRunHandlers(handlers: ReadonlyMap<string, AccountErasureDomainHandler>, requestId: string): Promise<AccountErasureClosureDryRun> {
  const missing = missingHandlers(handlers);
  const handlerResults = await Promise.all(REQUIRED_ACCOUNT_ERASURE_HANDLERS.flatMap((id) => {
    const handler = handlers.get(id);
    return handler ? [handler.dryRun(requestId)] : [];
  }));
  const warnings = missing.length ? ["Required handlers are missing: " + missing.join(", ") + "."] : [];
  handlerResults.forEach((result) => warnings.push(...result.warnings));
  return { ready: warnings.length === 0, handlerResults, warnings };
}

async function verifyHandlers(handlers: ReadonlyMap<string, AccountErasureDomainHandler>, requestId: string): Promise<string[]> {
  const results = await Promise.all(REQUIRED_ACCOUNT_ERASURE_HANDLERS.map((id) => handlers.get(id)?.verify(requestId)));
  return results.flatMap((result) => result && !result.complete ? result.warnings : []);
}

async function verifyIdentity(finalizer: AccountErasureIdentityFinalizer | undefined, owner: string): Promise<string[]> {
  if (!finalizer) return ["Identity finalization verification is unavailable."];
  const checks = await Promise.all([
    finalizer.verifySessionsRevoked(owner),
    finalizer.verifyProfileAbsent(owner),
    finalizer.verifyClerkUserAbsent(owner),
  ]);
  return ["Sessions remain active.", "Profile remains present.", "Clerk identity remains present."]
    .filter((_warning, index) => !checks[index]);
}

async function verifyClosure(params: {
  handlers: ReadonlyMap<string, AccountErasureDomainHandler>;
  repository?: AccountErasureClosureRepository;
  finalizer?: AccountErasureIdentityFinalizer;
}, requestId: string): Promise<AccountErasureClosureResult> {
  if (!params.repository) throw new Error("Closure verification repository is unavailable.");
  const request = await params.repository.resolveRequest(requestId);
  const missing = missingHandlers(params.handlers);
  const warnings = missing.length ? ["Required handlers are missing: " + missing.join(", ") + "."] : [];
  if (missing.length) return { complete: false, state: request.state, warnings };
  warnings.push(...await verifyHandlers(params.handlers, requestId));
  warnings.push(...await verifyIdentity(params.finalizer, request.owner));
  return { complete: warnings.length === 0, state: request.state, warnings };
}

async function executeHandlers(params: {
  handlers: ReadonlyMap<string, AccountErasureDomainHandler>;
  repository: AccountErasureClosureRepository;
}, requestId: string, idempotencyKey: string): Promise<AccountErasureClosureResult | null> {
  const missing = missingHandlers(params.handlers);
  if (missing.length) {
    await params.repository.transition(requestId, "processing", "awaiting_exception");
    return { complete: false, state: "awaiting_exception", warnings: ["Required handlers are missing: " + missing.join(", ") + "."] };
  }
  for (const id of REQUIRED_ACCOUNT_ERASURE_HANDLERS) {
    const handler = params.handlers.get(id);
    if (!handler) continue;
    try {
      await handler.execute(requestId, idempotencyKey + ":" + id);
      const result = await handler.verify(requestId);
      if (!result.complete) {
        await params.repository.transition(requestId, "processing", "awaiting_exception");
        return { complete: false, state: "awaiting_exception", warnings: result.warnings };
      }
    } catch (error) {
      await params.repository.transition(requestId, "processing", "retrying");
      throw error;
    }
  }
  return null;
}

async function finalizeIdentity(params: {
  repository: AccountErasureClosureRepository;
  finalizer: AccountErasureIdentityFinalizer;
  requestId: string;
  owner: string;
  idempotencyKey: string;
}): Promise<void> {
  await params.repository.transition(params.requestId, "processing", "verifying");
  try {
    await params.finalizer.revokeSessions(params.owner, params.idempotencyKey + ":sessions");
    if (!(await params.finalizer.verifySessionsRevoked(params.owner))) throw new Error("Session revocation is incomplete.");
    await params.finalizer.deleteProfile(params.owner, params.idempotencyKey + ":profile");
    if (!(await params.finalizer.verifyProfileAbsent(params.owner))) throw new Error("Profile deletion is incomplete.");
    await params.finalizer.deleteClerkUser(params.owner, params.idempotencyKey + ":clerk");
    if (!(await params.finalizer.verifyClerkUserAbsent(params.owner))) throw new Error("Clerk deletion is incomplete.");
  } catch (error) {
    await params.repository.transition(params.requestId, "verifying", "retrying");
    throw error;
  }
  await params.repository.transition(params.requestId, "verifying", "closed");
}

export function createAccountErasureClosure(params: {
  handlers: readonly AccountErasureDomainHandler[];
  repository?: AccountErasureClosureRepository;
  finalizer?: AccountErasureIdentityFinalizer;
  testExecutionGuard?: () => void;
}): AccountErasureClosure {
  const handlers = indexHandlers(params.handlers);
  return {
    dryRun: (requestId) => dryRunHandlers(handlers, requestId),
    verify: (requestId) => verifyClosure({ handlers, repository: params.repository, finalizer: params.finalizer }, requestId),
    async execute(requestId, idempotencyKey) {
      safeKey(idempotencyKey);
      assertSyntheticSeam(params);
      const { repository, finalizer } = params;
      if (!repository || !finalizer) throw new Error("Account erasure closure adapters are unavailable.");
      const request = await repository.resolveRequest(requestId);
      if (request.state === "closed") {
        const suppression = handlers.get("restoration-suppression");
        if (!suppression) return { complete: false, state: "closed", warnings: ["Restoration suppression handler is missing."] };
        await suppression.execute(requestId, idempotencyKey + ":restoration-suppression");
        return verifyClosure({ handlers, repository, finalizer }, requestId);
      }
      if (request.state === "retrying") await repository.transition(requestId, "retrying", "processing");
      else if (request.state !== "processing") throw new Error("Account erasure request is not ready for closure.");
      const handlerResult = await executeHandlers({ handlers, repository }, requestId, idempotencyKey);
      if (handlerResult) return handlerResult;
      await finalizeIdentity({ repository, finalizer, requestId, owner: request.owner, idempotencyKey });
      return { complete: true, state: "closed", warnings: [] };
    },
  };
}
