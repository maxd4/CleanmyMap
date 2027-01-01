import {
  generateAndPersistPublicImpactSnapshot,
  getImpactSnapshotMonthDate,
  loadLatestPublicImpactSnapshot,
  isCurrentPublicImpactSnapshot,
  PUBLIC_IMPACT_SNAPSHOT_KEY,
  PUBLIC_IMPACT_SNAPSHOT_VERSION,
} from "@/lib/impact/public-impact-snapshot";
import { POLLUTION_SCORE_REFERENCE_FORMULA_VERSION } from "@/lib/impact/scientific-projection-versions";
import {
  loadGovernanceMonthlyReport,
} from "@/lib/governance/governance-monthly-report-store";
import {
  GOVERNANCE_MONTHLY_JOB_VERSION,
  runGovernanceMonthlyJob,
} from "./governance-monthly-job";
import {
  PLATFORM_USAGE_JOB_VERSION,
  PLATFORM_USAGE_SNAPSHOT_KEY,
  runPlatformUsageJob,
} from "./platform-usage-job";
import {
  MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY,
  MAP_POLLUTION_REFERENCES_VERSION,
  runPollutionScoreReferencesJob,
} from "@/lib/actions/pollution/pollution-score-reference-snapshot";
import { runActionRemindersJob } from "./action-reminders-job";
import { runActionRetentionJob } from "./action-retention-job";
import { runContactRetentionJob } from "./contact-retention-job";
import { runVolunteerProposalRetentionJob } from "./volunteer-proposal-retention-job";
import { runNewsletterSubscriptionRetentionJob } from "./newsletter-subscription-retention-job";
import { readLatestPublicSurfaceSnapshot } from "@/lib/public-surface-snapshots";
import { getUtcDayStart, getUtcMonthStart, getUtcWeekStart } from "./periodic-job-calendar";
import { runTerritorialLegendDailyReconciliation } from "@/lib/gamification/territorial-legends/daily-reconciliation-job";
import {
  ACTION_COLLECTION_CONTEXT_REFERENCES_SNAPSHOT_KEY,
  ACTION_COLLECTION_CONTEXT_REFERENCES_SNAPSHOT_VERSION,
  normalizeActionCollectionContextReferenceSnapshotPayload,
} from "@/lib/actions/action-collection-reference-averages";
import { runActionCollectionContextReferenceJob } from "./action-collection-context-reference-job";
import { runExternalActionSyncMaintenanceJob } from "./external-action-sync-job";
import { runProfileHandleRetentionJob } from "./profile-handle-retention-job";

export const MAINTENANCE_JOB_IDS = [
  "territorial-legends",
  "action-reminders",
  "action-retention",
  "contact-retention",
  "volunteer-proposal-retention",
  "newsletter-subscription-retention",
  "profile-handle-retention",
  "external-action-sync",
  "impact-terrain",
  "platform-usage",
  "map-pollution-references",
  "action-collection-context-references",
  "governance-report",
] as const;

type MaintenanceJobId = (typeof MAINTENANCE_JOB_IDS)[number];
type MaintenanceJobCadence = "daily" | "weekly" | "monthly";
type MaintenanceJobStatus = "executed" | "skipped" | "failed";
type MaintenanceJobSkipReason =
  | "reused"
  | "not_due"
  | "dependency_unavailable"
  | "insufficient_data"
  | "dry_run_only";

type MaintenanceJobOutcome = {
  job: MaintenanceJobId;
  cadence: MaintenanceJobCadence;
  period: string;
  status: MaintenanceJobStatus;
  reason?: MaintenanceJobSkipReason;
  error?: "Échec du job.";
};

export type MaintenanceDispatchResult = {
  status: "ok" | "degraded";
  generatedAt: string;
  jobs: MaintenanceJobOutcome[];
};

export type MaintenanceJobDefinition = {
  id: MaintenanceJobId;
  cadence: MaintenanceJobCadence;
  getPeriod: (now: Date) => string;
  isProduced: (period: string) => Promise<boolean>;
  run: (now: Date) => Promise<unknown>;
};

function deferredReason(value: unknown): MaintenanceJobSkipReason | null {
  if (!value || typeof value !== "object") return null;
  const result = value as { status?: unknown; reason?: unknown };
  if (result.status === "dry_run") return "dry_run_only";
  if (result.status !== "deferred") return null;
  if (result.reason !== "dependency_unavailable" && result.reason !== "insufficient_data") {
    throw new Error("Maintenance job returned an invalid deferred reason.");
  }
  return result.reason;
}

