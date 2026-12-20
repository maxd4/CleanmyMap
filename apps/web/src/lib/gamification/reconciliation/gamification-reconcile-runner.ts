import { createHash } from "node:crypto";
import type { GamificationReconciliationPlan } from "./gamification-reconciliation-plan";
import type { GamificationReconciliationReceipt } from "./gamification-reconciliation-receipt";

type GamificationReconcileMode = "dry-run" | "apply";
type GamificationReconcileTarget = "user" | "all";

export type GamificationReconcileArgs = {
  mode: GamificationReconcileMode;
  target: GamificationReconcileTarget;
  scientificImpact: boolean;
  anonymize: boolean;
  rebuildV3: boolean;
  userId?: string;
  batchSize: number;
  resumePath?: string;
  runId?: string;
  approval?: string;
  backupRun?: string;
  approvedReport?: string;
  reportSha256?: string;
  confirmGlobalRebuild: boolean;
};

export type GamificationReconcileAggregate = {
  accountsInspected: number;
  accountsModified: number;
  xpAddedTotal: number;
  xpRemovedTotal: number;
  eventsAdded: number;
  eventsUpdated: number;
  eventsRemoved: number;
  badgesAdded: number;
  badgesRemoved: number;
  milestonesAdded: number;
  milestonesRemoved: number;
  errors: Array<{ userId: string; message: string }>;
  v3Expected?: { xp: number; levels: Record<string, number>; badges: number; grades: number; protectedRows: number };
};

type PlanSummary = Pick<GamificationReconciliationPlan,
  "userId" | "rulesVersionBefore" | "rulesVersionAfter" | "rulesRevisionBefore" |
  "rulesRevisionAfter" | "xpBefore" | "xpExpected" | "xpDelta" | "badgesAdded" |
  "badgesRemoved" | "milestonesAdded" | "milestonesRemoved" | "scientificImpact" | "v3Projection"
> & {
  eventsToAdd: { length: number };
  eventsToUpdate: { length: number };
  eventsToRemove: { length: number };
};

type PendingUser = {
  userId: string;
  summary: PlanSummary;
  before: string;
  after: string;
  receipt?: GamificationReconciliationReceipt;
};

type GamificationReconcileCheckpoint = {
  version: 2;
  runId: string;
  mode: "apply-all";
  rulesVersion: string;
  scientificImpact?: boolean;
  rebuildV3?: boolean;
  batchSize: number;
  lastUserId: string | null;
  aggregate: GamificationReconcileAggregate;
  pending?: PendingUser;
  attemptErrors: Array<{ userId: string; message: string }>;
  status: "running" | "paused" | "completed";
  updatedAt: string;
};

type GamificationReconcileUserResult = {
  plan: GamificationReconciliationPlan;
  inserted?: number;
  updated?: number;
  removed?: number;
  receipt?: GamificationReconciliationReceipt | null;
};

export type GamificationReconcileDependencies = {
  rulesVersion: string;
  previewUser: (userId: string) => Promise<GamificationReconciliationPlan>;
  applyUser: (
    userId: string,
    beforeApply?: (plan: GamificationReconciliationPlan, receipt?: GamificationReconciliationReceipt) => Promise<boolean | void>,
    recoveryReceipt?: GamificationReconciliationReceipt,
    resumeSourceFingerprint?: string,
    resuming?: boolean,
  ) => Promise<GamificationReconcileUserResult>;
  onUserPlan?: (plan: GamificationReconciliationPlan) => void | Promise<void>;
  listUsers: (params: { afterUserId: string | null; limit: number }) => Promise<string[]>;
  writeCheckpoint: (checkpoint: GamificationReconcileCheckpoint) => Promise<void>;
  auditApply: (params: {
    runId: string;
    userId: string;
    plan: PlanSummary;
  }) => Promise<void>;
  now?: () => string;
};

export function emptyGamificationReconcileAggregate(): GamificationReconcileAggregate {
  return {
    accountsInspected: 0,
    accountsModified: 0,
    xpAddedTotal: 0,
    xpRemovedTotal: 0,
    eventsAdded: 0,
    eventsUpdated: 0,
    eventsRemoved: 0,
    badgesAdded: 0,
    badgesRemoved: 0,
    milestonesAdded: 0,
    milestonesRemoved: 0,
    errors: [],
  };
}

