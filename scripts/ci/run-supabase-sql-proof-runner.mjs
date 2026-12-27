import { createHash } from "node:crypto";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { formatTimingMarkdown, loadTimingBaseline, summarizeTimings } from "./ci-timing-report.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { createInvestigationSignatureId, recordInvestigationAttempts, resolveInvestigationCandidateIdentity } from "./validation-investigation-state.mjs";
import {
  WORKFLOW_STAGES,
  createEvidenceReport,
  finalizeWorkflowEvidence,
  initializeWorkflowEvidence,
  readExistingWorkflowStages,
  runCanonicalReset,
  stageRecord,
  verifyCanonicalSchemaSeed,
} from "./supabase-sql-proof-lifecycle.mjs";
import { repositoryRoot, evidencePath, logDirectory, pgtapDirectory, EVIDENCE_ARTIFACT, CONTRACT_MARKERS, MULTISESSION_PROOFS, SQL_PROOF_OBJECTS } from "./run-supabase-sql-proof-config.mjs";
import {
  extractPlan,
  normalizePath,
  sanitizePublicEvidenceText,
  mergeSqlProofDiagnosticFailure,
  proofPhase,
  proofLocation,
  proofMissingFunction,
  pgTapFailureAssertions,
  proofConstraint,
  proofErrorCode,
  proofRoutine,
  proofExpectedErrorAssertion,
  proofComparisonValues,
  sanitizeProofFailureExcerpt,
  parsePgTapOutput,
  validateSqlContractMarkerPlacement,
  inventorySqlProofs,
} from "./run-supabase-sql-proof-analysis.mjs";
import {
  runCommand,
  commandName,
  pgTapCounts,
  classifyProofFailure,
  pgtapCliPath,
  pgtapDiagnosticArgs,
  pgtapDiagnosticArgsForSchema,
  pgtapRuntimeSchemaQueryArgs,
  supabaseNetworkArgs,
  prioritizePaths,
} from "./run-supabase-sql-proof-process.mjs";

export function candidateSha(explicitSha) {
  const sha = String(explicitSha ?? process.env.CMM_SUPABASE_CANDIDATE_SHA ?? "").trim() || execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error(`Invalid candidate SHA: ${sha}`);
  const head = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  if (head.toLowerCase() !== sha.toLowerCase()) throw new Error(`Candidate SHA ${sha} does not match checked-out HEAD ${head}`);
  return sha;
}

export function baseRecord(path, category) {
  const content = readFileSync(resolve(repositoryRoot, path));
  return {
    path,
    category,
    contentSha256: createHash("sha256").update(content).digest("hex"),
    evidenceArtifact: EVIDENCE_ARTIFACT,
    status: "NOT_RUN",
    outcome: "NOT_RUN",
  };
}

export function migrationEvidence() {
  const directory = resolve(repositoryRoot, "apps/web/supabase/migrations");
  return readdirSync(directory)
    .filter((file) => /^\d{14}_.+\.sql$/.test(file))
    .sort()
    .map((file) => ({
      id: file.slice(0, 14),
      path: `apps/web/supabase/migrations/${file}`,
      contentSha256: createHash("sha256").update(readFileSync(resolve(directory, file))).digest("hex"),
    }));
}

export function assertEphemeralSupabaseTestEnvironment(env = process.env) {
  if (env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
      env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY") {
    throw new Error(
      "Destructive Supabase proofs require explicit ephemeral authorization; linked and production environments are never accepted.",
    );
  }
  const configuredUrl = String(env.SUPABASE_URL ?? env.SUPABASE_DB_URL ?? "").trim();
  if (configuredUrl) {
    let hostname;
    try {
      hostname = new URL(configuredUrl).hostname;
    } catch {
      throw new Error("Destructive Supabase proofs require a valid local ephemeral URL when a URL is configured.");
    }
    if (hostname !== "127.0.0.1" && hostname !== "localhost") {
      throw new Error("Destructive Supabase proofs refuse non-local Supabase URLs.");
    }
  }
  return true;
}