function isPeriodDue(now: Date, period: string): boolean {
  return new Date(`${period}T00:00:00.000Z`).getTime() <= now.getTime();
}

async function hasImpactSnapshot(period: string): Promise<boolean> {
  const snapshot = await loadLatestPublicImpactSnapshot();
  return Boolean(
    snapshot &&
      snapshot.snapshotKey === PUBLIC_IMPACT_SNAPSHOT_KEY &&
      snapshot.snapshotDate === period &&
      snapshot.version === PUBLIC_IMPACT_SNAPSHOT_VERSION &&
      isCurrentPublicImpactSnapshot(snapshot, new Date(`${period}T12:00:00.000Z`)),
  );
}

async function hasWeeklySnapshot(
  snapshotKey: string,
  version: string,
  period: string,
): Promise<boolean> {
  const snapshot = await readLatestPublicSurfaceSnapshot(snapshotKey);
  return isWeeklySnapshotProduced(snapshot, version, period);
}

type WeeklySnapshotIdentity = {
  snapshotDate: string;
  version: string;
  payload?: unknown;
};

export function isWeeklySnapshotProduced(
  snapshot: WeeklySnapshotIdentity | null | undefined,
  version: string,
  period: string,
  expectedFormulaVersion?: string,
): boolean {
  return Boolean(
    snapshot &&
      snapshot.snapshotDate === period &&
      snapshot.version === version
  ) &&
    (expectedFormulaVersion === undefined ||
      (snapshot?.payload !== null &&
        typeof snapshot?.payload === "object" &&
        (snapshot.payload as { formulaVersion?: unknown }).formulaVersion ===
          expectedFormulaVersion));
}

async function hasMapPollutionReferenceSnapshot(period: string): Promise<boolean> {
  const snapshot = await readLatestPublicSurfaceSnapshot<WeeklySnapshotIdentity>(
    MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY,
  );
  return isWeeklySnapshotProduced(
    snapshot,
    MAP_POLLUTION_REFERENCES_VERSION,
    period,
    POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
  );
}

async function hasGovernanceReport(period: string): Promise<boolean> {
  const report = await loadGovernanceMonthlyReport(period);
  return Boolean(report && report.version === GOVERNANCE_MONTHLY_JOB_VERSION);
}

async function hasActionCollectionContextReferenceSnapshot(period: string): Promise<boolean> {
  const snapshot = await readLatestPublicSurfaceSnapshot(
    ACTION_COLLECTION_CONTEXT_REFERENCES_SNAPSHOT_KEY,
  );
  const payload = normalizeActionCollectionContextReferenceSnapshotPayload(snapshot?.payload);
  return Boolean(
    snapshot &&
      snapshot.snapshotDate === period &&
      snapshot.version === ACTION_COLLECTION_CONTEXT_REFERENCES_SNAPSHOT_VERSION &&
      payload &&
      Object.values(payload.references).some((reference) =>
        (reference.waste.value !== null && reference.waste.sourceCount >= 2) ||
        (reference.butts.value !== null && reference.butts.sourceCount >= 2),
      ),
  );
}

