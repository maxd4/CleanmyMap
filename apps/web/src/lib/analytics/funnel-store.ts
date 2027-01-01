/**
 * Collecte et stockage des étapes du tunnel de conversion (Funnel).
 * PERMANENCE : Ces données sont stockées dans Supabase (table `funnel_events`) en production.
 * FALLBACK : Fichier JSON local en développement uniquement.
 */
import { join } from "node:path";
import {
  allowLocalFileStoreFallback,
  assertPersistenceAvailable,
  canUseSupabaseServerPersistence,
  getRecentTimeWindow,
  prependBoundedRecord,
} from "@/lib/persistence/runtime-store";
import {
  readLocalRecordStore,
  writeLocalRecordStore,
  type LocalRecordStorePayload,
} from "@/lib/persistence/local-record-store";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { isSafeAnalyticsSessionId } from "@/lib/analytics/sanitize-analytics-payload";

export type FunnelStep = "view_new" | "page_view" | "start_form" | "submit_success";
export type FunnelMode = "quick" | "complete";

export type FunnelEvent = {
  at: string;
  sessionId: string;
  userId: string | null;
  step: FunnelStep;
  mode: FunnelMode;
  meta?: Record<string, unknown>;
};

type FunnelStore = LocalRecordStorePayload<FunnelEvent>;

const FILE_PATH = join(process.cwd(), "data", "local-db", "funnel_events.json");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

type FunnelPersistenceRow = {
  at: string;
  session_id: string;
  user_id: string | null;
  step: FunnelStep;
  mode: FunnelMode;
  meta: Record<string, unknown> | null;
};

const FUNNEL_EVENTS_PAGE_SIZE = 1000;

function isFunnelPersistenceRow(value: unknown): value is FunnelPersistenceRow {
  if (!isRecord(value) || typeof value.at !== "string" || typeof value.session_id !== "string" || (value.user_id !== null && typeof value.user_id !== "string") || !isSafeAnalyticsSessionId(value.session_id)) return false;
  return (value.step === "view_new" || value.step === "page_view" || value.step === "start_form" || value.step === "submit_success") && (value.mode === "quick" || value.mode === "complete") && (value.meta === null || isRecord(value.meta));
}

function isMissingFunnelEventsTable(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = isRecord(error) ? error : {};
  const code = typeof record.code === "string" ? record.code : "";
  const message = typeof record.message === "string" ? record.message : "";
  const details = typeof record.details === "string" ? record.details : "";
  const haystack = `${code} ${message} ${details}`.toLowerCase();

  return (
    haystack.includes("could not find the table 'public.funnel_events'") ||
    haystack.includes("funnel_events") && haystack.includes("schema cache") ||
    haystack.includes("42p01") ||
    haystack.includes("pgrst205")
  );
}

function shouldFallbackToLocalStoreForFunnelEvents(error: unknown): boolean {
  if (process.env.NODE_ENV !== "production") {
    return isMissingFunnelEventsTable(error) || allowLocalFileStoreFallback();
  }

  return allowLocalFileStoreFallback();
}

async function readStore(): Promise<FunnelStore> {
  return readLocalRecordStore(FILE_PATH, normalizeFunnelEvent);
}

async function writeStore(store: FunnelStore): Promise<void> {
  await writeLocalRecordStore(FILE_PATH, store.records);
}

function normalizeFunnelEvent(record: Record<string, unknown>): FunnelEvent | null {
  const step = record.step;
  const mode = record.mode;
  const userId = record.userId;
  if (
    typeof record.at !== "string" ||
    !isSafeAnalyticsSessionId(record.sessionId) ||
    (userId !== null && typeof userId !== "string") ||
    (step !== "view_new" && step !== "page_view" && step !== "start_form" && step !== "submit_success") ||
    (mode !== "quick" && mode !== "complete")
  ) {
    return null;
  }

  if (record.meta !== undefined && (!isRecord(record.meta))) {
    return null;
  }

  return {
    at: record.at,
    sessionId: record.sessionId,
    userId: userId ?? null,
    step,
    mode,
    ...(record.meta ? { meta: record.meta } : {}),
  };
}

function throwIfFunnelPersistenceCannotFallback(error: unknown): void {
  if (!shouldFallbackToLocalStoreForFunnelEvents(error)) {
    throw error;
  }
}

function isFunnelEventInWindow(
  entry: { at: string; session_id: string },
  floor: number,
  nowMs: number,
): boolean {
  if (!isSafeAnalyticsSessionId(entry.session_id)) return false;
  const ms = new Date(entry.at).getTime();
  return Number.isFinite(ms) && ms >= floor && ms <= nowMs;
}

export async function appendFunnelEvent(event: FunnelEvent): Promise<void> {
  if (!isSafeAnalyticsSessionId(event.sessionId)) {
    throw new Error("Invalid analytics session id");
  }

  assertPersistenceAvailable("funnel_events");

  if (canUseSupabaseServerPersistence()) {
    try {
      const supabase = getSupabaseServerClient(true);
      const result = await supabase.from("funnel_events").insert({
        at: event.at,
        session_id: event.sessionId,
        user_id: event.userId,
        step: event.step,
        mode: event.mode,
        meta: event.meta ?? {},
      });
      if (!result.error) {
        return;
      }
      if (!shouldFallbackToLocalStoreForFunnelEvents(result.error)) {
        throw new Error(result.error.message);
      }
    } catch (error) {
      throwIfFunnelPersistenceCannotFallback(error);
    }
  }

  const store = await readStore();
  const records = prependBoundedRecord(event, store.records, 12000);
  await writeStore({ updatedAt: new Date().toISOString(), records });
}

export async function listFunnelEvents(
  periodDays: number,
): Promise<FunnelEvent[]> {
  assertPersistenceAvailable("funnel_events");

  const { nowMs, floor, floorIso } = getRecentTimeWindow(periodDays);
  const nowIso = new Date(nowMs).toISOString();

  if (canUseSupabaseServerPersistence()) {
    try {
      const supabase = getSupabaseServerClient(true);
      const rows: unknown[] = [];
      let offset = 0;

      while (true) {
        const result = await supabase
          .from("funnel_events")
          .select("at, session_id, user_id, step, mode, meta")
          .gte("at", floorIso)
          .lte("at", nowIso)
          .order("at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + FUNNEL_EVENTS_PAGE_SIZE - 1);

        if (result.error) {
          if (!shouldFallbackToLocalStoreForFunnelEvents(result.error)) {
            throw new Error(result.error.message);
          }
          break;
        }

        const page = Array.isArray(result.data) ? result.data : [];
        rows.push(...page);
        if (page.length < FUNNEL_EVENTS_PAGE_SIZE) {
          return rows
            .filter(isFunnelPersistenceRow)
            .filter((entry) => isFunnelEventInWindow(entry, floor, nowMs))
            .map((entry) => ({
            at: entry.at,
            sessionId: entry.session_id,
            userId: entry.user_id,
            step: entry.step,
            mode: entry.mode,
            ...(entry.meta && isRecord(entry.meta) ? { meta: entry.meta } : {}),
            }));
        }

        offset += FUNNEL_EVENTS_PAGE_SIZE;
      }
    } catch (error) {
      throwIfFunnelPersistenceCannotFallback(error);
    }
  }

  const store = await readStore();
  return store.records.filter((entry) => {
    const ms = new Date(entry.at).getTime();
    return Number.isFinite(ms) && ms >= floor && ms <= nowMs;
  });
}
