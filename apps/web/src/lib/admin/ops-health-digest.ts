import { env } from "@/lib/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { z } from "zod";

const QUERY_TIMEOUT_MS = 8_000;
const SIGNAL_MEDIA_PENDING_AGE_MS = 24 * 60 * 60 * 1_000;
const CONTACT_REQUEST_STALE_AGE_MS = 48 * 60 * 60 * 1_000;
const PDF_FAILURE_RECENT_AGE_MS = 24 * 60 * 60 * 1_000;
const PDF_RENDERING_LEASE_MS = 90_000;

type CountMetric =
  | { status: "known"; count: number }
  | { status: "unknown"; count: null };
type QueryCountResult = { count: number | null; error: unknown };
const storageSnapshotSchema = z.object({
  generated_at: z.iso.datetime({ offset: true }),
  quota_bytes: z.number().finite().nonnegative(),
  total_bytes: z.number().finite().nonnegative(),
  usage_percent: z.number().finite().nonnegative(),
}).strip();

function unknownCount(): CountMetric {
  return { status: "unknown", count: null };
}

async function readCount(query: PromiseLike<QueryCountResult>): Promise<CountMetric> {
  try {
    const result = await query;
    if (result.error || !Number.isSafeInteger(result.count) || (result.count ?? -1) < 0) {
      return unknownCount();
    }
    return { status: "known", count: result.count as number };
  } catch {
    return unknownCount();
  }
}

function secretPosture(value: string | undefined, minimumLength: number) {
  const normalized = value?.trim() ?? "";
  return {
    configured: normalized.length > 0,
    meetsMinLength: normalized.length >= minimumLength,
  };
}

function querySignal(): AbortSignal {
  return AbortSignal.timeout(QUERY_TIMEOUT_MS);
}

export async function buildOpsHealthDigest(now = new Date()) {
  const supabase = getSupabaseServerClient(true);
  const pendingMediaBefore = new Date(now.getTime() - SIGNAL_MEDIA_PENDING_AGE_MS).toISOString();
  const staleContactBefore = new Date(now.getTime() - CONTACT_REQUEST_STALE_AGE_MS).toISOString();
  const recentPdfFailureAfter = new Date(now.getTime() - PDF_FAILURE_RECENT_AGE_MS).toISOString();
  const stalePdfRenderingBefore = new Date(now.getTime() - PDF_RENDERING_LEASE_MS).toISOString();

  const [actionsWithoutRegion, preActionsWithoutStart, mediaPendingOver24Hours,
    pdfFailedRecent, pdfRenderingStale, contactQueuedOver48Hours,
    contactFailedOver48Hours, storageSnapshot] = await Promise.all([
    readCount(supabase.from("actions").select("id", { count: "exact", head: true })
      .is("region_code", null).abortSignal(querySignal())),
    readCount(supabase.from("actions").select("id", { count: "exact", head: true })
      .eq("action_phase", "pre_action").is("event_start_at", null).abortSignal(querySignal())),
    readCount(supabase.from("signalement_media").select("id", { count: "exact", head: true })
      .eq("upload_state", "pending").lt("created_at", pendingMediaBefore).abortSignal(querySignal())),
    readCount(supabase.from("report_generation_pdf_artifacts").select("id", { count: "exact", head: true })
      .eq("status", "failed").gte("updated_at", recentPdfFailureAfter).abortSignal(querySignal())),
    readCount(supabase.from("report_generation_pdf_artifacts").select("id", { count: "exact", head: true })
      .eq("status", "rendering").lt("updated_at", stalePdfRenderingBefore).abortSignal(querySignal())),
    readCount(supabase.from("contact_requests").select("id", { count: "exact", head: true })
      .eq("status", "queued").lt("created_at", staleContactBefore).abortSignal(querySignal())),
    readCount(supabase.from("contact_requests").select("id", { count: "exact", head: true })
      .eq("status", "failed").lt("created_at", staleContactBefore).abortSignal(querySignal())),
    readStorageQuotaSnapshot(supabase),
  ]);

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    trustBoundary: "UNTRUSTED_READ_ONLY_AGGREGATES",
    operations: {
      crons: { status: "unknown", reason: "NO_CANONICAL_EXECUTION_LEDGER" },
      notifications: {
        queuedOver48Hours: contactQueuedOver48Hours,
        failedOver48Hours: contactFailedOver48Hours,
      },
      reportPdf: { failedRecent: pdfFailedRecent, renderingStale: pdfRenderingStale },
      storageQuota: storageSnapshot,
    },
    dataIntegrity: {
      actionsWithoutRegion: actionsWithoutRegion,
      preActionsWithoutEventStart: preActionsWithoutStart,
      signalementMediaPendingOver24Hours: mediaPendingOver24Hours,
      reportPdfArtifacts: { failedRecent: pdfFailedRecent, renderingStale: pdfRenderingStale },
      contactRequests: {
        queuedOver48Hours: contactQueuedOver48Hours,
        failedOver48Hours: contactFailedOver48Hours,
      },
    },
    securityPosture: {
      SENTRY_WEBHOOK_SECRET: secretPosture(env.SENTRY_WEBHOOK_SECRET, 1),
      UPTIMEROBOT_WEBHOOK_SECRET: secretPosture(env.UPTIMEROBOT_WEBHOOK_SECRET, 1),
      TRIAGE_AGENT_READ_TOKEN: secretPosture(env.TRIAGE_AGENT_READ_TOKEN, 32),
      CRON_SECRET: secretPosture(env.CRON_SECRET, 16),
    },
  } as const;
}

async function readStorageQuotaSnapshot(supabase: ReturnType<typeof getSupabaseServerClient>) {
  try {
    const result = await supabase.from("supabase_storage_usage_snapshots")
      .select("generated_at, quota_bytes, total_bytes, usage_percent")
      .order("snapshot_month", { ascending: false })
      .limit(1)
      .abortSignal(querySignal());
    const parsedRow = storageSnapshotSchema.safeParse(result.data?.[0]);
    if (result.error || !parsedRow.success) {
      return { status: "unknown", usagePercent: null, remainingBytes: null, snapshotAt: null } as const;
    }
    const row = parsedRow.data;
    return {
      status: "known",
      usagePercent: row.usage_percent,
      remainingBytes: Math.max(0, row.quota_bytes - row.total_bytes),
      snapshotAt: row.generated_at,
    } as const;
  } catch {
    return { status: "unknown", usagePercent: null, remainingBytes: null, snapshotAt: null } as const;
  }
}
