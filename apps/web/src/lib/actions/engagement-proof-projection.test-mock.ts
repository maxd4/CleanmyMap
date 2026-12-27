import { vi } from "vitest";
import type {
  RawActionRow,
  RawParticipantRow,
  RawRoleAttestationRow,
  RawSpogomiAttestationRow,
  RawSpogomiEventRow,
  RawSpogomiParticipantRow,
} from "./engagement-proof-projection.helpers";

const SUPABASE_MAX_ROWS = 1000;

type EngagementProofSupabaseMockParams = {
  action_participants?: RawParticipantRow[];
  actions?: RawActionRow[];
  action_role_attestations?: RawRoleAttestationRow[];
  spogomi_participants?: RawSpogomiParticipantRow[];
  spogomi_events?: RawSpogomiEventRow[];
  spogomi_recognition_attestations?: RawSpogomiAttestationRow[];
  failTable?: string;
  failMessage?: string;
  omitCountForTable?: string;
  missingPageForTable?: { table: string; fromOffset: number };
  cardinalityShiftForTable?: { table: string; fromOffset: number; delta: number };
};

type MockFilter = { op: "eq" | "in"; col: string; val: unknown };
type MockOrder = { col: string; ascending: boolean };
type MockRange = { from: number; to: number };

function compareRows(left: Record<string, unknown>, right: Record<string, unknown>, orderBy: MockOrder): number {
  const leftValue = String(left[orderBy.col] ?? "");
  const rightValue = String(right[orderBy.col] ?? "");
  return orderBy.ascending
    ? leftValue.localeCompare(rightValue)
    : rightValue.localeCompare(leftValue);
}

function applyFilters(rows: Array<Record<string, unknown>>, filters: MockFilter[]): Array<Record<string, unknown>> {
  return rows.filter(row => filters.every(filter => {
    if (filter.op === "eq") return row[filter.col] === filter.val;
    return Array.isArray(filter.val) && filter.val.includes(row[filter.col]);
  }));
}

function createTableQuery(params: EngagementProofSupabaseMockParams, table: string) {
  const filters: MockFilter[] = [];
  let orderBy: MockOrder | null = null;
  let rangeBounds: MockRange | null = null;
  let limitCount: number | null = null;
  let includeCount = false;

  const execute = async () => {
    if (params.failTable === table) {
      return { data: null, count: null, error: { message: params.failMessage ?? `${table} unavailable` } };
    }
    const rawRows = ((params as Record<string, unknown[]>)[table] as Array<Record<string, unknown>>) ?? [];
    const filtered = applyFilters(rawRows, filters);
    const activeOrder = orderBy;
    const sorted = activeOrder ? [...filtered].sort((left, right) => compareRows(left, right, activeOrder)) : filtered;
    let effectiveCount: number | null = includeCount ? sorted.length : null;
    if (effectiveCount !== null && params.omitCountForTable === table) effectiveCount = null;
    if (effectiveCount !== null && hasCardinalityShift(params, table, rangeBounds)) {
      effectiveCount += params.cardinalityShiftForTable?.delta ?? 0;
    }
    const start = rangeBounds?.from ?? 0;
    const requestedEnd = rangeBounds
      ? rangeBounds.to + 1
      : limitCount ?? sorted.length;
    const cappedEnd = Math.min(requestedEnd, start + SUPABASE_MAX_ROWS);
    const page = applyMissingPage(sorted.slice(start, cappedEnd), params.missingPageForTable, table, start);
    return { data: page, count: effectiveCount, error: null };
  };

  const chain: Record<string, unknown> = {};
  Object.assign(chain, {
    select: vi.fn((_cols?: string, options?: { count?: string }) => {
      if (options?.count === "exact") includeCount = true;
      return chain;
    }),
    eq: vi.fn((col: string, val: unknown) => { filters.push({ op: "eq", col, val }); return chain; }),
    in: vi.fn((col: string, val: unknown) => { filters.push({ op: "in", col, val }); return chain; }),
    order: vi.fn((col: string, opts?: { ascending?: boolean }) => {
      orderBy = { col, ascending: opts?.ascending !== false };
      return chain;
    }),
    range: vi.fn((fromIndex: number, toIndex: number) => { rangeBounds = { from: fromIndex, to: toIndex }; return chain; }),
    limit: vi.fn((count: number) => { limitCount = count; return chain; }),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => execute().then(resolve, reject),
  });
  return chain;
}

function hasCardinalityShift(params: EngagementProofSupabaseMockParams, table: string, rangeBounds: MockRange | null): boolean {
  return params.cardinalityShiftForTable?.table === table
    && (rangeBounds?.from ?? 0) >= params.cardinalityShiftForTable.fromOffset;
}

function applyMissingPage(
  page: Array<Record<string, unknown>>,
  missingPage: EngagementProofSupabaseMockParams["missingPageForTable"],
  table: string,
  start: number,
): Array<Record<string, unknown>> {
  if (missingPage?.table !== table || start < missingPage.fromOffset) return page;
  return page.slice(0, Math.max(0, Math.floor(page.length / 2)));
}

export function createEngagementProofSupabaseMock(params: EngagementProofSupabaseMockParams) {
  const from = vi.fn((table: string) => createTableQuery(params, table));
  return { supabase: { from } as never, from };
}
