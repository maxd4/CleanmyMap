#!/usr/bin/env node

import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isValidProjectRef,
  parseSupabaseJson,
  projectMatches,
  resolveProjectRef,
  runSupabase,
} from "./audit-supabase-release.mjs";
import { reviewedMigrationApprovals, splitSqlStatements, stripSqlComments } from "./supabase-migration-sql.mjs";
import {
  ACTIONS_BY_CAUSE,
  classifyMigrationRisk,
  isSensitiveMigration,
  normalizeDryRunMigrations,
  normalizeHistory,
  readLocalMigrations,
  summarizeAdvisors,
} from "./supabase-migration-analysis.mjs";
export { classifyMigrationRisk, isSensitiveMigration, readLocalMigrations } from "./supabase-migration-analysis.mjs";
import { validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";
import { inventorySqlProofs, SQL_PROOF_OBJECTS } from "./run-supabase-sql-proof.mjs";
import { CANONICAL_PROOF_INPUTS, sqlProofDependencyEvidence } from "./supabase-sql-proof-lifecycle.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsRoot = path.join(repoRoot, "apps", "web", "supabase", "migrations");
const PREFLIGHT_STATUSES = Object.freeze(["ALIGNED", "READY_TO_APPLY", "BLOCKED", "DIVERGED"]);
const PUBLIC_ACTION_GRANT_GUARD_CUTOFF = "20270101000001";

const RESTRICTED_PUBLIC_TABLES = new Set([
  "public.actions",
  "public.action_organizers",
  "public.trash_spotter_spots",
]);
const RESTRICTED_PUBLIC_ROLES = new Set(["public", "anon", "authenticated"]);
const PRIVATE_ACTION_COLUMNS = new Set([
  "notes",
  "preparation_data",
  "creation_origin",
  "created_by_clerk_id",
  "organizer_clerk_id",
  "user_id",
  "hidden_by_clerk_id",
  "hidden_reason",
  "cancelled_by_clerk_id",
  "cancellation_reason",
  "client_request_id",
  "client_request_fingerprint",
  "creation_request_id",
  "school_context_confirmed_by_clerk_id",
  "review_decided_by_clerk_id",
  "review_reason",
  "review_operation_id",
  "cleanmymap_collaboration_confirmed_by_clerk_id",
]);

function normalizedSqlIdentifier(value) {
  return String(value ?? "").trim().replaceAll('"', "").toLowerCase();
}

function parseGrantStatement(statement) {
  const match = statement.match(/^\s*grant\s+(?<privileges>[\s\S]+?)\s+on\s+(?:table\s+)?(?<targets>[\s\S]+?)\s+to\s+(?<roles>[\s\S]+?)(?:\s+with\s+grant\s+option)?\s*$/i);
  if (!match) return null;
  const targets = match.groups.targets.split(",").map((target) => normalizedSqlIdentifier(target).replace(/^only\s+/u, ""));
  const roles = match.groups.roles.split(",").map((role) => normalizedSqlIdentifier(role).replace(/^(?:group|role)\s+/u, ""));
  const privileges = match.groups.privileges.toLowerCase();
  const targetRoles = roles.filter((role) => RESTRICTED_PUBLIC_ROLES.has(role));
  if (targetRoles.length === 0) return null;
  const guardedTargets = targets.filter((target) => RESTRICTED_PUBLIC_TABLES.has(target));
  if (guardedTargets.length === 0) return null;

  const issues = [];
  for (const table of guardedTargets) {
    const tableGrant = /(?:^|,)\s*all(?:\s+privileges)?(?:\s*\([^)]*\))?\s*(?=,|$)/u.test(privileges)
      || /(?:^|,)\s*select\s*(?=,|$)/u.test(privileges);
    if (tableGrant) issues.push(`${table}: GRANT ${privileges.toUpperCase()} to ${targetRoles.join(", ")}`);

    for (const columnSelect of privileges.matchAll(/\bselect\s*\((?<columns>[^)]*)\)/gu)) {
      const forbidden = columnSelect.groups.columns.split(",")
        .map((column) => normalizedSqlIdentifier(column))
        .filter((column) => PRIVATE_ACTION_COLUMNS.has(column));
      if (forbidden.length > 0) issues.push(`${table}: GRANT SELECT on restricted column(s) ${[...new Set(forbidden)].join(", ")} to ${targetRoles.join(", ")}`);
    }

    if (table === "public.trash_spotter_spots") {
      const mutations = privileges.split(",").map((privilege) => privilege.trim()).filter((privilege) => ["insert", "update", "delete"].includes(privilege));
      if (mutations.length > 0) issues.push(`${table}: GRANT ${mutations.join(", ").toUpperCase()} to ${targetRoles.join(", ")}`);
    }
  }
  return issues;
}

