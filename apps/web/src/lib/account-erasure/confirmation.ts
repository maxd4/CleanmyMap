import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import type { AccountErasureState, AccountErasureSource } from "./server";

const OPERATION = "account_erasure_request" as const;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,64}$/u;

export class AccountErasureConfirmationConflictError extends Error {
  readonly status = 409;

  constructor(message = "The account-erasure confirmation is expired, used, or no longer cancellable.") {
    super(message);
    this.name = "AccountErasureConfirmationConflictError";
  }
}

export class AccountErasureConfirmationForbiddenError extends Error {
  readonly status = 403;

  constructor() {
    super("The account-erasure confirmation does not match this account or session.");
    this.name = "AccountErasureConfirmationForbiddenError";
  }
}

class AccountErasureConfirmationUnavailableError extends Error {
  readonly status = 503;

  constructor() {
    super("Account-erasure confirmation is temporarily unavailable.");
    this.name = "AccountErasureConfirmationUnavailableError";
  }
}

type AccountErasureConfirmationResult = {
  requestId: string;
  state: AccountErasureState;
  created: boolean;
};

type AccountErasureCancellationResult = {
  cancelled: boolean;
  requestId: string | null;
};

function normalizedActor(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 255) throw new TypeError(`A valid ${label} is required.`);
  return normalized;
}

function normalizedToken(value: string): string {
  if (!TOKEN_PATTERN.test(value)) throw new TypeError("A valid account-erasure confirmation token is required.");
  return value;
}

function tokenDigest(token: string): string {
  return createHash("sha256").update(normalizedToken(token), "utf8").digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return false;
  return true;
}

function firstRow(value: unknown): Record<string, unknown> | null {
  const envelope = isRecord(value) ? value : null;
  if (!envelope || envelope["error"]) return null;
  const data = envelope["data"];
  const row: unknown = Array.isArray(data) ? data[0] as unknown : data;
  return isRecord(row) ? row : null;
}

function mapRpcError(error: unknown): never {
  const rpcError = isRecord(error) ? error : null;
  const code = typeof rpcError?.["code"] === "string" ? rpcError["code"] : "";
  if (code === "PT409") throw new AccountErasureConfirmationConflictError();
  if (code === "42501") throw new AccountErasureConfirmationForbiddenError();
  throw new AccountErasureConfirmationUnavailableError();
}

type RpcEnvelope = { data: unknown; error: unknown };

async function callConfirmationRpc(name: string, args: Record<string, string>): Promise<RpcEnvelope> {
  try {
    const response: unknown = await getSupabaseAdminClient().rpc(name, args);
    if (isRecord(response)) return { data: response["data"], error: response["error"] };
  } catch {
    throw new AccountErasureConfirmationUnavailableError();
  }
  throw new AccountErasureConfirmationUnavailableError();
}

function isAccountErasureState(value: unknown): value is AccountErasureState {
  if (typeof value !== "string") return false;
  const validStates = new Set<string>([
    "requested", "frozen", "inventoried", "processing", "awaiting_exception",
    "retrying", "verifying", "closed", "cancelled",
  ]);
  return validStates.has(value);
}

export async function prepareAccountErasureConfirmation(params: {
  userClerkId: string;
  sessionId: string;
}): Promise<{ token: string; expiresAt: string }> {
  const userClerkId = normalizedActor(params.userClerkId, "Clerk account id");
  const sessionId = normalizedActor(params.sessionId, "Clerk session id");
  const token = randomBytes(32).toString("base64url");
  const { data, error } = await callConfirmationRpc(
    "prepare_account_erasure_confirmation",
    { p_user_clerk_id: userClerkId, p_session_id: sessionId, p_operation: OPERATION, p_token_hash: tokenDigest(token) },
  );
  if (error) mapRpcError(error);
  const row = firstRow({ data });
  if (typeof row?.["expires_at"] !== "string") throw new AccountErasureConfirmationUnavailableError();
  return { token, expiresAt: row["expires_at"] };
}

export async function confirmAccountErasureConfirmation(params: {
  userClerkId: string;
  sessionId: string;
  token: string;
  source: AccountErasureSource;
}): Promise<AccountErasureConfirmationResult> {
  const { data, error } = await callConfirmationRpc(
    "confirm_account_erasure_confirmation",
    {
      p_user_clerk_id: normalizedActor(params.userClerkId, "Clerk account id"),
      p_session_id: normalizedActor(params.sessionId, "Clerk session id"),
      p_operation: OPERATION,
      p_token_hash: tokenDigest(params.token),
      p_request_source: params.source,
    },
  );
  if (error) mapRpcError(error);
  const row = firstRow({ data });
  if (
    typeof row?.["request_id"] !== "string" ||
    !isAccountErasureState(row["state"]) ||
    typeof row["created"] !== "boolean"
  ) throw new AccountErasureConfirmationUnavailableError();
  return { requestId: row["request_id"], state: row["state"], created: row["created"] };
}

export async function cancelAccountErasureConfirmation(params: {
  userClerkId: string;
  sessionId: string;
  token: string;
}): Promise<AccountErasureCancellationResult> {
  const { data, error } = await callConfirmationRpc(
    "cancel_account_erasure_confirmation",
    {
      p_user_clerk_id: normalizedActor(params.userClerkId, "Clerk account id"),
      p_session_id: normalizedActor(params.sessionId, "Clerk session id"),
      p_operation: OPERATION,
      p_token_hash: tokenDigest(params.token),
    },
  );
  if (error) mapRpcError(error);
  const row = firstRow({ data });
  if (typeof row?.["cancelled"] !== "boolean") throw new AccountErasureConfirmationUnavailableError();
  return {
    cancelled: row["cancelled"],
    requestId: typeof row["request_id"] === "string" ? row["request_id"] : null,
  };
}
