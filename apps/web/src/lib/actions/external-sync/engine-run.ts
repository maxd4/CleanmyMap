import { readFondationMerEvents } from "./fondation-mer-adapter";
import { readJagisEvents } from "./jagis-adapter";
import { processSingleExternalEvent } from "./engine-event";
import type { ExternalActionSyncStore } from "./store";
import type { ExternalActionConnectorResult, ExternalActionSourceId, ExternalActionSubscription, ExternalActionSyncMode, ExternalActionSyncOutcome, ExternalActionSyncRunSummary } from "./types";

type ExternalActionSourceReader = (
  subscription: ExternalActionSubscription,
  now: Date,
) => Promise<ExternalActionConnectorResult>;

export type ExternalActionSyncDeps = {
  store: ExternalActionSyncStore;
  readers?: Partial<Record<ExternalActionSourceId, ExternalActionSourceReader>>;
};

function isMandateActive(subscription: ExternalActionSubscription): boolean {
  return (
    subscription.enabled &&
    !subscription.revokedAt &&
    Boolean(subscription.consentGrantedAt) &&
    Boolean(subscription.ownerUserId.trim()) &&
    subscription.accessMode !== "disabled"
  );
}

const DEFAULT_READERS: Record<ExternalActionSourceId, ExternalActionSourceReader> = {
  jagis_pour_la_nature: async () => readJagisEvents(),
  fondation_de_la_mer: async () => readFondationMerEvents(),
};

type SyncOptions = { mode: ExternalActionSyncMode; organizerDirectoryId?: string; actorUserId?: string; now?: Date };

export async function runExternalActionSync(deps: ExternalActionSyncDeps, options: SyncOptions): Promise<ExternalActionSyncRunSummary> {
  const now = options.now ?? new Date();
  const summary = createRunSummary(options.mode, now);
  const subscriptions = await deps.store.listSubscriptions();
  for (const subscription of selectSubscriptions(subscriptions, options.organizerDirectoryId)) {
    await processSubscription(deps, subscription, options, now, summary);
  }
  return summary;
}

function createRunSummary(mode: ExternalActionSyncMode, now: Date): ExternalActionSyncRunSummary {
  return { mode, executedAt: now.toISOString(), created: 0, createdAndPublished: 0, updated: 0, published: 0,
    pendingReview: 0, unchanged: 0, suppressed: 0, proposals: 0, conflicts: 0, skippedPast: 0,
    disabledSources: 0, errors: 0, outcomes: [] };
}

function selectSubscriptions(subscriptions: ExternalActionSubscription[], organizerDirectoryId?: string): ExternalActionSubscription[] {
  return organizerDirectoryId
    ? subscriptions.filter((subscription) => subscription.organizerDirectoryId === organizerDirectoryId)
    : subscriptions;
}

async function processSubscription(
  deps: ExternalActionSyncDeps, subscription: ExternalActionSubscription, options: SyncOptions, now: Date, summary: ExternalActionSyncRunSummary,
): Promise<void> {
  if (!isMandateActive(subscription)) {
    await recordInactiveSubscription(deps, subscription, summary);
    return;
  }
  const connectorResult = await readSubscriptionEvents(deps, subscription, now, summary);
  if (!connectorResult) return;
  if (connectorResult.status !== "available") {
    await recordTerminalConnectorResult(deps, subscription, connectorResult, summary);
    return;
  }
  await processSubscriptionEvents(deps, subscription, connectorResult, options, now, summary);
  await deps.store.recordRunResult({
    organizerDirectoryId: subscription.organizerDirectoryId, sourceId: subscription.sourceId,
    status: connectorResult.complete && summary.errors === 0 ? "ok" : "partial",
    summary: { complete: connectorResult.complete, eventCount: connectorResult.events.length },
  });
}