function dynamicGrantStatements(sql) {
  const statements = [];
  const executeFormat = /\bexecute\s+format\s*\(\s*'((?:''|[^'])*)'([\s\S]*?)\)\s*;?/giu;
  for (const match of sql.matchAll(executeFormat)) {
    const template = match[1].replaceAll("''", "'");
    const formatArguments = [...match[2].matchAll(/'((?:''|[^'])*)'/gu)].map((argument) => argument[1].replaceAll("''", "'"));
    let argumentIndex = 0;
    const expanded = template.replace(/%[sIL]/gu, () => formatArguments[argumentIndex++] ?? "__unknown_dynamic_value__");
    const call = `${expanded} ${match[2]}`;
    if (/\bgrant\b/iu.test(template)
      && [...RESTRICTED_PUBLIC_TABLES].some((table) => new RegExp(`\\b${table.replace(".", "\\.")}\\b`, "iu").test(call))
      && [...RESTRICTED_PUBLIC_ROLES].some((role) => new RegExp(`\\b${role}\\b`, "iu").test(call))) {
      statements.push(expanded);
    }
  }
  return statements;
}

export function restrictedPublicGrantIssues(sql = "") {
  const executableSql = stripSqlComments(String(sql));
  const issues = [];
  for (const statement of splitSqlStatements(executableSql)) {
    issues.push(...(parseGrantStatement(statement) ?? []));
  }
  for (const statement of dynamicGrantStatements(executableSql)) {
    const parsedIssues = parseGrantStatement(statement);
    if (parsedIssues?.length) issues.push(...parsedIssues.map((issue) => `dynamic EXECUTE: ${issue}`));
    else if (/\bgrant\s+(?:select|all(?:\s+privileges)?)\b/iu.test(statement)) {
      const table = [...RESTRICTED_PUBLIC_TABLES].find((candidate) => statement.includes(candidate));
      if (table) issues.push(`dynamic EXECUTE: ${table}: GRANT targets restricted public access`);
    }
  }
  return [...new Set(issues)];
}

function pendingPublicGrantViolations(pendingAnalyses, root) {
  const violations = [];
  for (const analysis of pendingAnalyses) {
    if (analysis.id <= PUBLIC_ACTION_GRANT_GUARD_CUTOFF) continue;
    if (!analysis.file) {
      violations.push({ migrationId: analysis.id ?? "UNKNOWN_MIGRATION", issues: ["pending SQL file metadata is missing"] });
      continue;
    }
    const migrationPath = path.join(root, "apps", "web", "supabase", "migrations", analysis.file);
    if (!fs.existsSync(migrationPath)) {
      violations.push({ migrationId: analysis.id, issues: [`cannot read pending SQL file ${analysis.file}`] });
      continue;
    }
    const issues = restrictedPublicGrantIssues(fs.readFileSync(migrationPath, "utf8"));
    if (issues.length > 0) violations.push({ migrationId: analysis.id, issues });
  }
  return violations;
}

export const READ_ONLY_COMMANDS = Object.freeze([
  ["projects", "list", "--output", "json"],
  ["branches", "list", "--project-ref", "<linked-ref>", "--output", "json"],
  ["migration", "list", "--project-ref=<linked-ref>", "--output-format", "json"],
  ["db", "push", "--dry-run", "--project-ref=<linked-ref>", "--output-format", "json"],
  ["db", "advisors", "--linked", "--project-ref=<linked-ref>", "--type", "security", "--level", "info", "--fail-on", "none", "--output-format", "json"],
  ["db", "advisors", "--linked", "--project-ref=<linked-ref>", "--type", "performance", "--level", "info", "--fail-on", "none", "--output-format", "json"],
]);

