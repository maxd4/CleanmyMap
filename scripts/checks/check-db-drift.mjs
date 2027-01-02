import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  classifyMigrationRisk,
  proofFilesForMigration,
  readLocalMigrations,
  runPreflight,
} from "../ci/supabase-migration-preflight.mjs";
import { inventorySqlProofs, SQL_PROOF_OBJECTS } from "../ci/run-supabase-sql-proof.mjs";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATIONS_RELATIVE = "apps/web/supabase/migrations";
const SUCCESS_PREFLIGHT_STATUSES = new Set(["ALIGNED", "READY_TO_APPLY"]);

function normalized(file) {
  return String(file).replaceAll("\\", "/");
}

export function buildDbDriftReport({ root = REPOSITORY_ROOT, preflightSummary = null } = {}) {
  const resolvedRoot = path.resolve(root);
  const migrationRoot = path.join(resolvedRoot, MIGRATIONS_RELATIVE);
  const analyses = readLocalMigrations(migrationRoot);
  const proofInventory = inventorySqlProofs(resolvedRoot);
  const pgtapSet = new Set(proofInventory.pgtap);
  const knownObjects = new Set([...SQL_PROOF_OBJECTS.values()].flat());
  const migrations = analyses.map((analysis) => {
    const changedObjects = analysis.modifiedObjects ?? analysis.createdObjects ?? [];
    const mappingKnown = changedObjects.length > 0 && changedObjects.every((objectName) => knownObjects.has(objectName));
    const requiredProofs = mappingKnown
      ? proofFilesForMigration(analysis, resolvedRoot, proofInventory)
        .filter((file) => file.endsWith(".pgtap.sql"))
        .map(normalized)
      : [];
    const missingProofs = requiredProofs.filter((file) => !pgtapSet.has(file));
    const presentProofs = requiredProofs.filter((file) => pgtapSet.has(file));
    return {
      id: analysis.id,
      file: `${MIGRATIONS_RELATIVE}/${analysis.file}`,
      riskClass: analysis.riskClass ?? classifyMigrationRisk(analysis),
      pgtapStatus: !mappingKnown ? "NOT_MAPPED" : (missingProofs.length > 0 ? "MISSING" : (presentProofs.length > 0 ? "MAPPED" : "NO_MATCH")),
      pgtapProofs: presentProofs,
      missingPgtapProofs: missingProofs,
    };
  });
  const localRiskCounts = { ORDINARY: 0, SENSITIVE: 0, REVIEW_REQUIRED: 0 };
  for (const migration of migrations) localRiskCounts[migration.riskClass] += 1;

  const remoteKnown = Boolean(preflightSummary && typeof preflightSummary.status === "string");
  const rootSupabasePath = path.join(resolvedRoot, "supabase");
  return {
    schemaVersion: 1,
    status: !remoteKnown || SUCCESS_PREFLIGHT_STATUSES.has(preflightSummary.status) ? "pass" : "fail",
    remote: {
      status: remoteKnown ? preflightSummary.status : "UNKNOWN",
      pending: remoteKnown ? [...(preflightSummary.pending ?? [])] : null,
      pendingCount: remoteKnown ? preflightSummary.pendingCount ?? preflightSummary.pending?.length ?? 0 : null,
    },
    local: {
      migrationCount: migrations.length,
      riskCounts: localRiskCounts,
      pgtapInventoryCount: proofInventory.pgtap.length,
      pgtapStatusCounts: {
        MAPPED: migrations.filter((migration) => migration.pgtapStatus === "MAPPED").length,
        MISSING: migrations.filter((migration) => migration.pgtapStatus === "MISSING").length,
        NO_MATCH: migrations.filter((migration) => migration.pgtapStatus === "NO_MATCH").length,
        NOT_MAPPED: migrations.filter((migration) => migration.pgtapStatus === "NOT_MAPPED").length,
      },
      missingPgtapProofs: migrations.flatMap((migration) => migration.missingPgtapProofs),
      migrations,
    },
    foreignRootSupabase: fs.existsSync(rootSupabasePath),
  };
}

function printReport(report) {
  const pending = report.remote.pending === null ? "UNKNOWN" : report.remote.pending.length;
  const risk = report.local.riskCounts;
  console.log(
    `DB_DRIFT ${report.status.toUpperCase()}`
    + ` | remote=${report.remote.status} pending=${pending}`
    + ` | local=${report.local.migrationCount}`
    + ` risk=ORDINARY:${risk.ORDINARY},SENSITIVE:${risk.SENSITIVE},REVIEW_REQUIRED:${risk.REVIEW_REQUIRED}`
    + ` | pgTAP=${report.local.pgtapInventoryCount} missing=${report.local.missingPgtapProofs.length}`
    + ` | rootSupabase=${report.foreignRootSupabase ? "FOREIGN_PRESENT" : "absent"}`,
  );
  const pgtap = report.local.pgtapStatusCounts;
  console.log(`PGTAP_MAPPING mapped=${pgtap.MAPPED} missing=${pgtap.MISSING} noMatch=${pgtap.NO_MATCH} notMapped=${pgtap.NOT_MAPPED}`);
  const notable = report.local.migrations.filter((migration) => migration.riskClass === "REVIEW_REQUIRED"
    || migration.pgtapStatus === "MISSING").slice(0, 10);
  for (const migration of notable) {
      console.log(
        `${migration.id} ${migration.riskClass} pgTAP=${migration.pgtapStatus}`
        + ` proofs=${migration.pgtapProofs.length} ${migration.file}`,
      );
  }
  if (report.remote.pending !== null) {
    for (const migrationId of report.remote.pending) console.log(`PENDING ${migrationId}`);
  }
}

function parseArguments(argv) {
  const unknown = argv.find((argument) => argument !== "--dry-run");
  return unknown ? { error: unknown } : { dryRun: argv.includes("--dry-run") };
}

export function runDbDriftCheck(argv = process.argv.slice(2), dependencies = {}) {
  const parsed = parseArguments(argv);
  if (parsed.error) {
    console.error(`Unknown argument: ${parsed.error}`);
    console.error("Usage: npm run check:db-drift [-- --dry-run]");
    return 2;
  }
  try {
    const preflightSummary = parsed.dryRun
      ? (dependencies.runPreflight ?? runPreflight)({ argv: ["--dry-run"], env: dependencies.env ?? process.env })
      : null;
    const report = buildDbDriftReport({ root: dependencies.root ?? REPOSITORY_ROOT, preflightSummary });
    printReport(report);
    return report.status === "pass" ? 0 : 1;
  } catch {
    console.error("DB_DRIFT BLOCKED | local migration or preflight evidence could not be read.");
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runDbDriftCheck();
}