function hasLedgerChanges(plan: PlanSummary): boolean {
  return plan.rulesRevisionBefore !== plan.rulesRevisionAfter ||
    plan.xpDelta !== 0 ||
    plan.eventsToAdd.length > 0 ||
    plan.eventsToUpdate.length > 0 ||
    plan.eventsToRemove.length > 0 ||
    plan.badgesAdded.length > 0 ||
    plan.badgesRemoved.length > 0 ||
    plan.milestonesAdded.length > 0 ||
    plan.milestonesRemoved.length > 0;
}

function hasScientificImpactChanges(plan: PlanSummary): boolean {
  return (plan.scientificImpact?.eventsToAdd ?? 0) > 0 ||
    (plan.scientificImpact?.eventsToUpdate ?? 0) > 0 ||
    (plan.scientificImpact?.eventsToRemove ?? 0) > 0;
}

function hasChanges(plan: PlanSummary): boolean {
  return hasLedgerChanges(plan) || hasScientificImpactChanges(plan);
}

function hasPendingLedgerWrites(plan: GamificationReconciliationPlan): boolean {
  return plan.rulesRevisionBefore !== plan.rulesRevisionAfter ||
    plan.eventsToAdd.length > 0 || plan.eventsToUpdate.length > 0 || plan.eventsToRemove.length > 0 ||
    plan.badgesAdded.length > 0 || plan.badgesRemoved.length > 0 ||
    plan.milestonesAdded.length > 0 || plan.milestonesRemoved.length > 0;
}

function addPlanToAggregate(
  aggregate: GamificationReconcileAggregate,
  plan: PlanSummary,
): void {
  aggregate.accountsInspected += 1;
  if (hasChanges(plan)) aggregate.accountsModified += 1;
  if (plan.xpDelta > 0) aggregate.xpAddedTotal += plan.xpDelta;
  if (plan.xpDelta < 0) aggregate.xpRemovedTotal += Math.abs(plan.xpDelta);
  aggregate.eventsAdded += plan.eventsToAdd.length;
  aggregate.eventsUpdated += plan.eventsToUpdate.length;
  aggregate.eventsRemoved += plan.eventsToRemove.length;
  aggregate.eventsAdded += plan.scientificImpact?.eventsToAdd ?? 0;
  aggregate.eventsUpdated += plan.scientificImpact?.eventsToUpdate ?? 0;
  aggregate.eventsRemoved += plan.scientificImpact?.eventsToRemove ?? 0;
  aggregate.badgesAdded += plan.badgesAdded.length;
  aggregate.badgesRemoved += plan.badgesRemoved.length;
  aggregate.milestonesAdded += plan.milestonesAdded.length;
  aggregate.milestonesRemoved += plan.milestonesRemoved.length;
  if (plan.v3Projection) {
    const projection = plan.v3Projection;
    const totals = aggregate.v3Expected ??= { xp: 0, levels: {}, badges: 0, grades: 0, protectedRows: 0 };
    totals.xp += projection.xp;
    totals.levels[projection.level] = (totals.levels[projection.level] ?? 0) + 1;
    totals.badges += projection.badges;
    totals.grades += projection.grades;
    totals.protectedRows += projection.protectedRows;
  }
}

function cloneAggregate(aggregate: GamificationReconcileAggregate): GamificationReconcileAggregate {
  return {
    ...aggregate,
    errors: aggregate.errors.map((error) => ({ ...error })),
    ...(aggregate.v3Expected ? { v3Expected: { ...aggregate.v3Expected, levels: { ...aggregate.v3Expected.levels } } } : {}),
  };
}

function summarizePlan(plan: GamificationReconciliationPlan): PlanSummary {
  return {
    userId: plan.userId,
    rulesVersionBefore: plan.rulesVersionBefore, rulesVersionAfter: plan.rulesVersionAfter,
    rulesRevisionBefore: plan.rulesRevisionBefore, rulesRevisionAfter: plan.rulesRevisionAfter,
    xpBefore: plan.xpBefore, xpExpected: plan.xpExpected, xpDelta: plan.xpDelta,
    eventsToAdd: { length: plan.eventsToAdd.length },
    eventsToUpdate: { length: plan.eventsToUpdate.length },
    eventsToRemove: { length: plan.eventsToRemove.length },
    badgesAdded: [...plan.badgesAdded], badgesRemoved: [...plan.badgesRemoved],
    milestonesAdded: [...plan.milestonesAdded], milestonesRemoved: [...plan.milestonesRemoved],
    ...(plan.scientificImpact ? { scientificImpact: { ...plan.scientificImpact } } : {}),
    ...(plan.v3Projection ? { v3Projection: { ...plan.v3Projection } } : {}),
  };
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : item);
}

