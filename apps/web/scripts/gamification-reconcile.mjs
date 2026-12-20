import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { readRebuildCandidateSha, verifyGlobalRebuildAuthorization } from "./gamification-rebuild-authorization.mjs";

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHECKPOINT_DIR = resolve(APP_DIR, "artifacts", "validation", "gamification-reconcile");

function parseDotEnv(content) {
  const values = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export async function loadEnvironment({ filePath = join(APP_DIR, ".env.local"), env = process.env, createSupabaseClient = createClient } = {}) {
  const fileValues = existsSync(filePath) ? parseDotEnv(await readFile(filePath, "utf8")) : {};
  const value = (key) => env[key]?.trim() || fileValues[key]?.trim() || "";
  for (const key of [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "CLERK_SECRET_KEY",
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    "CLERK_IMU_OWNER_USER_ID",
  ]) {
    if (!env[key] && fileValues[key]) env[key] = fileValues[key];
  }
  const url = value("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = value("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey || !value("CLERK_SECRET_KEY")) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY et CLERK_SECRET_KEY sont requis.");
  }
  return createSupabaseClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function optionValue(argv, option) {
  const index = argv.indexOf(option);
  return index >= 0 ? argv[index + 1] : undefined;
}

function help() {
  console.log("Usage: npm run gamification:reconcile -w apps/web -- <cible> <mode> [options]");
  console.log("");
  console.log("Cibles: --user <id> | --all");
  console.log("Modes:  --dry-run | --apply");
  console.log("Options: --rebuild-v3 --scientific-impact --anonymize --batch-size <1..500> --resume <checkpoint.json> --run-id <id> --actor <id>");
  console.log("Global apply: --rebuild-v3 --confirm-global-rebuild --approval <reference> --backup-run <id> --approved-report <file.json> --report-sha256 <hash>");
  console.log("");
  console.log("--dry-run est sans mutation, sans audit et sans checkpoint.");
}

function publicPlan(plan, receipt) {
  return {
    userId: plan.userId,
    rulesVersionBefore: plan.rulesVersionBefore,
    rulesVersionAfter: plan.rulesVersionAfter,
    xpBefore: plan.xpBefore,
    xpExpected: plan.xpExpected,
    xpDelta: plan.xpDelta,
    levelBefore: plan.levelBefore,
    levelAfter: plan.levelAfter,
    eventsToAdd: plan.eventsToAdd,
    eventsToUpdate: plan.eventsToUpdate,
    eventsToRemove: plan.eventsToRemove,
    badgesAdded: plan.badgesAdded,
    badgesRemoved: plan.badgesRemoved,
    milestonesAdded: plan.milestonesAdded,
    milestonesRemoved: plan.milestonesRemoved,
    legacyEventCountPreserved: plan.legacyEventCountPreserved,
    scientificImpact: plan.scientificImpact ?? null,
    receipt: receipt ?? null,
  };
}

function checkpointPath(input, directory) {
  const pathname = resolve(directory, input || "default.json");
  const outside = relative(directory, pathname).startsWith("..");
  if (outside || isAbsolute(relative(directory, pathname)) || !pathname.endsWith(".json")) {
    throw new Error("Le checkpoint doit rester sous apps/web/artifacts/validation/gamification-reconcile/*.json.");
  }
  return pathname;
}

async function readCheckpoint(pathname) {
  const parsed = JSON.parse(await readFile(pathname, "utf8"));
  if (parsed?.version === 1) {
    throw new Error("Checkpoint v1 non reprenable en sécurité : le curseur et l'agrégat peuvent diverger. Conserver le fichier et vérifier le bilan avant toute nouvelle reconstruction.");
  }
  if (parsed?.version !== 2 || parsed?.mode !== "apply-all" || typeof parsed.runId !== "string" ||
    !Array.isArray(parsed.attemptErrors) || !parsed.aggregate ||
    (parsed.pending && (parsed.pending.userId !== parsed.pending.summary?.userId ||
      !/^[a-f0-9]{64}$/.test(parsed.pending.before) || !/^[a-f0-9]{64}$/.test(parsed.pending.after)))) {
    throw new Error("Checkpoint de réconciliation invalide.");
  }
  return parsed;
}

async function writeCheckpoint(pathname, checkpoint) {
  await mkdir(dirname(pathname), { recursive: true });
  const temporaryPath = `${pathname}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(checkpoint, null, 2)}\n`, "utf8");
  await rename(temporaryPath, pathname);
}