async function recordInactiveSubscription(deps: ExternalActionSyncDeps, subscription: ExternalActionSubscription, summary: ExternalActionSyncRunSummary): Promise<void> {
  const reason = subscription.revokedAt ? "mandate_revoked" : !subscription.consentGrantedAt ? "consent_missing" : "operator_authorization_required";
  summary.disabledSources += 1;
  summary.outcomes.push({ status: subscription.revokedAt ? "mandate_revoked" : "source_disabled", source: subscription.sourceId, reason });
  await deps.store.recordRunResult({ organizerDirectoryId: subscription.organizerDirectoryId, sourceId: subscription.sourceId, status: "disabled", summary: { reason } });
}

async function readSubscriptionEvents(
  deps: ExternalActionSyncDeps, subscription: ExternalActionSubscription, now: Date, summary: ExternalActionSyncRunSummary,
): Promise<ExternalActionConnectorResult | null> {
  const reader = deps.readers?.[subscription.sourceId] ?? DEFAULT_READERS[subscription.sourceId];
  try {
    return await reader(subscription, now);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur de lecture source.";
    await recordSourceError(deps, subscription, message, summary);
    return null;
  }
}

async function recordSourceError(deps: ExternalActionSyncDeps, subscription: ExternalActionSubscription, message: string, summary: ExternalActionSyncRunSummary): Promise<void> {
  summary.errors += 1;
  summary.outcomes.push({ status: "error", source: subscription.sourceId, externalId: "*", reason: message });
  await deps.store.recordRunResult({ organizerDirectoryId: subscription.organizerDirectoryId, sourceId: subscription.sourceId, status: "error", summary: {}, error: message });
}

async function recordTerminalConnectorResult(
  deps: ExternalActionSyncDeps, subscription: ExternalActionSubscription, result: ExternalActionConnectorResult, summary: ExternalActionSyncRunSummary,
): Promise<boolean> {
  if (result.status === "available") return false;
  const disabled = result.status === "disabled";
  if (disabled) {
    summary.disabledSources += 1;
    summary.outcomes.push({ status: "source_disabled", source: subscription.sourceId, reason: result.reason });
    await deps.store.recordRunResult({ organizerDirectoryId: subscription.organizerDirectoryId, sourceId: subscription.sourceId, status: "disabled", summary: { reason: result.reason } });
    return true;
  }
  await recordSourceError(deps, subscription, result.reason, summary);
  return true;
}

async function processSubscriptionEvents(
  deps: ExternalActionSyncDeps, subscription: ExternalActionSubscription, connectorResult: Extract<ExternalActionConnectorResult, { status: "available" }>, options: SyncOptions, now: Date, summary: ExternalActionSyncRunSummary,
): Promise<void> {
  for (const event of connectorResult.events) {
    try {
      const outcome = await processSingleExternalEvent({ store: deps.store, subscription, event, mode: options.mode, actorUserId: options.actorUserId, now });
      recordEventOutcome(summary, outcome);
    } catch (error) {
      summary.errors += 1;
      summary.outcomes.push({ status: "error", source: event.source, externalId: event.externalId, reason: error instanceof Error ? error.message : "Erreur de traitement." });
    }
  }
}

function recordEventOutcome(summary: ExternalActionSyncRunSummary, outcome: ExternalActionSyncOutcome): void {
  summary.outcomes.push(outcome);
  switch (outcome.status) {
    case "created": summary.created += 1; break;
    case "created_and_published": summary.createdAndPublished += 1; break;
    case "updated": summary.updated += 1; break;
    case "published": summary.published += 1; break;
    case "created_and_pending_review": summary.created += 1; summary.pendingReview += 1; break;
    case "pending_review": summary.pendingReview += 1; break;
    case "unchanged": summary.unchanged += 1; break;
    case "suppressed": summary.suppressed += 1; break;
    case "incomplete_proposal": summary.proposals += 1; break;
    case "needs_review": summary.conflicts += 1; break;
    case "skipped_past": summary.skippedPast += 1; break;
    case "error": summary.errors += 1; break;
    case "mandate_revoked":
    case "source_disabled": summary.disabledSources += 1; break;
  }
}