export function attestProofResult(record, result, validate) {
  if (result.code !== 0) {
    record.status = "INTEGRATION_PROOF";
    record.outcome = "FAIL";
    const failure = classifyProofFailure({ ...result, diagnostic: sanitizeProofFailureExcerpt(result.output) });
    record.failure = {
      ...failure,
      ...proofPhase(result.output),
      ...proofLocation(result.output),
      ...proofConstraint(result.output),
      ...proofErrorCode(result.output),
      ...proofRoutine(result.output),
      ...proofMissingFunction(result.output),
      ...proofExpectedErrorAssertion(result.output),
      ...(record.category === "PGTAP"
        ? { ...pgTapFailureAssertions(result.output), ...proofComparisonValues(result.output) }
        : {}),
    };
    if (record.category === "PGTAP") record.counts = pgTapCounts(result.output, record.expectedAssertions ?? null);
    const phase = proofPhase(result.output).phase;
    const location = proofLocation(result.output);
    const missingFunction = proofMissingFunction(result.output).missingFunction;
    record.reason = [
      `step=${record.category ?? "SQL_PROOF"}; command exited with ${result.code}`,
      `${result.signal ? ` (${result.signal})` : ""}${result.timedOut ? "; timeout=true" : ""}`,
      `${result.outputTruncated ? "; output_truncated=true" : ""}; category=${failure.category}; origin=${failure.origin}`,
      `${failure.sqlstate ? `; sqlstate=${failure.sqlstate}` : ""}${phase ? `; phase=${phase}` : ""}`,
      `${location.position ? `; position=${location.position}` : ""}${location.internalPosition ? `; internal_position=${location.internalPosition}` : ""}`,
      `${location.line ? `; line=${location.line}` : ""}${location.functionLine ? `; function_line=${location.functionLine}` : ""}`,
      `${missingFunction ? `; missing_function=${missingFunction}` : ""}; diagnostic=${sanitizeProofFailureExcerpt(result.output)}`,
    ].join("");
    throw new Error(record.reason);
  }
  try {
    record.status = "INTEGRATION_PROOF";
    record.outcome = "PASS";
    record.details = validate(result.output);
    if (record.category === "PGTAP" && record.details) {
      record.counts = {
        planned: record.details.planned ?? record.expectedAssertions ?? null,
        executed: record.details.executed ?? null,
        passed: record.details.passed ?? null,
        failed: record.details.failures ?? 0,
      };
    }
  } catch (error) {
    record.status = "INTEGRATION_PROOF";
    record.outcome = "FAIL";
    const diagnostic = error instanceof Error ? error.message : String(error);
    record.failure = {
      ...classifyProofFailure({ ...result, diagnostic }),
      ...proofPhase(`${result.output}\n${diagnostic}`),
      ...proofLocation(`${result.output}\n${diagnostic}`),
      ...proofConstraint(`${result.output}\n${diagnostic}`),
      ...proofErrorCode(`${result.output}\n${diagnostic}`),
      ...proofRoutine(`${result.output}\n${diagnostic}`),
      ...proofExpectedErrorAssertion(`${result.output}\n${diagnostic}`),
      ...(record.category === "PGTAP"
        ? { ...pgTapFailureAssertions(result.output), ...proofComparisonValues(result.output) }
        : {}),
    };
    if (record.category === "PGTAP") record.counts = pgTapCounts(result.output, record.expectedAssertions ?? null);
    const location = proofLocation(`${result.output}\n${diagnostic}`);
    record.reason = [
      `step=${record.category ?? "SQL_PROOF"}; category=${record.failure.category}; origin=${record.failure.origin}`,
      `${record.failure.sqlstate ? `; sqlstate=${record.failure.sqlstate}` : ""}${record.failure.phase ? `; phase=${record.failure.phase}` : ""}`,
      `${location.position ? `; position=${location.position}` : ""}${location.internalPosition ? `; internal_position=${location.internalPosition}` : ""}`,
      `${location.line ? `; line=${location.line}` : ""}${location.functionLine ? `; function_line=${location.functionLine}` : ""}`,
      `; diagnostic=${sanitizeProofFailureExcerpt(`${result.output}\n${diagnostic}`)}`,
    ].join("");
    throw new Error(record.reason);
  }
}

