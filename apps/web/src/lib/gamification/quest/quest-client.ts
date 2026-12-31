import type {
  QuestDiscoveryResultDTO,
  QuestHintUnlockResultDTO,
  QuestHintLevel,
  QuestHintScope,
  QuestSummaryDTO,
} from "./quest-types";

export type QuestClientErrorKind =
  | "unauthenticated"
  | "rate_limited"
  | "invalid_payload"
  | "rejected"
  | "unavailable"
  | "http_error"
  | "network_error"
  | "invalid_response";

type QuestClientResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false;
      kind: QuestClientErrorKind;
      status: number | null;
    }>;

type QuestClient = Readonly<{
  getSummary: () => Promise<QuestClientResult<QuestSummaryDTO>>;
  unlockHint: (
    input: { scope: QuestHintScope; itemCode?: string; level: QuestHintLevel },
  ) => Promise<QuestClientResult<QuestHintUnlockResultDTO>>;
  discover: (
    input: { itemCode: string; proof: string },
  ) => Promise<QuestClientResult<QuestDiscoveryResultDTO>>;
  markIntroSeen: () => Promise<QuestClientResult<unknown>>;
  claimLevelKeys: () => Promise<QuestClientResult<unknown>>;
  submitFinalSolution: (proof: string) => Promise<QuestClientResult<unknown>>;
}>;

export type QuestFetch = (input: string, init?: RequestInit) => Promise<Response>;

function errorKind(status: number): QuestClientErrorKind {
  switch (status) {
    case 400: return "rejected";
    case 401: return "unauthenticated";
    case 422: return "invalid_payload";
    case 429: return "rate_limited";
    case 503: return "unavailable";
    default: return "http_error";
  }
}

function extractResponseValue(path: string, payload: unknown): unknown {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    (payload as Record<string, unknown>).status !== "ok"
  ) {
    return undefined;
  }
  const envelope = payload as Record<string, unknown>;
  if (path === "/api/gamification/quest") return envelope.quest;
  if (path.endsWith("/discover")) {
    const discovery = envelope.discovery;
    return discovery && typeof discovery === "object" && !Array.isArray(discovery)
      ? discovery
      : undefined;
  }
  if (path.endsWith("/hints")) return envelope.hint;
  if (path.endsWith("/intro")) return envelope.intro;
  if (path.endsWith("/claim")) return envelope.claim;
  if (path.endsWith("/submit")) return envelope.final;
  return undefined;
}

export function createQuestClient(
  authenticated: boolean,
  fetchImpl: QuestFetch = fetch,
): QuestClient {
  async function request<T>(
    path: string,
    method: "GET" | "POST",
    body?: unknown,
  ): Promise<QuestClientResult<T>> {
    if (!authenticated) return { ok: false, kind: "unauthenticated", status: 401 };
    let response: Response;
    try {
      response = await fetchImpl(path, {
        method,
        ...(method === "POST"
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }
          : {}),
      });
    } catch {
      return { ok: false, kind: "network_error", status: null };
    }
    if (!response.ok) return { ok: false, kind: errorKind(response.status), status: response.status };
    try {
      const payload: unknown = await response.json();
      const value = extractResponseValue(path, payload);
      return value === undefined
        ? { ok: false, kind: "invalid_response", status: response.status }
        : { ok: true, value: value as T };
    } catch {
      return { ok: false, kind: "invalid_response", status: response.status };
    }
  }

  return {
    getSummary: () => request("/api/gamification/quest", "GET"),
    unlockHint: (input) => request("/api/gamification/quest/hints", "POST", input),
    discover: (input) => request("/api/gamification/quest/discover", "POST", input),
    markIntroSeen: () => request("/api/gamification/quest/intro", "POST"),
    claimLevelKeys: () => request("/api/gamification/quest/keys/claim", "POST"),
    submitFinalSolution: (proof) => request("/api/gamification/quest/final/submit", "POST", { proof }),
  };
}