export const PREFLIGHT_SUCCESS_STATUSES = Object.freeze(["ALIGNED", "READY_TO_APPLY"]);

export function preflightExitCode(status) {
  return PREFLIGHT_SUCCESS_STATUSES.includes(status) ? 0 : 2;
}

export function firstBlockingMigration(pending = [], analyses = [], causes = []) {
  const explicitCause = causes.find((cause) => cause.migrationId && pending.includes(cause.migrationId));
  if (explicitCause) return explicitCause.migrationId;
  const risky = analyses.find((entry) => pending.includes(entry.id)
    && (entry.destructive || entry.dataMutation || entry.reviewRequired || entry.forwardDependencies?.length || entry.sqlContractIssues?.length));
  if (risky) return risky.id;
  return causes.length > 0 ? "GLOBAL" : "NONE";
}

export function actionRequiredForCauses(causes = []) {
  return causes.map((cause) => ACTIONS_BY_CAUSE[cause.code] ?? "Analyser la cause indiquée et obtenir une validation explicite avant mutation.")[0] ?? "Aucune action requise.";
}

function normalizedFileSha256(filePath) {
  const normalized = fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
  return createHash("sha256").update(normalized).digest("hex");
}

export function proofFilesForMigration(analysis, root = repoRoot, providedInventory = null) {
  const inventory = providedInventory ?? inventorySqlProofs(root);
  const canonicalProofs = [...inventory.pgtap, ...inventory.contracts, ...inventory.multisession];
  const modifiedObjects = new Set(analysis.modifiedObjects ?? analysis.createdObjects ?? []);
  if (modifiedObjects.size === 0) return canonicalProofs;

  const mappings = [...SQL_PROOF_OBJECTS.entries()]
    .filter(([proofPath]) => canonicalProofs.includes(proofPath));
  const knownObjects = new Set(mappings.flatMap(([, objects]) => objects));
  const unresolved = [...modifiedObjects].some((objectName) => !knownObjects.has(objectName));
  if (unresolved) return canonicalProofs;

  return mappings
    .filter(([, objects]) => objects.some((objectName) => modifiedObjects.has(objectName)))
    .map(([proofPath]) => proofPath);
}

/** Resolve the proof inputs once for both the migration queue and CI target selection. */
export function resolveSqlProofPlan(analyses = [], { root = repoRoot, extraProofPaths = [] } = {}) {
  const inventory = inventorySqlProofs(root);
  const requiredByMigration = analyses.map((analysis) => {
    const scopedContract = reviewedMigrationApprovals.find((entry) => entry.kind === "SCOPED_INTEGRATION_CONTRACT"
      && entry.id === analysis.id && entry.path === `apps/web/supabase/migrations/${analysis.file}`
      && entry.sha256 === analysis.sqlSha256 && typeof entry.justification === "string" && entry.justification.trim()
      && Array.isArray(entry.proofs) && entry.proofs.length > 0
      && entry.proofs.every((proof) => typeof proof.path === "string" && /^[0-9a-f]{64}$/i.test(proof.sha256)));
    const declared = (scopedContract?.proofs ?? analysis.approval?.proofs ?? []).map((proof) => proof.path);
    const proofPaths = [...new Set([...(declared.length > 0 ? declared : proofFilesForMigration(analysis, root, inventory)), ...extraProofPaths])].sort();
    return { migrationId: analysis.id ?? "UNKNOWN_MIGRATION", proofPaths };
  });
  const requiredTargets = [...new Set(requiredByMigration.flatMap(({ proofPaths }) => proofPaths))].sort();
  const missingTargets = requiredTargets.filter((file) => !fs.existsSync(path.join(root, file)));
  return { requiredByMigration, requiredTargets, missingTargets };
}