export function buildSqlInvestigationFailures(records = []) {
  return records.filter((record) => record.outcome === "FAIL").map((record) => {
    const signature = {
      phase: record.failure?.phase ?? record.category ?? "sql-proof",
      file: record.path,
      category: record.failure?.category ?? "UNKNOWN",
      sqlstate: record.failure?.sqlstate ?? null,
      errorCode: record.failure?.errorCode ?? null,
      constraint: record.failure?.constraint ?? null,
      failedAssertions: record.failure?.failedAssertions ?? null,
    };
    return { signature, signatureId: createInvestigationSignatureId(signature) };
  });
}

async function runProof(record, command, args, validate, commandRunner = runCommand) {
  const startedAt = Date.now();
  let result;
  try {
    result = await commandRunner(command, args, { logName: record.path.replaceAll("/", "__").replaceAll(".", "_") });
  } catch (error) {
    record.durationMs = Date.now() - startedAt;
    record.status = "DB_SEMANTICS_NOT_EXECUTED";
    record.outcome = "FAIL";
    record.failure = { category: "COMMAND_START_FAILED", origin: "PROCESS", sqlstate: null };
    record.reason = `step=${record.category ?? "SQL_PROOF"}; category=COMMAND_START_FAILED; origin=PROCESS; code=${error?.code ?? error?.name ?? "unknown"}`;
    throw new Error(`${record.path}: ${record.reason}`);
  }
  record.durationMs = Date.now() - startedAt;
  try {
    attestProofResult(record, result, validate);
  } catch (error) {
    if (record.category === "PGTAP" && result.code !== 0 && commandRunner === runCommand) {
      try {
        const diagnosticEnvironment = trustedCommandEnvironment(process.env, [psqlCommand()]);
        const dbUrl = resolveLocalDbUrl();
        const install = await commandRunner(psqlCommand(), pgtapInstallArgs(dbUrl), {
          env: diagnosticEnvironment,
          logName: `${record.path.replaceAll("/", "__").replaceAll(".", "_")}__pgtap_diagnostic_install`,
        });
        if (install.code !== 0) throw new Error("PGTAP_DIAGNOSTIC_EXTENSION_INSTALL_FAILED");
        const runtimeSchema = await commandRunner(psqlCommand(), pgtapRuntimeSchemaQueryArgs(dbUrl), {
          env: diagnosticEnvironment,
          logName: `${record.path.replaceAll("/", "__").replaceAll(".", "_")}__pgtap_runtime`,
        });
        const pgtapSchema = parsePgtapRuntimeSchema(runtimeSchema.output, runtimeSchema.code);
        const diagnostic = await commandRunner(psqlCommand(), pgtapDiagnosticArgsForSchema(record.path, dbUrl, pgtapSchema), {
          env: diagnosticEnvironment,
          logName: `${record.path.replaceAll("/", "__").replaceAll(".", "_")}__diagnostic`,
        });
        record.failure = { ...record.failure, pgtapRuntimeSchema: pgtapSchema };
        if (diagnostic.code !== 0) {
          const safeDiagnostic = sanitizeProofFailureExcerpt(diagnostic.output);
          record.failure = mergeSqlProofDiagnosticFailure(record.failure, { ...diagnostic, diagnostic: safeDiagnostic });
          record.reason = `${record.reason}; diagnostic_replay=${safeDiagnostic}`;
        }
      } catch (diagnosticError) {
        // Keep the original pg_prove failure when a verbose psql replay cannot run.
        const code = String(diagnosticError?.message ?? "");
        if (["PGTAP_RUNTIME_INSPECTION_FAILED", "PGTAP_EXTENSION_OR_PLAN_MISSING", "PGTAP_RUNTIME_SCHEMA_AMBIGUOUS"].includes(code)) {
          record.failure = { ...record.failure, diagnosticRuntime: code };
          record.reason = `${record.reason}; diagnostic_runtime=${code}`;
        }
      }
    }
    throw new Error(`${record.path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function writeReport(report) {
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export async function runSupabaseSqlProof({ sha, run = true, commandRunner = runCommand, writeReportImpl = writeReport, targets = null } = {}) {
  const candidate = candidateSha(sha);
  const priorStages = readExistingWorkflowStages(candidate, evidencePath);
  const report = createEvidenceReport(candidate, { inventorySqlProofs, prioritizePaths, baseRecord, migrationEvidence });
  if (priorStages.length > 0) report.workflowStages = WORKFLOW_STAGES.map((stage) => priorStages.find((entry) => entry.stage === stage) ?? stageRecord(stage));
  const configuredTargets = Array.isArray(targets)
    ? targets
    : String(process.env.CMM_SUPABASE_SQL_TARGETS ?? "").trim() === ""
      ? []
      : String(process.env.CMM_SUPABASE_SQL_TARGETS).split(",");
  const rawRequestedTargets = configuredTargets.map((value) => String(value ?? "").trim());
  if (rawRequestedTargets.length > 0 && rawRequestedTargets.some((value) => value === "")) {
    throw new Error("SQL proof target list contains an empty entry.");
  }
  const requestedTargets = rawRequestedTargets.map(normalizePath).filter(Boolean);
  if (requestedTargets.length > 0) {
    const uniqueTargets = [...new Set(requestedTargets)];
    const requestedSet = new Set(uniqueTargets);
    const inventory = inventorySqlProofs();
    const knownPaths = new Set([...inventory.pgtap, ...inventory.contracts, ...inventory.multisession]);
    const unknown = requestedTargets.filter((target) => !knownPaths.has(target));
    if (unknown.length > 0) {
      throw new Error(`Unknown SQL proof target(s): ${unknown.join(", ")}`);
    }
    report.selectionMode = "targeted";
    report.selectedTargets = uniqueTargets;
    report.records = report.records.filter((record) => requestedSet.has(record.path));
  } else {
    report.selectionMode = "full";
  }
  const records = report.records;
  if (!run) {
    writeReportImpl(report);
    return report;
  }
  if (commandRunner === runCommand) assertEphemeralSupabaseTestEnvironment();
  const unregistered = records.filter((record) => record.category === "UNREGISTERED_SQL_PROOF").map((record) => record.path);
  if (unregistered.length > 0) {
    report.outcome = "FAIL";
    report.firstFailure = { stage: "inventory", file: unregistered[0], category: "UNREGISTERED_SQL_PROOF", origin: "STATIC_INVENTORY" };
    writeReportImpl(report);
    throw new Error(`Unregistered SQL proof files: ${unregistered.join(", ")}`);
  }

  const failures = [];
  const networkArgs = supabaseNetworkArgs();
  let localDbUrl = null;
  let pgtapRuntimeSchema = null;
  if (commandRunner === runCommand && records.some((record) => record.category === "PGTAP")) {
    localDbUrl = resolveLocalDbUrl();
    const environment = trustedCommandEnvironment(process.env, [psqlCommand()]);
    const install = await commandRunner(psqlCommand(), pgtapInstallArgs(localDbUrl), {
      env: environment,
      logName: "pgtap_runtime_install",
    });
    if (install.code !== 0) throw new Error("PGTAP_RUNTIME_INSTALL_FAILED");
    const runtimeSchema = await commandRunner(psqlCommand(), pgtapRuntimeSchemaQueryArgs(localDbUrl), {
      env: environment,
      logName: "pgtap_runtime_schema",
    });
    pgtapRuntimeSchema = parsePgtapRuntimeSchema(runtimeSchema.output, runtimeSchema.code);
  }
  for (const record of records) {
    try {
      if (record.category === "PGTAP") {
        if (pgtapRuntimeSchema) record.pgtapRuntimeSchema = pgtapRuntimeSchema;
        const sql = readFileSync(resolve(repositoryRoot, record.path), "utf8");
        const expectedPlan = extractPlan(sql);
        record.expectedAssertions = expectedPlan;
        await runProof(record, commandName(), ["test", "db", "--workdir", "apps/web", "--local", ...networkArgs, "--debug", pgtapCliPath(record.path)], (output) => parsePgTapOutput(output, expectedPlan), commandRunner);
      } else if (record.category === "SQL_CONTRACT") {
        const sql = readFileSync(resolve(repositoryRoot, record.path), "utf8");
        const marker = CONTRACT_MARKERS.get(record.path);
        record.expectedMarker = sanitizePublicEvidenceText(marker);
        try {
          validateSqlContractMarkerPlacement(sql, marker);
        } catch (error) {
          record.status = "DB_SEMANTICS_NOT_EXECUTED";
          record.outcome = "FAIL";
          record.reason = sanitizePublicEvidenceText(error instanceof Error ? error.message : String(error));
          throw new Error(`${record.path}: ${record.reason}`);
        }
        if (commandRunner === runCommand) {
          localDbUrl ??= resolveLocalDbUrl();
        }
        const sqlCommand = commandRunner === runCommand ? psqlCommand() : commandName();
        const sqlArgs = commandRunner === runCommand
          ? ["-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-f", resolve(repositoryRoot, record.path), localDbUrl]
          : ["db", "query", "--workdir", "apps/web", "--local", ...networkArgs, sql];
        await runProof(record, sqlCommand, sqlArgs, (output) => {
          if (!output.includes(marker)) throw new Error("completion marker is absent from the PostgreSQL output");
          return { marker: sanitizePublicEvidenceText(marker) };
        }, commandRunner);
      } else if (record.category === "MULTISESSION") {
        const expectedOutput = MULTISESSION_PROOFS.get(record.path);
        await runProof(record, process.execPath, [record.path], (output) => {
          if (!expectedOutput.test(output)) throw new Error("completion marker is absent from the multi-session output");
          return { marker: sanitizePublicEvidenceText(expectedOutput.source) };
        }, commandRunner);
      }
    } catch (error) {
      failures.push(error);
      if (!report.firstFailure) {
        report.firstFailure = {
          stage: record.category ?? "SQL_PROOF",
          file: record.path,
          category: record.failure?.category ?? "PROOF_VALIDATION_FAILED",
          origin: record.failure?.origin ?? "UNPROVEN",
          ...(record.failure?.sqlstate ? { sqlstate: record.failure.sqlstate } : {}),
          ...(record.failure?.phase ? { phase: record.failure.phase } : {}),
          ...(record.failure?.constraint ? { constraint: record.failure.constraint } : {}),
          ...(record.failure?.errorCode ? { errorCode: record.failure.errorCode } : {}),
          ...(record.failure?.routine ? { routine: record.failure.routine } : {}),
          ...(record.failure?.failedAssertions ? { failedAssertions: record.failure.failedAssertions } : {}),
          ...(record.counts ? { counts: record.counts } : {}),
          evidenceArtifact: record.evidenceArtifact ?? EVIDENCE_ARTIFACT,
        };
      }
    }
  }

  const slowThresholdMs = Number(process.env.CMM_SQL_REGRESSION_THRESHOLD_MS ?? 30_000);
  const baselineDurationsMs = loadTimingBaseline();
  report.timingSummary = summarizeTimings(
    records.map((record) => ({
      name: record.path,
      category: record.category,
      outcome: record.outcome,
      durationMs: record.durationMs ?? 0,
    })),
    { slowThresholdMs, baselineDurationsMs },
  );
  if (commandRunner === runCommand && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${formatTimingMarkdown("Supabase SQL & Concurrency Proof Timings", report.timingSummary)}\n`,
      "utf8",
    );
  }

  if (failures.length > 0) {
    report.outcome = "FAIL";
    writeReportImpl(report);
    if (commandRunner === runCommand && process.env.GITHUB_ACTIONS !== "true" && process.env.CI !== "true") {
      try {
        const failedRecords = records.filter((record) => record.outcome === "FAIL");
        recordInvestigationAttempts({
          repositoryRoot,
          candidateIdentity: resolveInvestigationCandidateIdentity({ repositoryRoot, candidateSha: candidate, candidateScope: "WORKTREE_LIVE" }),
          failures: buildSqlInvestigationFailures(failedRecords),
          relevantFiles: failedRecords.map((record) => record.path),
          result: "FAIL",
          nextAction: "Resolve database or environment setup failures first; then reproduce only the selected SQL proof.",
        });
      } catch (error) {
        console.error(`[supabase-sql] local investigation state unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
    throw failures[0];
  }
  report.outcome = "PASS";
  writeReportImpl(report);
  return report;
}