export const MAINTENANCE_JOB_REGISTRY: readonly MaintenanceJobDefinition[] = [
  {
    id: "territorial-legends",
    cadence: "daily",
    getPeriod: (now) => new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now),
    // A failed or interrupted run must be retried. The RPC is the idempotent
    // daily gate; a period marker would hide an incomplete holder projection.
    isProduced: async () => false,
    run: async (now) => runTerritorialLegendDailyReconciliation({ now }),
  },
  {
    id: "action-reminders",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    // Reminder delivery is keyed by confirmed user/action registration in the
    // database. A daily retry is intentional: a new confirmation on J-1 must
    // still receive its one reminder, while the unique event key prevents
    // duplicates and date-change re-emission.
    isProduced: async () => false,
    run: async (now) => runActionRemindersJob({ now }),
  },
  {
    id: "action-retention",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    // The RPC performs a dry-run inventory and then revalidates that explicit
    // candidate list before each physical deletion. Retry is intentional.
    isProduced: async () => false,
    run: async (now) => runActionRetentionJob({ now }),
  },
  {
    id: "contact-retention",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    isProduced: async () => false,
    // The production scheduler only inventories until a reviewed SQL RPC is deployed.
    run: async (now) => runContactRetentionJob({ now, dryRun: true }),
  },
  {
    id: "volunteer-proposal-retention",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    isProduced: async () => false,
    // The production scheduler only inventories until a reviewed SQL RPC is deployed.
    run: async (now) => runVolunteerProposalRetentionJob({ now, dryRun: true }),
  },
  {
    id: "newsletter-subscription-retention",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    isProduced: async () => false,
    // The deployed schema has no unsubscribe timestamp or reviewed purge RPC.
    run: async (now) => runNewsletterSubscriptionRetentionJob({ now, dryRun: true }),
  },
  {
    id: "profile-handle-retention",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    isProduced: async () => false,
    run: async (now) => runProfileHandleRetentionJob({ now }),
  },
  {
    id: "external-action-sync",
    cadence: "daily",
    getPeriod: getUtcDayStart,
    // Cron only prepares unpublished pre-actions (never auto-publishes);
    // each daily run checks active mandates and records per-source checkpoints.
    isProduced: async () => false,
    run: async (now) => runExternalActionSyncMaintenanceJob({ now }),
  },
  {
    id: "impact-terrain",
    cadence: "monthly",
    getPeriod: (now) => getImpactSnapshotMonthDate(now.toISOString()),
    isProduced: hasImpactSnapshot,
    run: async (now) => generateAndPersistPublicImpactSnapshot({ now }),
  },
  {
    id: "platform-usage",
    cadence: "weekly",
    getPeriod: getUtcWeekStart,
    isProduced: (period) =>
      hasWeeklySnapshot(PLATFORM_USAGE_SNAPSHOT_KEY, PLATFORM_USAGE_JOB_VERSION, period),
    run: async (now) => runPlatformUsageJob({ now }),
  },
  {
    id: "map-pollution-references",
    cadence: "weekly",
    getPeriod: getUtcWeekStart,
    isProduced: hasMapPollutionReferenceSnapshot,
    run: async (now) => runPollutionScoreReferencesJob({ now }),
  },
  {
    id: "action-collection-context-references",
    cadence: "monthly",
    getPeriod: getUtcMonthStart,
    isProduced: hasActionCollectionContextReferenceSnapshot,
    run: async (now) => runActionCollectionContextReferenceJob({ now }),
  },
  {
    id: "governance-report",
    cadence: "monthly",
    getPeriod: getUtcMonthStart,
    isProduced: hasGovernanceReport,
    run: async (now) => runGovernanceMonthlyJob({ now }),
  },
];

export async function runMaintenanceJobs(params: {
  now?: Date;
  jobs?: readonly MaintenanceJobDefinition[];
} = {}): Promise<MaintenanceDispatchResult> {
  const now = params.now ?? new Date();
  const generatedAt = now.toISOString();
  const jobs = params.jobs ?? MAINTENANCE_JOB_REGISTRY;
  const outcomes: MaintenanceJobOutcome[] = [];

  for (const job of jobs) {
    const period = job.getPeriod(now);

    try {
      if (!isPeriodDue(now, period)) {
        outcomes.push({
          job: job.id,
          cadence: job.cadence,
          period,
          status: "skipped",
          reason: "not_due",
        });
        continue;
      }

      if (await job.isProduced(period)) {
        outcomes.push({
          job: job.id,
          cadence: job.cadence,
          period,
          status: "skipped",
          reason: "reused",
        });
        continue;
      }

      const result = await job.run(now);
      const deferred = deferredReason(result);
      outcomes.push({
        job: job.id,
        cadence: job.cadence,
        period,
        status: deferred ? "skipped" : "executed",
        ...(deferred ? { reason: deferred } : {}),
      });
    } catch (error) {
      console.error(
        `[cron/maintenance] ${job.id} failed for ${period}.`,
        error instanceof Error ? error.message : "Unknown failure",
      );
      outcomes.push({
        job: job.id,
        cadence: job.cadence,
        period,
        status: "failed",
        error: "Échec du job.",
      });
    }
  }

  return {
    status: outcomes.some((outcome) => outcome.status === "failed")
      ? "degraded"
      : "ok",
    generatedAt,
    jobs: outcomes,
  };
}