export function buildSensitiveExpectedDigests(
  sensitiveAnalyses = [],
  { allAnalyses = [], pendingIds = [], root = repoRoot, extraProofPaths = [] } = {},
) {
  const digests = {};
  const missingFiles = [];
  const missingProofDeclarations = [];
  const byId = new Map(allAnalyses.map((entry) => [entry.id, entry]));
  const proofPlan = resolveSqlProofPlan(sensitiveAnalyses, { root, extraProofPaths });

  const addFileDigest = (relPath) => {
    const abs = path.join(root, relPath);
    if (!fs.existsSync(abs)) {
      missingFiles.push(relPath);
      return false;
    }
    digests[relPath] = normalizedFileSha256(abs);
    return true;
  };

  for (const analysis of sensitiveAnalyses) {
    const migrationPath = analysis.approval?.path ?? (analysis.file ? `apps/web/supabase/migrations/${analysis.file}` : "");
    if (!migrationPath) {
      missingFiles.push(analysis.id ?? "UNKNOWN_MIGRATION");
    } else {
      addFileDigest(migrationPath);
    }
    for (const depId of analysis.dependencyMigrations ?? []) {
      const depEntry = byId.get(depId);
      const depPath = depEntry?.approval?.path ?? (depEntry?.file ? `apps/web/supabase/migrations/${depEntry.file}` : "");
      if (depPath) addFileDigest(depPath);
    }
    for (const pendingId of pendingIds) {
      const pendingDep = byId.get(pendingId);
      const pendingPath = pendingDep?.approval?.path ?? (pendingDep?.file ? `apps/web/supabase/migrations/${pendingDep.file}` : "");
      if (pendingPath) addFileDigest(pendingPath);
    }
    const allProofPaths = proofPlan.requiredByMigration.find(({ migrationId }) => migrationId === analysis.id)?.proofPaths ?? [];
    if (allProofPaths.length === 0) {
      missingProofDeclarations.push(analysis.id);
    }
    for (const proofPath of allProofPaths) {
      addFileDigest(proofPath);
    }
  }
  for (const inputPath of CANONICAL_PROOF_INPUTS) addFileDigest(inputPath);
  for (const dep of sqlProofDependencyEvidence(proofPlan.requiredTargets, root)) {
    digests[dep.path] = dep.contentSha256;
  }
  return {
    digests,
    missingFiles: [...new Set(missingFiles)],
    missingProofDeclarations: [...new Set(missingProofDeclarations)],
    requiredProofTargets: proofPlan.requiredTargets,
    missingProofTargets: proofPlan.missingTargets,
  };
}

export function readEvidencePayload({ argv = [], env = {} } = {}, root = repoRoot) {
  const explicitPaths = argv.filter((arg) => arg.startsWith("--evidence=")).map((arg) => arg.slice("--evidence=".length)).filter(Boolean);
  const configuredPath = String(env.CMM_SUPABASE_EVIDENCE_PATH ?? "").trim();
  const candidates = explicitPaths.length > 0
    ? explicitPaths
    : [configuredPath, "artifacts/ci/supabase-sql-evidence.json", "artifacts/ci-public-evidence/evidence/supabase-sql.json"].filter(Boolean);
  const payloads = [];
  const seenPaths = new Set();
  for (const candidate of candidates) {
    const abs = path.isAbsolute(candidate) ? candidate : path.join(root, candidate);
    const resolved = path.resolve(abs);
    if (seenPaths.has(resolved)) continue;
    seenPaths.add(resolved);
    if (!fs.existsSync(resolved)) {
      if (explicitPaths.length > 0 || candidate === configuredPath) return null;
      continue;
    }
    try {
      payloads.push(JSON.parse(fs.readFileSync(resolved, "utf8")));
    } catch {
      return null;
    }
  }
  if (payloads.length === 0) return null;
  return payloads.length === 1 ? payloads[0] : payloads;
}

