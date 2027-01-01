import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const readLocalRecordStoreMock = vi.hoisted(() => vi.fn());
const writeLocalRecordStoreMock = vi.hoisted(() => vi.fn());
const runtimeState = vi.hoisted(() => ({ allowFallback: false, useSupabase: true, persistenceError: null as Error | null }));

vi.mock("@/lib/persistence/runtime-store", () => ({
  allowLocalFileStoreFallback: () => runtimeState.allowFallback,
  assertPersistenceAvailable: () => {
    if (runtimeState.persistenceError) throw runtimeState.persistenceError;
  },
  canUseSupabaseServerPersistence: () => runtimeState.useSupabase,
  getRecentTimeWindow: (periodDays: number) => {
    const nowMs = Date.now();
    const floor = nowMs - periodDays * 24 * 60 * 60 * 1000;
    return { nowMs, floor, floorIso: new Date(floor).toISOString() };
  },
  prependBoundedRecord: (record: unknown, records: unknown[], limit: number) => [record, ...records].slice(0, limit),
}));

vi.mock("@/lib/persistence/local-record-store", () => ({
  readLocalRecordStore: readLocalRecordStoreMock,
  writeLocalRecordStore: writeLocalRecordStoreMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));

function createSupabaseMock(params: {
  insertResult?: { error: unknown };
  rows?: unknown[] | null;
  pages?: Array<unknown[] | { error: unknown }>;
  listError?: unknown;
} = {}) {
  let pageIndex = 0;
  const listQuery = {
    select: vi.fn(() => listQuery),
    gte: vi.fn(() => listQuery),
    lte: vi.fn(() => listQuery),
    order: vi.fn(() => listQuery),
    range: vi.fn(async () => {
      const currentPage = pageIndex++;
      const response = params.pages?.[currentPage];
      if (response && "error" in response) return { data: null, error: response.error };
      if (response) return { data: response, error: null };
      return { data: currentPage === 0 ? params.rows ?? [] : [], error: currentPage === 0 ? params.listError ?? null : null };
    }),
  };
  const table = {
    insert: vi.fn(async () => params.insertResult ?? { error: null }),
    select: vi.fn(() => listQuery),
  };
  return {
    from: vi.fn(() => table),
    table,
    listQuery,
  };
}

describe("funnel store persistence and safety boundaries", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    runtimeState.allowFallback = false;
    runtimeState.useSupabase = true;
    runtimeState.persistenceError = null;
    readLocalRecordStoreMock.mockResolvedValue({ updatedAt: "2026-10-31T10:00:00.000Z", records: [] });
    writeLocalRecordStoreMock.mockResolvedValue(undefined);
    vi.stubEnv("NODE_ENV", "test");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-31T12:00:00.000Z"));
  });

  it("rejects unsafe session ids before any persistence client or local write", async () => {
    const { appendFunnelEvent } = await import("./funnel-store");

    await expect(appendFunnelEvent({
      at: "2026-10-31T12:00:00.000Z",
      sessionId: "personne@example.com",
      userId: null,
      step: "page_view",
      mode: "complete",
    })).rejects.toThrow("Invalid analytics session id");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
    expect(writeLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("writes valid events to Supabase without creating a duplicate local effect", async () => {
    const client = createSupabaseMock();
    getSupabaseServerClientMock.mockReturnValue(client);
    const { appendFunnelEvent } = await import("./funnel-store");
    const event = {
      at: "2026-10-31T11:59:00.000Z",
      sessionId: "550e8400-e29b-41d4-a716-446655440001",
      userId: "user-1",
      step: "submit_success" as const,
      mode: "quick" as const,
      meta: { routeKind: "actions" },
    };

    await expect(appendFunnelEvent(event)).resolves.toBeUndefined();
    expect(client.from).toHaveBeenCalledWith("funnel_events");
    expect(client.table.insert).toHaveBeenCalledWith({
      at: event.at,
      session_id: event.sessionId,
      user_id: event.userId,
      step: event.step,
      mode: event.mode,
      meta: event.meta,
    });
    expect(writeLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("falls back only for an allowed missing table and keeps the local store bounded", async () => {
    runtimeState.allowFallback = true;
    getSupabaseServerClientMock.mockReturnValue(createSupabaseMock({
      insertResult: { error: { code: "42P01", message: "relation funnel_events does not exist" } },
    }));
    readLocalRecordStoreMock.mockResolvedValue({
      updatedAt: "2026-10-31T10:00:00.000Z",
      records: Array.from({ length: 12_000 }, (_, index) => ({
        at: "2026-10-30T10:00:00.000Z",
        sessionId: `550e8400-e29b-41d4-a716-44665544${String(index).padStart(4, "0")}`.slice(0, 36),
        userId: null,
        step: "page_view",
        mode: "complete",
      })),
    });
    const { appendFunnelEvent } = await import("./funnel-store");
    await appendFunnelEvent({
      at: "2026-10-31T11:59:00.000Z",
      sessionId: "550e8400-e29b-41d4-a716-446655440001",
      userId: null,
      step: "page_view",
      mode: "complete",
    });

    expect(writeLocalRecordStoreMock).toHaveBeenCalledTimes(1);
    const records = writeLocalRecordStoreMock.mock.calls[0]?.[1] as unknown[];
    expect(records).toHaveLength(12_000);
    expect(records[0]).toMatchObject({ sessionId: "550e8400-e29b-41d4-a716-446655440001" });
  });

  it("does not turn a non-fallback Supabase failure into a local write", async () => {
    getSupabaseServerClientMock.mockReturnValue(createSupabaseMock({
      insertResult: { error: { code: "42501", message: "permission denied" } },
    }));
    const { appendFunnelEvent } = await import("./funnel-store");

    await expect(appendFunnelEvent({
      at: "2026-10-31T11:59:00.000Z",
      sessionId: "550e8400-e29b-41d4-a716-446655440001",
      userId: null,
      step: "page_view",
      mode: "complete",
    })).rejects.toThrow("permission denied");
    expect(writeLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("filters Supabase rows by the requested time window and rejects invalid persistence shapes", async () => {
    const client = createSupabaseMock({
      rows: [
        { at: "2026-10-30T12:00:00.000Z", session_id: "550e8400-e29b-41d4-a716-446655440001", user_id: null, step: "page_view", mode: "complete", meta: { routeKind: "actions" } },
        { at: "2026-10-20T12:00:00.000Z", session_id: "550e8400-e29b-41d4-a716-446655440002", user_id: null, step: "page_view", mode: "complete", meta: null },
        { at: "2026-11-01T12:00:00.000Z", session_id: "550e8400-e29b-41d4-a716-446655440003", user_id: null, step: "page_view", mode: "complete", meta: null },
        { at: "2026-10-30T12:00:00.000Z", session_id: "personne@example.com", user_id: null, step: "page_view", mode: "complete", meta: null },
        { at: "2026-10-30T12:00:00.000Z", session_id: "550e8400-e29b-41d4-a716-446655440004", user_id: null, step: "invalid", mode: "complete", meta: null },
      ],
    });
    getSupabaseServerClientMock.mockReturnValue(client);
    const { listFunnelEvents } = await import("./funnel-store");

    await expect(listFunnelEvents(7)).resolves.toEqual([{
      at: "2026-10-30T12:00:00.000Z",
      sessionId: "550e8400-e29b-41d4-a716-446655440001",
      userId: null,
      step: "page_view",
      mode: "complete",
      meta: { routeKind: "actions" },
    }]);
    expect(client.table.select).toHaveBeenCalledWith("at, session_id, user_id, step, mode, meta");
    expect(client.listQuery.gte).toHaveBeenCalledWith("at", "2026-10-24T12:00:00.000Z");
    expect(client.listQuery.lte).toHaveBeenCalledWith("at", "2026-10-31T12:00:00.000Z");
    expect(client.listQuery.order).toHaveBeenNthCalledWith(1, "at", { ascending: false });
    expect(client.listQuery.order).toHaveBeenNthCalledWith(2, "id", { ascending: false });
    expect(client.listQuery.range).toHaveBeenCalledWith(0, 999);
    expect(readLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("reads every Supabase page and stops after the terminal page", async () => {
    const makeRow = (index: number) => ({
      at: "2026-10-30T12:00:00.000Z",
      session_id: `550e8400-e29b-41d4-a716-${String(index).padStart(12, "0")}`,
      user_id: null,
      step: "page_view",
      mode: "complete",
      meta: null,
    });
    const pages = Array.from({ length: 12 }, (_, pageIndex) =>
      Array.from({ length: 1000 }, (_, index) => makeRow(pageIndex * 1000 + index)),
    );
    pages.push([makeRow(12_000)]);
    const client = createSupabaseMock({ pages });
    getSupabaseServerClientMock.mockReturnValue(client);
    const { listFunnelEvents } = await import("./funnel-store");

    const events = await listFunnelEvents(7);

    expect(events).toHaveLength(12_001);
    expect(events[12_000]?.sessionId).toBe(makeRow(12_000).session_id);
    expect(client.listQuery.range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(client.listQuery.range).toHaveBeenNthCalledWith(13, 12_000, 12_999);
    expect(readLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("rejects when a later page fails instead of returning received pages as complete", async () => {
    const firstPage = Array.from({ length: 1000 }, (_, index) => ({
      at: "2026-10-30T12:00:00.000Z",
      session_id: `550e8400-e29b-41d4-a716-${String(index).padStart(12, "0")}`,
      user_id: null,
      step: "page_view",
      mode: "complete",
      meta: null,
    }));
    getSupabaseServerClientMock.mockReturnValue(createSupabaseMock({
      pages: [firstPage, { error: { code: "XX000", message: "page two failed" } }],
    }));
    const { listFunnelEvents } = await import("./funnel-store");

    await expect(listFunnelEvents(7)).rejects.toThrow("page two failed");
    expect(readLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("uses a permitted local read fallback with the same time bounds", async () => {
    runtimeState.allowFallback = true;
    getSupabaseServerClientMock.mockReturnValue(createSupabaseMock({
      listError: { code: "PGRST205", message: "Could not find the table funnel_events in the schema cache" },
    }));
    readLocalRecordStoreMock.mockResolvedValue({
      updatedAt: "2026-10-31T10:00:00.000Z",
      records: [
        { at: "2026-10-31T11:00:00.000Z", sessionId: "550e8400-e29b-41d4-a716-446655440001", userId: null, step: "page_view", mode: "complete" },
        { at: "2026-10-20T11:00:00.000Z", sessionId: "550e8400-e29b-41d4-a716-446655440002", userId: null, step: "page_view", mode: "complete" },
      ],
    });
    const { listFunnelEvents } = await import("./funnel-store");

    await expect(listFunnelEvents(7)).resolves.toEqual([
      { at: "2026-10-31T11:00:00.000Z", sessionId: "550e8400-e29b-41d4-a716-446655440001", userId: null, step: "page_view", mode: "complete" },
    ]);
  });

  it("keeps persistence unavailable as an explicit error", async () => {
    runtimeState.persistenceError = new Error("persistence unavailable");
    const { appendFunnelEvent } = await import("./funnel-store");

    await expect(appendFunnelEvent({
      at: "2026-10-31T11:59:00.000Z",
      sessionId: "550e8400-e29b-41d4-a716-446655440001",
      userId: null,
      step: "page_view",
      mode: "complete",
    })).rejects.toThrow("persistence unavailable");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });
});
