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

export function createEngagementProofSupabaseMock(params: {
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
}) {
  const from = vi.fn((table: string) => {
    const filters: Array<{ op: "eq" | "in"; col: string; val: unknown }> = [];
    let orderBy: { col: string; ascending: boolean } | null = null;
    let rangeBounds: { from: number; to: number } | null = null;
    let limitCount: number | null = null;
    let includeCount = false;

    const execute = async () => {
      if (params.failTable === table) {
        return { data: null, count: null, error: { message: params.failMessage ?? `${table} unavailable` } };
      }
      const rawRows =
        ((params as Record<string, unknown[]>)[table] as Array<Record<string, unknown>>) ?? [];
      const filtered = rawRows.filter((row) =>
        filters.every((filter) => {
          if (filter.op === "eq") return row[filter.col] === filter.val;
          if (filter.op === "in" && Array.isArray(filter.val)) {
            return filter.val.includes(row[filter.col]);
          }
          return true;
        }),
      );
      const sorted = orderBy
        ? [...filtered].sort((left, right) => {
            const leftVal = String(left[orderBy!.col] ?? "");
            const rightVal = String(right[orderBy!.col] ?? "");
            return orderBy!.ascending
              ? leftVal.localeCompare(rightVal)
              : rightVal.localeCompare(leftVal);
          })
        : filtered;

      let effectiveCount: number | null = includeCount ? sorted.length : null;
      if (effectiveCount !== null && params.omitCountForTable === table) {
        effectiveCount = null;
      }
      if (
        effectiveCount !== null &&
        params.cardinalityShiftForTable?.table === table &&
        (rangeBounds?.from ?? 0) >= params.cardinalityShiftForTable.fromOffset
      ) {
        effectiveCount += params.cardinalityShiftForTable.delta;
      }

      const start = rangeBounds ? rangeBounds.from : 0;
      const requestedEnd = rangeBounds
        ? rangeBounds.to + 1
        : limitCount !== null
          ? limitCount
          : sorted.length;
      const cappedEnd = Math.min(requestedEnd, start + SUPABASE_MAX_ROWS);
      let page = sorted.slice(start, cappedEnd);

      if (
        params.missingPageForTable?.table === table &&
        start >= params.missingPageForTable.fromOffset
      ) {
        page = page.slice(0, Math.max(0, Math.floor(page.length / 2)));
      }

      return { data: page, count: effectiveCount, error: null };
    };

    const chain: Record<string, unknown> = {
      select: vi.fn((_cols?: string, options?: { count?: string }) => {
        if (options?.count === "exact") {
          includeCount = true;
        }
        return chain;
      }),
      eq: vi.fn((col: string, val: unknown) => {
        filters.push({ op: "eq", col, val });
        return chain;
      }),
      in: vi.fn((col: string, val: unknown) => {
        filters.push({ op: "in", col, val });
        return chain;
      }),
      order: vi.fn((col: string, opts?: { ascending?: boolean }) => {
        orderBy = { col, ascending: opts?.ascending !== false };
        return chain;
      }),
      range: vi.fn((fromIndex: number, toIndex: number) => {
        rangeBounds = { from: fromIndex, to: toIndex };
        return chain;
      }),
      limit: vi.fn((n: number) => {
        limitCount = n;
        return chain;
      }),
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => execute().then(resolve, reject),
    };
    return chain;
  });

  return { supabase: { from } as never, from };
}