export function evaluatePreflight({
  projectRef,
  projectMatched = false,
  authSource = "UNKNOWN",
  history,
  dryRunIds = [],
  analyses = [],
  advisors = { rlsFindings: [], actionableSecurity: [], actionablePerformance: [], criticalSecurity: [], criticalPerformance: [], regressions: [] },
  commandFailures = [],
  evidence = null,
  expectedDigests = null,
  extraProofPaths = [],
  verifyGitHubRun,
  root = repoRoot,
} = {}) {
  const causes = [];
  const pending = history?.pending ?? [];
  if (!isValidProjectRef(projectRef) || !projectMatched || authSource === "UNKNOWN") {
    causes.push({ code: "CLI_AUTH_OR_TARGET_UNVERIFIED", detail: "CLI authentication or linked project identity is not proven." });
  }
  if (commandFailures.length > 0) {
    causes.push(...commandFailures.map((failure) => ({ code: "CLI_COMMAND_FAILED", detail: failure })));
  }
  if (history && !history.aligned) {
    causes.push({ code: "MIGRATION_HISTORY_DIVERGED", detail: "Local and remote migration order/pairs are not a canonical prefix." });
  }
  if (history && dryRunIds.join(",") !== pending.join(",")) {
    causes.push({ code: "DRY_RUN_MISMATCH", detail: "db push --dry-run does not describe exactly the canonical pending queue." });
  }
  const pendingAnalyses = analyses.filter((entry) => pending.includes(entry.id));
  const publicGrantViolations = pendingPublicGrantViolations(pendingAnalyses, root);
  const publicGrantViolationsById = new Map(publicGrantViolations.map((violation) => [violation.migrationId, violation]));
  for (const analysis of pendingAnalyses) {
    const publicGrantViolation = publicGrantViolationsById.get(analysis.id);
    if (publicGrantViolation) causes.push({
      code: "PUBLIC_ACTION_GRANT_REVIEW_REQUIRED",
      migrationId: analysis.id,
      detail: `Migration grants access beyond the public action data boundary: ${publicGrantViolation.issues.join("; ")}`,
    });
    if (analysis.destructive || analysis.dataMutation) {
      causes.push({ code: "MIGRATION_DATA_RISK", migrationId: analysis.id, detail: `${analysis.id} contains data-mutating or destructive SQL.` });
    }
    if (analysis.reviewRequired) {
      causes.push({ code: "MIGRATION_REVIEW_REQUIRED", migrationId: analysis.id, detail: `${analysis.id} contains SQL whose execution timing cannot be classified safely.` });
    }
    if (analysis.forwardDependencies?.length) {
      causes.push({ code: "SQL_FORWARD_DEPENDENCY", migrationId: analysis.id, dependencies: analysis.forwardDependencies, detail: `${analysis.id} references objects created by a later migration.` });
    }
  }
  const sensitiveAnalyses = pendingAnalyses.filter(isSensitiveMigration);
  let sensitiveProofStatus = "NOT_REQUIRED";
  let requiredProofTargets = [];
  let missingProofTargets = [];
  if (sensitiveAnalyses.length > 0) {
    const digestSource = expectedDigests
      ? { digests: expectedDigests, missingFiles: [], missingProofDeclarations: [], requiredProofTargets: [], missingProofTargets: [] }
      : buildSensitiveExpectedDigests(sensitiveAnalyses, { allAnalyses: analyses, pendingIds: pending, root, extraProofPaths });
    requiredProofTargets = digestSource.requiredProofTargets ?? [];
    missingProofTargets = digestSource.missingProofTargets ?? [];
    if (digestSource.missingProofDeclarations.length > 0) {
      sensitiveProofStatus = "BLOCKED";
      causes.push({
        code: "SENSITIVE_PROOF_INVALID",
        migrationId: digestSource.missingProofDeclarations[0],
        detail: `Sensitive migration(s) lack required PostgreSQL/RLS/trigger/concurrency proof declarations: ${digestSource.missingProofDeclarations.join(", ")}`,
      });
    } else if (digestSource.missingFiles.length > 0) {
      sensitiveProofStatus = "BLOCKED";
      causes.push({
        code: "SENSITIVE_PROOF_INVALID",
        migrationId: sensitiveAnalyses[0].id,
        detail: `Missing canonical proof input(s): ${digestSource.missingFiles.join(", ")}`,
      });
    } else {
      const proofResult = validateEphemeralEvidence({
        evidence,
        expectedDigests: digestSource.digests,
        pendingIds: pending,
        verifyGitHubRun,
      });
      if (!proofResult.valid) {
        sensitiveProofStatus = "BLOCKED";
        causes.push({
          code: "SENSITIVE_PROOF_INVALID",
          migrationId: sensitiveAnalyses[0].id,
          detail: proofResult.reason,
        });
      } else {
        sensitiveProofStatus = "PASS";
      }
    }
  }
  if (pending.length > 0 && (advisors.criticalSecurity?.length || advisors.criticalPerformance?.length)) {
    causes.push({ code: "SECURITY_ADVISOR_CRITICAL", detail: `${(advisors.criticalSecurity?.length ?? 0) + (advisors.criticalPerformance?.length ?? 0)} critical Advisor finding(s) require resolution.` });
  }
  if (pending.length > 0 && advisors.regressions?.length) {
    causes.push({ code: "ADVISOR_REGRESSION", detail: `${advisors.regressions.length} Advisor regression(s) are explicitly attributed to the pending lot.` });
  }
  const migrationRiskCounts = { ORDINARY: 0, SENSITIVE: 0, REVIEW_REQUIRED: 0 };
  const restrictedGrantMigrationIds = new Set(publicGrantViolations.map(({ migrationId }) => migrationId));
  for (const analysis of pendingAnalyses) migrationRiskCounts[restrictedGrantMigrationIds.has(analysis.id)
    ? "REVIEW_REQUIRED" : analysis.riskClass ?? classifyMigrationRisk(analysis)] += 1;
  for (const analysis of pendingAnalyses) {
    if (analysis.sqlContractIssues?.length) {
      causes.push({ code: "SQL_CONTRACT_INCOMPATIBLE", migrationId: analysis.id, contracts: analysis.sqlContractIssues, detail: `${analysis.id} removes SQL contracts used by existing application consumers.` });
    }
  }
  let status = "READY_TO_APPLY";
  if (causes.some((cause) => cause.code === "MIGRATION_HISTORY_DIVERGED" || cause.code === "DRY_RUN_MISMATCH")) status = "DIVERGED";
  else if (causes.length > 0) status = "BLOCKED";
  else if (pending.length === 0) status = "ALIGNED";
  return {
    status,
    causes,
    pending,
    projectRef,
    pendingCount: pending.length,
    sensitivePendingCount: sensitiveAnalyses.length,
    sensitiveProofStatus,
    requiredProofTargets,
    missingProofTargets,
    migrationRiskCounts,
    firstBlockingMigration: firstBlockingMigration(pending, analyses, causes),
    actionRequired: actionRequiredForCauses(causes),
  };
}