async function loadCliModules() {
  const { appendAdminOperationAudit } = await import("../src/lib/admin/audit/operation-audit.ts");
  const { GAMIFICATION_RULES_V1 } = await import("../src/lib/gamification/progression/gamification-rules.ts");
  const { loadGamificationReconciliationSnapshot } = await import("../src/lib/gamification/reconciliation/gamification-reconciliation-plan.ts");
  const { reconcileUserGamification } = await import("../src/lib/gamification/reconciliation/gamification-reconciliation.ts");
  const {
    previewScientificImpactGamification,
    reconcileScientificImpactGamification,
  } = await import("../src/lib/gamification/reconciliation/scientific-impact-gamification-reconciliation.ts");
  const { buildGamificationReconciliationReceipt } = await import("../src/lib/gamification/reconciliation/gamification-reconciliation-receipt.ts");
  const { anonymizeGamificationReconcileAggregate, parseGamificationReconcileArgs, runGamificationReconcile } = await import("../src/lib/gamification/reconciliation/gamification-reconcile-runner.ts");
  return { appendAdminOperationAudit, GAMIFICATION_RULES_V1, loadGamificationReconciliationSnapshot,
    reconcileUserGamification, previewScientificImpactGamification, reconcileScientificImpactGamification,
    buildGamificationReconciliationReceipt, anonymizeGamificationReconcileAggregate,
    parseGamificationReconcileArgs, runGamificationReconcile };
}

