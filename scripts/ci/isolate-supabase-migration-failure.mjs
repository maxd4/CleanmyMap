#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyPrefixReplayAttempt,
  classifyPrivateFailure,
  compareMigrationExecutors,
  extractSafePostgresError,
  locatePrivateStatementSourceLine,
  buildSupplementalPsqlInvocation,
} from "./isolate-supabase-migration-errors.mjs";
import {
  buildSafeIsolationDiagnostic,
  findFirstFailedPrefix,
  verifyFailedPrefixBoundary,
  writePrivatePrefixAttempt,
} from "./isolate-supabase-migration-boundary.mjs";
export {
  classifyPrefixReplayAttempt,
  classifyPrivateFailure,
  compareMigrationExecutors,
  extractSafePostgresError,
  locatePrivateStatementSourceLine,
  buildSupplementalPsqlInvocation,
  buildSafeIsolationDiagnostic,
  findFirstFailedPrefix,
  verifyFailedPrefixBoundary,
  writePrivatePrefixAttempt,
};



const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationDirectory = resolve(root, "apps/web/supabase/migrations");
const cli = resolve(root, "node_modules/.bin/supabase");
const comparisonMigrationVersion = "20261121000002";
function run(command, args, { cwd, env = process.env, privateLog, allowFailure = false, input } = {}) {
  const result = spawnSync(command, args, { cwd, env, input, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (privateLog) writeFileSync(privateLog, output, { mode: 0o600 });
  if (result.error) throw result.error;
  if (!allowFailure && result.status !== 0) {
    throw new Error(`isolated replay command failed (${basename(command)} ${args[0] ?? ""}); private output retained only on runner`);
  }
  return { status: result.status ?? 1, output };
}

function basename(path) {
  return path.split(/[\\/]/u).at(-1);
}

function migrationFiles() {
  return readdirSync(migrationDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^\d{14}_.+\.sql$/u.test(entry.name))
    .map((entry) => ({
      version: entry.name.slice(0, 14),
      file: entry.name,
      path: join(migrationDirectory, entry.name),
      sha256: createHash("sha256").update(readFileSync(join(migrationDirectory, entry.name))).digest("hex"),
    }))
    .sort((left, right) => left.version.localeCompare(right.version));
}

function makeTemporaryProject(workdir) {
  const supabaseDir = join(workdir, "supabase");
  mkdirSync(supabaseDir, { recursive: true });
  symlinkSync(migrationDirectory, join(supabaseDir, "migrations"), "dir");
  writeFileSync(join(supabaseDir, "config.toml"), [
    'project_id = "cmm-isolated-replay"',
    "[api]", "enabled = false", "[db]", "major_version = 17", "health_timeout = \"2m\"",
    "[db.migrations]", "enabled = false", "[db.seed]", "enabled = false", "sql_paths = []", "",
  ].join("\n"));
}

function findPostgresContainer() {
  const containerList = run("docker", [
    "ps", "--filter", `label=com.supabase.cli.project=cmm-isolated-replay`, "--format", "{{.ID}} {{.Names}}",
  ], { cwd: root, allowFailure: true }).output;
  return containerList.split(/\r?\n/u)
    .map((line) => line.trim().split(/\s+/u))
    .find(([, name]) => name?.startsWith("supabase_db_"))?.[0];
}

function readPrivatePostgresLogs(since, privateLog, dbContainer = findPostgresContainer()) {
  if (!dbContainer) return { containerFound: false, dockerOutput: "", serverOutput: "" };
  const log = run("docker", ["logs", "--since", since, dbContainer], { cwd: root, allowFailure: true }).output;
  writeFileSync(privateLog, log, { mode: 0o600 });
  const serverLog = run("docker", ["exec", dbContainer, "sh", "-c", "for file in /var/log/postgresql/*.json /var/lib/postgresql/data/log/*.json; do if [ -f \"$file\" ]; then tail -n 300 \"$file\"; fi; done"], {
    cwd: root,
    allowFailure: true,
    privateLog: join(dirname(privateLog), "postgres-server-query.jsonl"),
  }).output;
  return { containerFound: true, dockerOutput: log, serverOutput: serverLog };
}

function runSupplementalPsqlDiagnostic(migration, migrationIndex, privateDir, replayPrefix) {
  const psqlBase = replayPrefix(migrationIndex, "psql-base-reconstruction");
  if (psqlBase.outcome !== "PASS") {
    return { status: "NOT_RUN_PREDECESSOR_REPLAY_FAILED", exitCode: psqlBase.exitCode, error: null };
  }

  let dbContainer = null;
  try {
    dbContainer = findPostgresContainer() ?? null;
  } catch {
    // The canonical Supabase replay remains authoritative if Docker inspection fails.
  }
  const statementLog = join(privateDir, "statement.log");
  if (!dbContainer) {
    writeFileSync(statementLog, "", { mode: 0o600 });
    return { status: "NOT_RUN_NO_DATABASE", exitCode: null, error: null };
  }

  const originalSql = readFileSync(migration.path, "utf8");
  const invocation = buildSupplementalPsqlInvocation(originalSql, dbContainer);
  const queryStartedAt = new Date(Date.now() - 1000).toISOString();
  let statementRun;
  try {
    statementRun = run("docker", invocation.args, {
      cwd: root,
      allowFailure: true,
      privateLog: statementLog,
      input: invocation.input,
    });
  } catch {
    statementRun = { status: null, commandError: true };
  }
  if (statementRun.commandError) writeFileSync(statementLog, "", { mode: 0o600 });
  const psqlOutput = readFileSync(statementLog, "utf8");
  let postgresLogs = { containerFound: true, dockerOutput: "", serverOutput: "" };
  try {
    postgresLogs = readPrivatePostgresLogs(queryStartedAt, join(privateDir, "postgres-query.jsonl"), dbContainer);
  } catch {
    // PostgreSQL logs supplement psql and never replace its isolated diagnostic.
  }
  const commandError = Boolean(statementRun.commandError);
  const combinedErrorOutput = `${psqlOutput}\n${postgresLogs.serverOutput}`;
  const error = commandError || statementRun.status === 0 ? null : extractSafePostgresError(combinedErrorOutput, migration.version);
  if (error) {
    const sourceLocation = locatePrivateStatementSourceLine(postgresLogs.serverOutput, originalSql, error.sqlstate);
    if (sourceLocation) error.migrationSourceLine = sourceLocation.sourceLine;
  }
  let status = "FAIL";
  if (commandError) status = "COMMAND_ERROR";
  else if (statementRun.status === 0) status = "PASS";
  return {
    status,
    exitCode: commandError ? null : statementRun.status,
    error,
    failureClass: commandError || statementRun.status === 0 ? null : classifyPrivateFailure(psqlOutput),
    postgresContainerFound: postgresLogs.containerFound,
    postgresDockerLogObserved: postgresLogs.dockerOutput.trim().length > 0,
    postgresServerLogObserved: postgresLogs.serverOutput.trim().length > 0,
  };
}

function runMigrationExecutorComparison(migrations, privateDir, replayPrefix) {
  const migrationIndex = migrations.findIndex(({ version }) => version === comparisonMigrationVersion);
  if (migrationIndex < 0) {
    return {
      migrationVersion: null,
      predecessorVersion: null,
      cliStatus: "NOT_RUN",
      psqlStatus: "NOT_RUN",
      result: "INCONCLUSIVE",
    };
  }

  const migration = migrations[migrationIndex];
  const predecessorVersion = migrations[migrationIndex - 1]?.version ?? null;
  const cliAttempt = replayPrefix(migrationIndex + 1, "target-migration-cli-comparison");
  let cliStatus = cliAttempt.outcome;
  if (cliAttempt.outcome === "PASS") cliStatus = "PASS";
  else if (cliAttempt.outcome === "POSTGRES_FAIL") cliStatus = "FAIL";
  const cliError = cliStatus === "FAIL"
    ? extractSafePostgresError(readFileSync(cliAttempt.logPath, "utf8"), migration.version)
    : null;

  let psqlDiagnostic;
  try {
    psqlDiagnostic = runSupplementalPsqlDiagnostic(migration, migrationIndex, privateDir, replayPrefix);
  } catch {
    psqlDiagnostic = { status: "COMMAND_ERROR", exitCode: null, error: null };
  }
  return {
    migrationVersion: migration.version,
    predecessorVersion,
    cliStatus,
    cliError,
    psqlStatus: psqlDiagnostic.status,
    psqlError: psqlDiagnostic.error,
    ...compareMigrationExecutors({
      cliStatus,
      cliError,
      psqlStatus: psqlDiagnostic.status,
      psqlError: psqlDiagnostic.error,
    }),
  };
}

function main() {
  const migrations = migrationFiles();
  if (!migrations.length) throw new Error("canonical migration inventory is empty");
  const runTemp = process.env.RUNNER_TEMP ?? tmpdir();
  const workdir = mkdtempSync(join(runTemp, "cmm-supabase-isolation-"));
  makeTemporaryProject(workdir);
  const privateDir = mkdtempSync(join(runTemp, "supabase-isolation-private-"));
  mkdirSync(privateDir, { recursive: true, mode: 0o700 });
  const network = `cmm-isolation-${process.env.GITHUB_RUN_ID ?? process.pid}`;
  let networkCreated = false;
  let started = false;
  let currentStage = "EPHEMERAL_DOCKER_NETWORK";
  const outputPath = resolve(root, "artifacts/ci/supabase-isolation-diagnostic.json");
  const evidence = {
    proofMode: "DIAGNOSTIC",
    candidateSha: process.env.GITHUB_SHA ?? run("git", ["rev-parse", "HEAD"], { cwd: root }).output.trim(),
    migrations: migrations.length,
    config: "minimal-no-app-migrations-no-seed",
    bootstrap: "NOT_RUN",
    replay: "NOT_RUN",
    seed: "NOT_RUN",
    failure: null,
    hashes: migrations.map(({ version, sha256 }) => ({ version, sha256 })),
  };
  let prefixAttemptNumber = 0;
  let boundary = null;
  let canonicalError = null;
  let psqlDiagnostic = { status: "NOT_RUN", exitCode: null, error: null };
  let migrationComparison = { cliStatus: "NOT_RUN", psqlStatus: "NOT_RUN", result: "INCONCLUSIVE" };

  const replayPrefix = (prefixLength, phase) => {
    const version = prefixLength === 0 ? "00000000000000" : migrations[prefixLength - 1]?.version;
    const attemptNumber = ++prefixAttemptNumber;
    let result;
    try {
      result = run(cli, [
        "db", "reset", "--local", "--workdir", workdir, "--yes", "--no-seed",
        "--version", version, `--network-id=${network}`,
      ], { cwd: root, allowFailure: true });
    } catch {
      result = { status: null, output: "", commandError: true };
    }
    const attempt = writePrivatePrefixAttempt({
      privateDir,
      attempt: attemptNumber,
      phase,
      prefixLength,
      version: prefixLength === 0 ? null : version,
      result,
    });
    return attempt;
  };

  try {
    run("docker", ["network", "create", "--driver", "bridge", "--label", "com.cleanmymap.ci=ephemeral", network], { cwd: root });
    networkCreated = true;
    currentStage = "MINIMAL_SUPABASE_BOOTSTRAP";
    const start = run(cli, ["start", "--workdir", workdir, "--yes", "--output-format", "json", `--network-id=${network}`], {
      cwd: root,
      allowFailure: true,
      privateLog: join(privateDir, "bootstrap.log"),
    });
    if (start.status !== 0) {
      evidence.bootstrap = "FAIL";
      evidence.replay = "NOT_RUN_BOOTSTRAP_FAILED";
      evidence.failure = {
        stage: "SUPABASE_BOOTSTRAP_WITH_APP_MIGRATIONS_DISABLED",
        ...extractSafePostgresError(readFileSync(join(privateDir, "bootstrap.log"), "utf8"), null),
      };
    } else {
      started = true;
      evidence.bootstrap = "PASS";
      const configPath = join(workdir, "supabase/config.toml");
      let config = readFileSync(configPath, "utf8");
      config = config.replace("[db.migrations]\nenabled = false", "[db.migrations]\nenabled = true");
      writeFileSync(configPath, config);

      currentStage = "CANONICAL_MIGRATION_PREFIX_REPLAY";
      const firstFailed = findFirstFailedPrefix(migrations.length, (prefixLength) =>
        replayPrefix(prefixLength, "binary-search").outcome === "PASS");

      if (firstFailed === null) {
        evidence.replay = "PASS";
        evidence.seed = "NOT_RUN_DIAGNOSTIC_MODE";
        boundary = { status: "NOT_APPLICABLE", reason: "FULL_PREFIX_SUCCEEDED", migrationVersion: null };
      } else {
        evidence.replay = "FAIL";
        boundary = verifyFailedPrefixBoundary(migrations, firstFailed, replayPrefix);
        if (boundary.status === "CONFIRMED") {
          canonicalError = extractSafePostgresError(readFileSync(boundary.failingAttempt.logPath, "utf8"), boundary.migrationVersion);
          evidence.failure = { stage: "CANONICAL_MIGRATION_REPLAY", ...canonicalError, reproducible: true };

          // psql is supplemental only. Reconstruct the confirmed predecessor using the same CLI command first.
          try {
            psqlDiagnostic = runSupplementalPsqlDiagnostic(migrations[firstFailed], firstFailed, privateDir, replayPrefix);
          } catch {
            psqlDiagnostic = { status: "COMMAND_ERROR", exitCode: null, error: null };
          }
        } else {
          const candidateAttempt = boundary.failingAttempt;
          if (["POSTGRES_FAIL", "UNPROVEN_FAILURE"].includes(candidateAttempt.outcome)) {
            canonicalError = extractSafePostgresError(readFileSync(candidateAttempt.logPath, "utf8"), null);
          }
          evidence.failure = {
            stage: "CANONICAL_MIGRATION_REPLAY_INCONCLUSIVE",
            ...(canonicalError ?? { migrationVersion: null, sqlstate: "unavailable", expectedType: "unavailable", statementPosition: null }),
            migrationVersion: null,
            reproducible: false,
            reason: boundary.reason,
          };
        }
      }
      currentStage = "TARGET_MIGRATION_CLI_PSQL_COMPARISON";
      migrationComparison = runMigrationExecutorComparison(migrations, privateDir, replayPrefix);
    }
  } catch {
    evidence.failure = {
      stage: currentStage,
      sqlstate: "unavailable",
      expectedType: "unavailable",
      statementPosition: null,
    };
    if (currentStage === "EPHEMERAL_DOCKER_NETWORK") evidence.bootstrap = "NOT_RUN_INFRASTRUCTURE_FAILURE";
    else if (currentStage === "MINIMAL_SUPABASE_BOOTSTRAP") evidence.bootstrap = "FAIL";
    else evidence.replay = "FAIL";
  } finally {
    if (started) run(cli, ["stop", "--workdir", workdir, "--no-backup"], { cwd: root, allowFailure: true, privateLog: join(privateDir, "stop.log") });
    if (networkCreated) run("docker", ["network", "rm", network], { cwd: root, allowFailure: true, privateLog: join(privateDir, "network-cleanup.log") });
    rmSync(workdir, { recursive: true, force: true });
  }
  mkdirSync(dirname(outputPath), { recursive: true });
  evidence.diagnostic = buildSafeIsolationDiagnostic({
    candidateSha: evidence.candidateSha,
    bootstrap: evidence.bootstrap,
    replay: evidence.replay,
    migrationCount: evidence.migrations,
    boundary,
    canonicalError,
    psqlDiagnostic,
    migrationComparison,
  });
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({
    ephemeralInfrastructure: networkCreated ? "PASS" : "FAIL",
    ...evidence.diagnostic,
    seed: evidence.seed,
    rawLogs: "runner-private-only",
  }, null, 2));
  if (
    evidence.bootstrap === "FAIL"
    || evidence.bootstrap === "NOT_RUN_INFRASTRUCTURE_FAILURE"
    || evidence.replay === "FAIL"
    || migrationComparison.result !== "MATCH"
  ) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