function stateFingerprint(plan: GamificationReconciliationPlan, side: "before" | "after"): string {
  const events = (side === "before" ? plan.finalProjection.eventsBefore : plan.finalProjection.eventsAfter)
    .map(({ logicalId, sourceTable, sourceId, eventType, xpAwarded, statusPhase, occurredOn, metadata }) =>
      canonicalJson({ logicalId, sourceTable, sourceId, eventType, xpAwarded, statusPhase, occurredOn, metadata }))
    .sort();
  return createHash("sha256").update(canonicalJson({
    events,
    revision: side === "before" ? plan.rulesRevisionBefore : plan.rulesRevisionAfter,
    level: side === "before" ? plan.levelBefore : plan.levelAfter,
  })).digest("hex");
}

function pendingUser(plan: GamificationReconciliationPlan): PendingUser {
  return { userId: plan.userId, summary: summarizePlan(plan),
    before: stateFingerprint(plan, "before"), after: stateFingerprint(plan, "after") };
}

/** Public output contains only counts and fixed diagnostic categories. */
export function anonymizeGamificationReconcileAggregate(aggregate: GamificationReconcileAggregate) {
  const { errors } = aggregate;
  const known = new Set(["V3_CANONICAL_SOURCES_UNAVAILABLE", "V3_PRESERVED_SOURCE_UNAVAILABLE", "V3_UNCLASSIFIED_LEDGER_XP"]);
  const errorsByCategory: Record<string, number> = {};
  for (const error of errors) {
    const category = known.has(error.message) ? error.message : "SOURCE_UNAVAILABLE";
    errorsByCategory[category] = (errorsByCategory[category] ?? 0) + 1;
  }
  return {
    accountsInspected: aggregate.accountsInspected,
    accountsModified: aggregate.accountsModified,
    accountsAttempted: aggregate.accountsInspected + errors.length,
    xpAddedTotal: aggregate.xpAddedTotal,
    xpRemovedTotal: aggregate.xpRemovedTotal,
    eventsAdded: aggregate.eventsAdded,
    eventsUpdated: aggregate.eventsUpdated,
    eventsRemoved: aggregate.eventsRemoved,
    badgesAdded: aggregate.badgesAdded,
    badgesRemoved: aggregate.badgesRemoved,
    milestonesAdded: aggregate.milestonesAdded,
    milestonesRemoved: aggregate.milestonesRemoved,
    ...(aggregate.v3Expected ? { v3Expected: {
      xp: aggregate.v3Expected.xp,
      levels: { ...aggregate.v3Expected.levels },
      badges: aggregate.v3Expected.badges,
      grades: aggregate.v3Expected.grades,
      protectedRows: aggregate.v3Expected.protectedRows,
    } } : {}),
    errorCount: errors.length,
    errorsByCategory,
  };
}

function parseArgumentTokens(argv: readonly string[]): {
  values: Map<string, string>;
  flags: Set<string>;
} {
  const valueOptions = new Set(["--user", "--batch-size", "--resume", "--run-id", "--actor", "--approval", "--backup-run", "--approved-report", "--report-sha256"]);
  const flagOptions = new Set(["--all", "--dry-run", "--apply", "--scientific-impact", "--anonymize", "--rebuild-v3", "--confirm-global-rebuild"]);
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument?.startsWith("--")) throw new Error(`Argument inattendu: ${argument ?? ""}`);
    const next = argv[index + 1];
    if (!valueOptions.has(argument) && !flagOptions.has(argument)) {
      throw new Error(`Option inconnue: ${argument}`);
    }
    if (valueOptions.has(argument)) {
      if (!next || next.startsWith("--")) throw new Error(`${argument} attend une valeur.`);
      values.set(argument, next);
      index += 1;
    } else {
      flags.add(argument);
    }
  }
  return { values, flags };
}