export async function runGamificationReconcileCli(argv, {
  loadEnvironment: loadEnv = loadEnvironment, loadModules = loadCliModules, directory = CHECKPOINT_DIR,
  candidateSha = readRebuildCandidateSha, verifyAuthorization = verifyGlobalRebuildAuthorization,
} = {}) {
  if (argv.includes("--help")) {
    help();
    return;
  }
  // Load dotenv before importing application modules that snapshot env.ts.
  const supabase = await loadEnv();
  const { appendAdminOperationAudit, GAMIFICATION_RULES_V1, loadGamificationReconciliationSnapshot,
    reconcileUserGamification, previewScientificImpactGamification, reconcileScientificImpactGamification,
    buildGamificationReconciliationReceipt, anonymizeGamificationReconcileAggregate,
    parseGamificationReconcileArgs, runGamificationReconcile } = await loadModules();
  const args = parseGamificationReconcileArgs(argv);
  if (args.target === "all" && args.mode === "apply" && args.rebuildV3) {
    await verifyAuthorization(args, checkpointPath(args.approvedReport, directory));
  }
  const actorUserId = optionValue(argv, "--actor") || "system:gamification-reconcile";
  const previewPlans = [];
  const checkpointFile = args.target === "all" && args.mode === "apply"
    ? checkpointPath(args.resumePath || `${args.runId || `run-${Date.now()}`}.json`, directory)
    : null;
  const initialCheckpoint = checkpointFile && existsSync(checkpointFile)
    ? await readCheckpoint(checkpointFile)
    : null;
  if (initialCheckpoint && initialCheckpoint.rulesVersion !== GAMIFICATION_RULES_V1.version) {
    throw new Error(`Le checkpoint cible ${initialCheckpoint.rulesVersion}, mais les règles courantes sont ${GAMIFICATION_RULES_V1.version}.`);
  }
  if (initialCheckpoint && Boolean(initialCheckpoint.scientificImpact) !== args.scientificImpact) {
    throw new Error("Le checkpoint et le mode scientifique demandé ne correspondent pas.");
  }
  if (initialCheckpoint && Boolean(initialCheckpoint.rebuildV3) !== args.rebuildV3) {
    throw new Error("Le checkpoint et le mode de reconstruction demandé ne correspondent pas.");
  }

  const result = await runGamificationReconcile(args, {
    rulesVersion: GAMIFICATION_RULES_V1.version,
    previewUser: async (userId) => args.scientificImpact
      ? (await previewScientificImpactGamification(supabase, userId)).plan
      : (await loadGamificationReconciliationSnapshot(
        supabase,
        userId,
        GAMIFICATION_RULES_V1,
        { rebuildV3: args.rebuildV3 },
      )).plan,
    applyUser: async (userId, beforeApply, recoveryReceipt, resumeSourceFingerprint, resuming) => {
      const reconciled = args.scientificImpact
        ? await reconcileScientificImpactGamification(supabase, userId, beforeApply, recoveryReceipt, resumeSourceFingerprint)
        : await reconcileUserGamification(supabase, userId, {
          rules: GAMIFICATION_RULES_V1,
          reasonCategory: "rules_update",
          rebuildV3: args.rebuildV3,
          reconcileTerritorialLegends: resuming ? false : undefined,
          beforeApply,
        });
      return { plan: reconciled.plan, receipt: reconciled.receipt, inserted: reconciled.inserted, updated: reconciled.updated, removed: reconciled.removed };
    },
    onUserPlan: (plan) => {
      if (!args.anonymize) previewPlans.push(publicPlan(plan, null));
    },
    listUsers: async ({ afterUserId, limit }) => {
      let query = supabase.from("profiles").select("id").order("id", { ascending: true }).limit(limit);
      if (afterUserId) query = query.gt("id", afterUserId);
      const response = await query;
      if (response.error) throw new Error(`profiles: ${response.error.message}`);
      return (response.data ?? []).map((row) => String(row.id)).filter(Boolean);
    },
    writeCheckpoint: checkpointFile
      ? (checkpoint) => writeCheckpoint(checkpointFile, checkpoint)
      : async () => { throw new Error("Un checkpoint ne doit jamais être écrit en dry-run."); },
    auditApply: async ({ runId, userId, plan }) => {
      const entry = {
      operationId: `${runId}:${userId}`,
      at: new Date().toISOString(),
      actorUserId,
      operationType: "admin_operation",
      outcome: "success",
      targetId: userId,
      details: {
        command: "gamification:reconcile",
        rulesVersionBefore: plan.rulesVersionBefore,
        rulesVersionAfter: plan.rulesVersionAfter,
        xpBefore: plan.xpBefore,
        xpExpected: plan.xpExpected,
        xpDelta: plan.xpDelta,
        eventsAdded: plan.eventsToAdd.length,
        eventsUpdated: plan.eventsToUpdate.length,
        eventsRemoved: plan.eventsToRemove.length,
        scientificImpact: plan.scientificImpact ?? null,
        badgesAdded: plan.badgesAdded,
        badgesRemoved: plan.badgesRemoved,
        milestonesAdded: plan.milestonesAdded,
        milestonesRemoved: plan.milestonesRemoved,
      },
      };
      // An insert may have committed even when its response was lost.
      // The operation_id unique index makes an exact retry safe.
      const findAudit = async () => {
        const { data, error } = await supabase.from("admin_operations_audit")
          .select("actor_user_id,operation_type,outcome,target_id,details")
          .eq("operation_id", entry.operationId).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return false;
        const { isDeepStrictEqual } = await import("node:util");
        if (data.actor_user_id !== entry.actorUserId || data.operation_type !== entry.operationType ||
          data.outcome !== entry.outcome || data.target_id !== entry.targetId ||
          !isDeepStrictEqual(data.details, entry.details)) {
          throw new Error("Identité d'audit déjà utilisée avec un contenu différent.");
        }
        return true;
      };
      if (await findAudit()) return;
      try {
        await appendAdminOperationAudit(entry);
      } catch (error) {
        if (await findAudit()) return;
        throw error;
      }
    },
  }, initialCheckpoint ? {
    runId: initialCheckpoint.runId,
    lastUserId: initialCheckpoint.lastUserId,
    aggregate: initialCheckpoint.aggregate,
    pending: initialCheckpoint.pending,
    attemptErrors: initialCheckpoint.attemptErrors,
  } : undefined);

  const sanitizedAggregate = args.anonymize
    ? anonymizeGamificationReconcileAggregate(result.aggregate)
    : result.aggregate;

  let dryRunReport = null;
  if (args.mode === "dry-run" && args.target === "all") {
    const reportName = `dry-run-${Date.now()}.json`;
    const reportPath = join(directory, reportName);
    await mkdir(directory, { recursive: true });
    await writeFile(reportPath, `${JSON.stringify({
      rulesVersion: GAMIFICATION_RULES_V1.version,
      ...(args.rebuildV3 ? { reconstruction: "V3", scope: "all", candidateSha: candidateSha(), generatedAt: new Date().toISOString() } : {}),
      anonymized: args.anonymize,
      aggregate: sanitizedAggregate,
      accounts: args.anonymize ? [] : previewPlans,
    }, null, 2)}\n`, "utf8");
    dryRunReport = relative(APP_DIR, reportPath);
  }

  const output = {
    command: "gamification:reconcile",
    mode: args.mode,
    target: args.target,
    rulesVersion: GAMIFICATION_RULES_V1.version,
    ...(args.anonymize ? {} : { runId: result.runId }),
    ...(args.rebuildV3 ? { reconstruction: "V3" } : {}),
    checkpoint: args.mode === "apply" && args.target === "all" ? checkpointFile : null,
    ...(args.target === "user" && !args.anonymize
      ? {
          plan: publicPlan(
            result.userPlan,
            result.userReceipt ?? (args.mode === "dry-run"
              ? buildGamificationReconciliationReceipt(result.userPlan, { reasonCategory: "rules_update" })
              : null),
          ),
        }
      : {
          aggregate: sanitizedAggregate,
        }),
    ...(dryRunReport ? { dryRunReport } : {}),
  };
  console.log(JSON.stringify(output, null, 2));
  if (result.aggregate.errors.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runGamificationReconcileCli(process.argv.slice(2)).catch((error) => {
    const anonymized = process.argv.includes("--anonymize") ||
      (process.argv.includes("--rebuild-v3") && process.argv.includes("--dry-run"));
    console.error("gamification:reconcile failed:", anonymized ? "SOURCE_UNAVAILABLE" : error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
