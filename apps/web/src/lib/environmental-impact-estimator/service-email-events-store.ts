import { join } from "node:path";
import {
  allowLocalFileStoreFallback,
  canUseSupabaseServerPersistence,
  prependBoundedRecord,
} from "@/lib/persistence/runtime-store";
import {
  readLocalRecordStore,
  writeLocalRecordStore,
  type LocalRecordStorePayload,
} from "@/lib/persistence/local-record-store";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ServiceEmailEventStatus =
  | "sent"
  | "mocked"
  | "missing_config"
  | "error";

export type EmailQuotaReservation = {
  idempotencyKey: string;
  recipientCount: number;
};

export type EmailQuotaReservationResult =
  | { status: "reserved" }
  | { status: "already_confirmed"; messageId: string | null }
  | { status: "rejected" }
  | { status: "in_progress" }
  | { status: "quota_exceeded"; remaining: number };

export type ServiceEmailEvent = {
  at: string;
  provider: "resend" | "mock";
  actorUserId: string | null;
  recipientCount: number;
  subject: string;
  status: ServiceEmailEventStatus;
  messageId: string | null;
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
};

function filterServiceEmailEventsForActorSince(
  records: readonly ServiceEmailEvent[],
  params: { actorUserId: string; sinceIso: string; statuses: ServiceEmailEventStatus[] },
): ServiceEmailEvent[] {
  const sinceMs = new Date(params.sinceIso).getTime();
  return records.filter((entry) => {
    const eventMs = new Date(entry.at).getTime();
    return (
      entry.actorUserId === params.actorUserId &&
      params.statuses.includes(entry.status) &&
      Number.isFinite(eventMs) &&
      eventMs >= sinceMs
    );
  });
}

async function readServiceEmailCountFromSupabase(
  load: (supabase: ReturnType<typeof getSupabaseServerClient>) => Promise<number | null>,
): Promise<number | null> {
  if (!canUseSupabaseServerPersistence()) return null;
  try {
    const value = await load(getSupabaseServerClient(true));
    if (value !== null) return value;
    return allowLocalFileStoreFallback() ? null : 0;
  } catch {
    return allowLocalFileStoreFallback() ? null : 0;
  }
}

async function countServiceEmailRecords(
  params: { actorUserId: string; sinceIso: string; statuses?: ServiceEmailEventStatus[] },
  load: (
    supabase: ReturnType<typeof getSupabaseServerClient>,
    statuses: ServiceEmailEventStatus[],
  ) => Promise<number | null>,
  fromLocal: (
    records: readonly ServiceEmailEvent[],
    params: { actorUserId: string; sinceIso: string; statuses: ServiceEmailEventStatus[] },
  ) => number,
): Promise<number> {
  const statuses = params.statuses ?? ["sent"];
  const supabaseCount = await readServiceEmailCountFromSupabase((supabase) =>
    load(supabase, statuses),
  );
  if (supabaseCount !== null) return supabaseCount;
  const store = await readStore();
  return fromLocal(store.records, { ...params, statuses });
}

type ServiceEmailStore = LocalRecordStorePayload<ServiceEmailEvent>;

const FILE_PATH = join(process.cwd(), "data", "local-db", "service_email_events.json");

async function readStore(): Promise<ServiceEmailStore> {
  return readLocalRecordStore(FILE_PATH, normalizeServiceEmailEvent);
}

async function writeStore(store: ServiceEmailStore): Promise<void> {
  await writeLocalRecordStore(FILE_PATH, store.records);
}

function normalizeServiceEmailEvent(
  record: Record<string, unknown>,
): ServiceEmailEvent | null {
  const provider = record.provider;
  const status = record.status;
  const actorUserId = record.actorUserId;
  const messageId = record.messageId;
  if (
    typeof record.at !== "string" ||
    (provider !== "resend" && provider !== "mock") ||
    (actorUserId !== null && typeof actorUserId !== "string") ||
    typeof record.recipientCount !== "number" ||
    !Number.isFinite(record.recipientCount) ||
    typeof record.subject !== "string" ||
    (status !== "sent" && status !== "mocked" && status !== "missing_config" && status !== "error") ||
    (messageId !== null && typeof messageId !== "string")
  ) {
    return null;
  }

  if (
    record.meta !== undefined &&
    (!record.meta || typeof record.meta !== "object" || Array.isArray(record.meta))
  ) {
    return null;
  }

  return record as unknown as ServiceEmailEvent;
}