function cliAuthSource(env = process.env) {
  if (String(env.SUPABASE_ACCESS_TOKEN ?? "").trim()) return "ENV_SECRET";
  return "NATIVE_CREDENTIAL_STORE";
}

function readApplicationSource() {
  const sourceRoot = path.join(repoRoot, "apps", "web", "src");
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(entryPath);
      else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) files.push(fs.readFileSync(entryPath, "utf8"));
    }
  };
  visit(sourceRoot);
  return files.join("\n");
}

export function buildReadOnlyCommandArgs(projectRef) {
  return READ_ONLY_COMMANDS.map((args) => args.map((arg) => arg.replaceAll("<linked-ref>", projectRef)));
}

export function runPreflight({ argv = process.argv.slice(2), env = process.env, runner = runSupabase, migrationRoot = migrationsRoot } = {}) {
  if (!argv.includes("--dry-run")) throw new Error("--dry-run is mandatory; this preflight has no mutating mode.");
  const projectRef = resolveProjectRef({ argv, env });
  const localEntries = readLocalMigrations(migrationRoot, { applicationSource: readApplicationSource() });
  const commands = buildReadOnlyCommandArgs(projectRef);
  const run = (args) => runner(args);
  const projectsParsed = runAndParseWithRunner(run, commands[0], "Supabase projects list");
  const projectsResult = projectsParsed.result;
  const projects = projectsParsed.payload;
  const projectMatched = projectMatches(projects, projectRef);
  const parsed = commands.slice(1).map((args, index) => {
    const label = ["Supabase branches list", "Supabase migration list", "Supabase db push dry-run", "Supabase security advisors", "Supabase performance advisors"][index];
    return { label, ...runAndParseWithRunner(run, args, label) };
  });
  const [branches, historyResult, dryRun, security, performance] = parsed;
  const history = historyResult.payload ? normalizeHistory(localEntries, historyResult.payload) : undefined;
  const dryRunIds = dryRun.payload ? normalizeDryRunMigrations(dryRun.payload) : [];
  const advisors = security.payload && performance.payload
    ? summarizeAdvisors(security.payload, performance.payload)
    : { rlsFindings: [], actionableSecurity: [], actionablePerformance: [], criticalSecurity: [], criticalPerformance: [], regressions: [] };
  const commandFailures = [projectsParsed, ...parsed]
    .filter((entry) => entry.result?.status !== 0 || entry.error)
    .map((entry) => entry.label ?? "Supabase projects list");
  const extraProofPaths = argv.filter((arg) => arg.startsWith("--proof=")).map((arg) => arg.slice("--proof=".length)).filter(Boolean);
  const summary = evaluatePreflight({
    projectRef,
    projectMatched,
    authSource: projectMatched && projectsResult.status === 0 ? cliAuthSource(env) : "UNKNOWN",
    history,
    dryRunIds,
    analyses: localEntries,
    advisors,
    commandFailures,
    evidence: readEvidencePayload({ argv, env }),
    extraProofPaths,
  });
  return {
    ...summary,
    authSource: projectMatched && projectsResult.status === 0 ? cliAuthSource(env) : "UNKNOWN",
    localCount: localEntries.length,
    remoteAppliedCount: history?.remoteIds.length ?? 0,
    dryRunIds,
    pendingExecutedDmlCount: localEntries.filter((entry) => history?.pending?.includes(entry.id) && entry.dataMutation).length,
    pendingReviewedBackfillCount: localEntries.filter((entry) => history?.pending?.includes(entry.id) && entry.reviewedDataMutation).length,
    pendingReviewRequiredCount: localEntries.filter((entry) => history?.pending?.includes(entry.id) && entry.reviewRequired).length,
    pendingEmbeddedFunctionDmlCount: localEntries.filter((entry) => history?.pending?.includes(entry.id) && entry.embeddedDml).length,
    pendingSqlContractIssueCount: localEntries.reduce((count, entry) => count + (history?.pending?.includes(entry.id) ? entry.sqlContractIssues?.length ?? 0 : 0), 0),
    advisors: {
      securityCount: advisors.securityCount ?? 0,
      performanceCount: advisors.performanceCount ?? 0,
      rlsCount: advisors.rlsFindings?.length ?? 0,
      actionableSecurityCount: advisors.actionableSecurity?.length ?? 0,
      actionablePerformanceCount: advisors.actionablePerformance?.length ?? 0,
      criticalSecurityCount: advisors.criticalSecurity?.length ?? 0,
      criticalPerformanceCount: advisors.criticalPerformance?.length ?? 0,
      regressionCount: advisors.regressions?.length ?? 0,
      historicalSecurityCount: advisors.historicalSecurity?.length ?? 0,
      historicalPerformanceCount: advisors.historicalPerformance?.length ?? 0,
    },
    branchesRead: branches.result?.status === 0,
    remoteWrites: "NONE",
  };
}