export function parseGamificationReconcileArgs(argv: readonly string[]): GamificationReconcileArgs {
  const { values, flags } = parseArgumentTokens(argv);

  const isUser = values.has("--user");
  const isAll = flags.has("--all");
  if (isUser === isAll) throw new Error("Choisir exactement --user <id> ou --all.");
  const isDryRun = flags.has("--dry-run");
  const isApply = flags.has("--apply");
  if (isDryRun === isApply) throw new Error("Choisir exactement --dry-run ou --apply.");
  if (values.has("--resume") && (!isAll || !isApply)) {
    throw new Error("--resume est réservé à --all --apply.");
  }

  if (flags.has("--anonymize") && isApply) {
    throw new Error("--anonymize est réservé au mode --dry-run.");
  }
  if (flags.has("--rebuild-v3") && flags.has("--scientific-impact")) {
    throw new Error("--rebuild-v3 ne peut pas être combiné à --scientific-impact.");
  }
  const confirmGlobalRebuild = flags.has("--confirm-global-rebuild");
  const authorizationOptions = ["--approval", "--backup-run", "--approved-report", "--report-sha256"];
  if ((confirmGlobalRebuild || authorizationOptions.some((key) => values.has(key))) && (!isAll || !isApply)) {
    throw new Error("Les options d'autorisation sont réservées à --all --apply.");
  }
  if (isAll && isApply && !flags.has("--scientific-impact") && (!flags.has("--rebuild-v3") || !confirmGlobalRebuild || authorizationOptions.some((key) => !values.has(key)))) {
    throw new Error("La reconstruction globale exige --rebuild-v3, --confirm-global-rebuild et les preuves d'autorisation, sauvegarde et dry-run.");
  }

  const batchSize = Number(values.get("--batch-size") ?? "50");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) {
    throw new Error("--batch-size doit être un entier entre 1 et 500.");
  }
  const userId = values.get("--user")?.trim();
  if (isUser && !userId) throw new Error("--user ne peut pas être vide.");
  return {
    mode: isApply ? "apply" : "dry-run",
    target: isUser ? "user" : "all",
    scientificImpact: flags.has("--scientific-impact"),
    anonymize: flags.has("--anonymize") || (flags.has("--rebuild-v3") && isDryRun),
    rebuildV3: flags.has("--rebuild-v3"),
    userId,
    batchSize,
    resumePath: values.get("--resume"),
    runId: values.get("--run-id"),
    approval: values.get("--approval"),
    backupRun: values.get("--backup-run"),
    approvedReport: values.get("--approved-report"),
    reportSha256: values.get("--report-sha256"),
    confirmGlobalRebuild,
  };
}

async function writeRunnerCheckpoint(
  args: GamificationReconcileArgs,
  dependencies: GamificationReconcileDependencies,
  runId: string,
  lastUserId: string | null,
  aggregate: GamificationReconcileAggregate,
  status: GamificationReconcileCheckpoint["status"],
  now: () => string,
  state: { pending?: PendingUser; attemptErrors: GamificationReconcileCheckpoint["attemptErrors"] },
): Promise<void> {
  if (args.mode !== "apply") return;
  await dependencies.writeCheckpoint({
    version: 2,
    runId,
    mode: "apply-all",
    rulesVersion: dependencies.rulesVersion,
    scientificImpact: args.scientificImpact,
    rebuildV3: args.rebuildV3,
    batchSize: args.batchSize,
    lastUserId,
    aggregate: cloneAggregate(aggregate),
    ...(state.pending ? { pending: state.pending } : {}),
    attemptErrors: [...state.attemptErrors],
    status,
    updatedAt: now(),
  });
}

async function processUser(
  args: GamificationReconcileArgs,
  dependencies: GamificationReconcileDependencies,
  userId: string,
  runId: string,
  aggregate: GamificationReconcileAggregate,
  lastUserId: string | null,
  now: () => string,
  state: { pending?: PendingUser; attemptErrors: GamificationReconcileCheckpoint["attemptErrors"] },
): Promise<string> {
  let finalizing = false;
  try {
    if (args.mode === "dry-run") {
      const plan = await dependencies.previewUser(userId);
      await dependencies.onUserPlan?.(plan);
      addPlanToAggregate(aggregate, plan);
      return userId;
    }
    if (state.pending && state.pending.userId !== userId) throw new Error("Compte en attente incompatible avec le curseur.");
    if (state.pending && args.scientificImpact) {
      const preview = await dependencies.previewUser(userId);
      if (hasScientificImpactChanges(preview)) throw new Error("Sources scientifiques modifiées pendant la reprise.");
    }
    let prepared = false;
    const resuming = Boolean(state.pending);
    const result = await dependencies.applyUser(userId, async (plan, receipt) => {
      if (plan.userId !== userId) throw new Error("Identité du plan incompatible.");
      const candidate = pendingUser(plan);
      if (state.pending && resuming) {
        const pending = state.pending;
        if (plan.profileMatchesProjection && !hasPendingLedgerWrites(plan) && candidate.before === pending.after) {
          prepared = true;
          return false;
        }
        if (candidate.before !== pending.before || candidate.after !== pending.after ||
          canonicalJson({ ...candidate.summary, scientificImpact: undefined }) !==
          canonicalJson({ ...pending.summary, scientificImpact: undefined })) {
          throw new Error("État métier ambigu ou modifié depuis le checkpoint ; reprise refusée.");
        }
      } else {
        state.pending = candidate;
        if (receipt) state.pending.receipt = receipt;
        await writeRunnerCheckpoint(args, dependencies, runId, lastUserId, aggregate, "running", now, state);
      }
      prepared = true;
      return true;
    }, state.pending?.receipt, state.pending?.summary.scientificImpact?.sourceFingerprint, resuming);
    if (!prepared || !state.pending) throw new Error("Le plan appliqué ne dispose pas de checkpoint préalable.");
    await dependencies.onUserPlan?.(result.plan);
    await dependencies.auditApply({ runId, userId, plan: state.pending.summary });
    const committed = cloneAggregate(aggregate);
    addPlanToAggregate(committed, state.pending.summary);
    // A write can succeed even if its acknowledgement is lost. Never overwrite
    // it with an older cursor from the error handler.
    finalizing = true;
    await writeRunnerCheckpoint(args, dependencies, runId, userId, committed, "running", now, {
      attemptErrors: state.attemptErrors,
    });
    Object.assign(aggregate, committed);
    state.pending = undefined;
    return userId;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // A failed preview is reported and skipped. Advancing the cursor prevents
    // a full page of unavailable accounts from being requested indefinitely.
    if (args.mode === "dry-run") {
      aggregate.errors.push({ userId, message });
      return userId;
    }
    if (!finalizing) {
      state.attemptErrors.push({ userId, message });
      await writeRunnerCheckpoint(args, dependencies, runId, lastUserId, aggregate, "paused", now, state);
    }
    throw new Error(`Réconciliation interrompue pour ${userId}: ${message}`);
  }
}