export async function appendServiceEmailEvent(event: ServiceEmailEvent): Promise<void> {
  if (canUseSupabaseServerPersistence()) {
    try {
      const supabase = getSupabaseServerClient(true);
      const result = await supabase.from("service_email_events").insert({
        created_at: event.at,
        provider: event.provider,
        actor_user_id: event.actorUserId,
        recipient_count: event.recipientCount,
        subject: event.subject,
        status: event.status,
        message_id: event.messageId,
        idempotency_key: event.idempotencyKey ?? null,
        meta: event.meta ?? {},
      });
      if (!result.error) {
        return;
      }
      if (!allowLocalFileStoreFallback()) {
        return;
      }
    } catch {
      if (!allowLocalFileStoreFallback()) {
        return;
      }
    }
  }

  const store = await readStore();
  const records = prependBoundedRecord(event, store.records, 12000);
  await writeStore({ updatedAt: new Date().toISOString(), records });
}

export async function countServiceEmailEventsForActorSince(params: {
  actorUserId: string;
  sinceIso: string;
  statuses?: ServiceEmailEventStatus[];
}): Promise<number> {
  return countServiceEmailRecords(params, async (supabase, statuses) => {
      const result = await supabase
        .from("service_email_events")
        .select("created_at", { count: "exact", head: true })
        .eq("actor_user_id", params.actorUserId)
        .gte("created_at", params.sinceIso)
        .in("status", statuses);

      if (!result.error) {
        return Number(result.count ?? 0);
      }
      return null;
    }, (records, filterParams) =>
      filterServiceEmailEventsForActorSince(records, filterParams).length,
  );
}

export async function countServiceEmailRecipientsForActorSince(params: {
  actorUserId: string;
  sinceIso: string;
  statuses?: ServiceEmailEventStatus[];
}): Promise<number> {
  return countServiceEmailRecords(params, async (supabase, statuses) => {
      const result = await supabase.rpc("sum_service_email_recipients_for_actor_since", {
        p_actor_user_id: params.actorUserId,
        p_since: params.sinceIso,
        p_statuses: statuses,
      });

      if (!result.error) {
        const recipients = Number(result.data ?? 0);
        return Number.isFinite(recipients) ? recipients : 0;
      }
      return null;
    }, (records, filterParams) =>
      filterServiceEmailEventsForActorSince(records, filterParams)
        .reduce((total, entry) => total + (Number.isFinite(entry.recipientCount) ? entry.recipientCount : 0), 0),
  );
}

export async function reserveServiceEmailRecipients(params: {
  actorUserId: string;
  reservation: EmailQuotaReservation;
  limit: number;
}): Promise<EmailQuotaReservationResult> {
  if (!canUseSupabaseServerPersistence()) {
    throw new Error("Atomic email quota reservations require Supabase persistence.");
  }
  const { data, error } = await getSupabaseServerClient(true).rpc(
    "reserve_service_email_recipients",
    {
      p_actor_user_id: params.actorUserId,
      p_idempotency_key: params.reservation.idempotencyKey,
      p_recipient_count: params.reservation.recipientCount,
      p_daily_limit: params.limit,
    },
  );
  if (error) throw new Error("Atomic email quota reservation failed.");
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") throw new Error("Invalid email quota reservation response.");
  const result = row as Record<string, unknown>;
  if (result.status === "reserved") return { status: "reserved" };
  if (result.status === "already_confirmed") {
    return { status: "already_confirmed", messageId: typeof result.message_id === "string" ? result.message_id : null };
  }
  if (result.status === "rejected") return { status: "rejected" };
  if (result.status === "in_progress") return { status: "in_progress" };
  if (result.status === "quota_exceeded") {
    return { status: "quota_exceeded", remaining: Number(result.remaining ?? 0) };
  }
  throw new Error("Unknown email quota reservation response.");
}

export async function finishServiceEmailReservation(params: {
  actorUserId: string;
  idempotencyKey: string;
  status: "confirmed" | "rejected" | "uncertain";
  messageId?: string | null;
}): Promise<void> {
  if (!canUseSupabaseServerPersistence()) {
    throw new Error("Email quota reconciliation requires Supabase persistence.");
  }
  const { error } = await getSupabaseServerClient(true).rpc("finish_service_email_reservation", {
    p_actor_user_id: params.actorUserId,
    p_idempotency_key: params.idempotencyKey,
    p_status: params.status,
    p_message_id: params.messageId ?? null,
  });
  if (error) throw new Error("Email quota reservation reconciliation failed.");
}