function runAndParseWithRunner(runner, args, label) {
  const result = runner(args);
  if (result.status !== 0) return { result, payload: undefined, error: `${label} failed` };
  try {
    return { result, payload: parseSupabaseJson(result, label) };
  } catch (error) {
    return { result, payload: undefined, error: error instanceof Error ? error.message : String(error) };
  }
}

function printSummary(summary) {
  console.log(`PREFLIGHT_MODE: DRY_RUN`);
  console.log(`PREFLIGHT_STATUS: ${summary.status}`);
  printMigrationSummary(summary);
  printProofSummary(summary);
  printAdvisorSummary(summary.advisors);
  console.log(`FIRST_BLOCKING_MIGRATION: ${summary.firstBlockingMigration}`);
  console.log(`ACTION_REQUIRED: ${summary.actionRequired}`);
  console.log(`REMOTE_WRITES: ${summary.remoteWrites}`);
  for (const cause of summary.causes) console.log(`CAUSE: ${cause.code} — ${cause.detail}`);
}

function printMigrationSummary(summary) {
  console.log(`SUPABASE_PROJECT_REF: ${summary.projectRef || "UNKNOWN"}`);
  console.log(`CLI_AUTH: ${summary.authSource === "UNKNOWN" ? "BLOCKED" : "PASS"}`);
  console.log(`CLI_AUTH_SOURCE: ${summary.authSource}`);
  console.log(`LOCAL_MIGRATIONS: ${summary.localCount}`);
  console.log(`REMOTE_APPLIED_MIGRATIONS: ${summary.remoteAppliedCount}`);
  console.log(`PENDING_MIGRATIONS: ${summary.pendingCount}`);
  for (const migration of summary.pending) console.log(`PENDING: ${migration}`);
  console.log(`DRY_RUN_MIGRATIONS: ${summary.dryRunIds.length}`);
  console.log(`PENDING_EXECUTED_DML: ${summary.pendingExecutedDmlCount ?? 0}`);
  console.log(`PENDING_REVIEWED_BACKFILLS: ${summary.pendingReviewedBackfillCount ?? 0}`);
  console.log(`PENDING_REVIEW_REQUIRED: ${summary.pendingReviewRequiredCount ?? 0}`);
  console.log(`PENDING_EMBEDDED_FUNCTION_DML: ${summary.pendingEmbeddedFunctionDmlCount ?? 0}`);
  console.log(`PENDING_SQL_CONTRACT_ISSUES: ${summary.pendingSqlContractIssueCount ?? 0}`);
  console.log(`SENSITIVE_PENDING_MIGRATIONS: ${summary.sensitivePendingCount ?? 0}`);
}