async function runSingleUser(
  args: GamificationReconcileArgs,
  dependencies: GamificationReconcileDependencies,
  runId: string,
  aggregate: GamificationReconcileAggregate,
): Promise<GamificationReconcileUserResult> {
  const userId = args.userId!;
  if (args.mode === "dry-run") {
    const plan = await dependencies.previewUser(userId);
    await dependencies.onUserPlan?.(plan);
    addPlanToAggregate(aggregate, plan);
    return { plan };
  }
  const result = await dependencies.applyUser(userId);
  addPlanToAggregate(aggregate, result.plan);
  await dependencies.auditApply({ runId, userId, plan: result.plan });
  return result;
}

async function runAllUsers(
  args: GamificationReconcileArgs,
  dependencies: GamificationReconcileDependencies,
  runId: string,
  aggregate: GamificationReconcileAggregate,
  now: () => string,
  initialLastUserId: string | null,
  state: { pending?: PendingUser; attemptErrors: GamificationReconcileCheckpoint["attemptErrors"] },
): Promise<string | null> {
  let lastUserId = initialLastUserId;
  while (true) {
    const userIds = await dependencies.listUsers({ afterUserId: lastUserId, limit: args.batchSize });
    if (userIds.length === 0) break;
    for (const userId of userIds) {
      if (!userId.trim()) continue;
      lastUserId = await processUser(args, dependencies, userId, runId, aggregate, lastUserId, now, state);
    }
    if (userIds.length < args.batchSize) break;
  }
  if (state.pending) throw new Error("Compte en attente absent de la liste des comptes ; reprise refusée.");
  await writeRunnerCheckpoint(args, dependencies, runId, lastUserId, aggregate, "completed", now, state);
  return lastUserId;
}

export async function runGamificationReconcile(
  args: GamificationReconcileArgs,
  dependencies: GamificationReconcileDependencies,
  initial?: {
    runId: string;
    lastUserId?: string | null;
    aggregate?: GamificationReconcileAggregate;
    pending?: PendingUser;
    attemptErrors?: GamificationReconcileCheckpoint["attemptErrors"];
  },
): Promise<{ aggregate: GamificationReconcileAggregate; runId: string; userPlan?: GamificationReconciliationPlan; userReceipt?: GamificationReconciliationReceipt | null }> {
  const now = dependencies.now ?? (() => new Date().toISOString());
  const runId = initial?.runId ?? args.runId ?? `gamification-reconcile-${Date.now()}`;
  const aggregate = cloneAggregate(initial?.aggregate ?? emptyGamificationReconcileAggregate());

  if (args.target === "user") {
    const result = await runSingleUser(args, dependencies, runId, aggregate);
    return { aggregate, runId, userPlan: result.plan, userReceipt: result.receipt };
  }

  await runAllUsers(args, dependencies, runId, aggregate, now, initial?.lastUserId ?? null, {
    pending: initial?.pending, attemptErrors: [...(initial?.attemptErrors ?? [])],
  });
  return { aggregate, runId };
}
