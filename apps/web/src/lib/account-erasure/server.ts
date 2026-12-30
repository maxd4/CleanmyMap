import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

export const ACCOUNT_ERASURE_ACTIVE_STATES = [
  "requested",
  "frozen",
  "inventoried",
  "processing",
  "awaiting_exception",
  "retrying",
  "verifying",
] as const;

export type AccountErasureState =
  | (typeof ACCOUNT_ERASURE_ACTIVE_STATES)[number]
  | "closed"
  | "cancelled";
export type AccountErasureSource = "mobile" | "web" | "contact";

const ALLOWED_TRANSITIONS: Readonly<Record<AccountErasureState, readonly AccountErasureState[]>> = {
  requested: ["frozen", "cancelled"],
  frozen: ["inventoried", "cancelled"],
  inventoried: ["processing", "awaiting_exception", "cancelled"],
  processing: ["awaiting_exception", "retrying", "verifying"],
  awaiting_exception: ["retrying", "cancelled"],
  retrying: ["processing", "awaiting_exception"],
  verifying: ["closed", "retrying", "awaiting_exception"],
  closed: [],
  cancelled: [],
};

export class AccountErasureUnavailableError extends Error {
  constructor() {
    super("Account erasure state is unavailable; profile writes are blocked.");
    this.name = "AccountErasureUnavailableError";
  }
}

export class AccountErasureConflictError extends Error {
  readonly status = 409;

  constructor(message = "Account erasure state transition conflict.") {
    super(message);
    this.name = "AccountErasureConflictError";
  }
}

export class AccountFrozenError extends Error {
  readonly status = 403;

  constructor() {
    super("This account is frozen for erasure processing.");
    this.name = "AccountFrozenError";
  }
}

function normalizedUserId(userId: string): string {
  const normalized = userId.trim();
  if (!normalized || normalized.length > 255) {
    throw new TypeError("A valid Clerk account id is required.");
  }
  return normalized;
}

export type AccountErasureRequest = {
  requestId: string;
  state: AccountErasureState;
  created: boolean;
};

function parseAccountErasureRpcResult(value: unknown): AccountErasureRequest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const envelope = value as Record<string, unknown>;
  if (envelope["error"]) return null;

  const data = envelope["data"];
  const row: unknown = Array.isArray(data) ? data[0] : data;
  if (typeof row !== "object" || row === null || Array.isArray(row)) return null;
  const record = row as Record<string, unknown>;
  const state = record["state"];
  const validStates: readonly string[] = [...ACCOUNT_ERASURE_ACTIVE_STATES, "closed", "cancelled"];
  if (
    typeof record["request_id"] !== "string" ||
    typeof state !== "string" ||
    !validStates.includes(state) ||
    typeof record["created"] !== "boolean"
  ) {
    return null;
  }

  return {
    requestId: record["request_id"],
    state: state as AccountErasureState,
    created: record["created"],
  };
}

export async function requestAccountErasure(params: {
  userClerkId: string;
  source: AccountErasureSource;
}): Promise<AccountErasureRequest> {
  const userClerkId = normalizedUserId(params.userClerkId);
  const rpcResult = await getSupabaseAdminClient().rpc(
    "request_account_erasure",
    { p_user_clerk_id: userClerkId, p_request_source: params.source },
  );
  const request = parseAccountErasureRpcResult(rpcResult);
  if (!request) throw new AccountErasureUnavailableError();
  return request;
}

/** Fail-closed guard for server-side profile and account writes. */
export async function assertAccountNotFrozen(userClerkId: string): Promise<void> {
  const userId = normalizedUserId(userClerkId);
  try {
    const { data, error } = await getSupabaseAdminClient()
      .from("account_erasure_requests")
      .select("id")
      .eq("user_clerk_id", userId)
      .in("state", [...ACCOUNT_ERASURE_ACTIVE_STATES])
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (data) throw new AccountFrozenError();
  } catch (error) {
    if (error instanceof AccountFrozenError) throw error;
    throw new AccountErasureUnavailableError();
  }
}

export async function transitionAccountErasure(params: {
  requestId: string;
  expectedState: AccountErasureState;
  nextState: AccountErasureState;
}): Promise<AccountErasureState> {
  if (!ALLOWED_TRANSITIONS[params.expectedState].includes(params.nextState)) {
    throw new AccountErasureConflictError("Invalid account erasure state transition.");
  }

  const { data, error } = await getSupabaseAdminClient()
    .from("account_erasure_requests")
    .update({ state: params.nextState })
    .eq("id", params.requestId)
    .eq("state", params.expectedState)
    .select("state")
    .maybeSingle();
  if (error) throw new AccountErasureUnavailableError();
  if (!data || data.state !== params.nextState) throw new AccountErasureConflictError();
  return params.nextState;
}

export type AccountErasureClassification =
  | "DELETE"
  | "ANONYMIZE"
  | "RETAIN_JUSTIFIED"
  | "NOT_APPLICABLE";

export type AccountErasureDryRun = {
  handlerId: string;
  classification: AccountErasureClassification;
  eligibleRecords: number | null;
  retainedRecords: number | null;
  warnings: string[];
};

/** Domain handlers must be idempotent and return aggregate, non-PII dry-run evidence. */
export interface AccountErasureDomainHandler {
  readonly id: string;
  dryRun(requestId: string): Promise<AccountErasureDryRun>;
  execute(requestId: string, idempotencyKey: string): Promise<void>;
  verify(requestId: string): Promise<{ complete: boolean; warnings: string[] }>;
}

export function assertDestructiveExecutionDisabled(): never {
  throw new Error("Account erasure destructive execution is disabled until all domain handlers are received.");
}