function printProofSummary(summary) {
  console.log(`MIGRATION_RISK_CLASSES: ORDINARY=${summary.migrationRiskCounts?.ORDINARY ?? 0} `
    + `SENSITIVE=${summary.migrationRiskCounts?.SENSITIVE ?? 0} `
    + `REVIEW_REQUIRED=${summary.migrationRiskCounts?.REVIEW_REQUIRED ?? 0}`);
  console.log(`SENSITIVE_PROOF_STATUS: ${summary.sensitiveProofStatus ?? "NOT_REQUIRED"}`);
  console.log(`REQUIRED_SQL_PROOF_TARGETS: ${summary.requiredProofTargets?.join(",") || "NONE"}`);
  console.log(`MISSING_SQL_PROOF_TARGETS: ${summary.missingProofTargets?.join(",") || "NONE"}`);
}

function printAdvisorSummary(advisors) {
  console.log(`SECURITY_ADVISOR_FINDINGS: ${advisors.securityCount}`);
  console.log(`RLS_FINDINGS: ${advisors.rlsCount}`);
  console.log(`PERFORMANCE_ADVISOR_FINDINGS: ${advisors.performanceCount}`);
  console.log(`CRITICAL_ADVISOR_FINDINGS: ${(advisors.criticalSecurityCount ?? 0) + (advisors.criticalPerformanceCount ?? 0)}`);
  console.log(`ADVISOR_REGRESSIONS: ${advisors.regressionCount ?? 0}`);
  console.log(`HISTORICAL_ADVISOR_WARNINGS: ${(advisors.historicalSecurityCount ?? 0) + (advisors.historicalPerformanceCount ?? 0)}`);
}

function main() {
  try {
    const summary = runPreflight();
    printSummary(summary);
    process.exitCode = PREFLIGHT_STATUSES.includes(summary.status) ? preflightExitCode(summary.status) : 2;
  } catch (error) {
    console.error("PREFLIGHT_STATUS: BLOCKED");
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
