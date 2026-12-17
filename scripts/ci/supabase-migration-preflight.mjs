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
import { findRlsContractFindings } from "../../apps/web/scripts/supabase-security-advisors.mjs";
import { classifyMigrationSql, findSqlContractCompatibilityIssues, reviewedMigrationApprovals, splitSqlStatements, stripSqlComments } from "./supabase-migration-sql.mjs";
import { validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";
import { inventorySqlProofs, SQL_PROOF_OBJECTS } from "./run-supabase-sql-proof.mjs";
import { CANONICAL_PROOF_INPUTS, sqlProofDependencyEvidence } from "./supabase-sql-proof-lifecycle.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsRoot = path.join(repoRoot, "apps", "web", "supabase", "migrations");
const migrationFilePattern = /^(\d{14})_(.+)\.sql$/;
const PREFLIGHT_STATUSES = Object.freeze(["ALIGNED", "READY_TO_APPLY", "BLOCKED", "DIVERGED"]);

export const READ_ONLY_COMMANDS = Object.freeze([
  ["projects", "list", "--output", "json"],
  ["branches", "list", "--project-ref", "<linked-ref>", "--output", "json"],
  ["migration", "list", "--project-ref=<linked-ref>", "--output-format", "json"],
  ["db", "push", "--dry-run", "--project-ref=<linked-ref>", "--output-format", "json"],
  ["db", "advisors", "--linked", "--project-ref=<linked-ref>", "--type", "security", "--level", "info", "--fail-on", "none", "--output-format", "json"],
  ["db", "advisors", "--linked", "--project-ref=<linked-ref>", "--type", "performance", "--level", "info", "--fail-on", "none", "--output-format", "json"],
]);

function normalizeMigrationId(value) {
  const match = String(value ?? "").match(/^(\d{14})(?:_|$)/);
  return match?.[1] ?? "";
}

function migrationIdFromValue(value) {
  if (typeof value === "string") return normalizeMigrationId(value);
  if (!value || typeof value !== "object") return "";
  return normalizeMigrationId(value.version ?? value.id ?? value.name ?? value.migration);
}

function migrationRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.migrations)) return payload.migrations;
  return [];
}

function advisorFindings(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ["results", "advisors", "findings", "issues", "data"]) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

function findingLevel(finding) {
  return String(finding?.level ?? finding?.severity ?? "").trim().toUpperCase();
}

function isCriticalFinding(finding) {
  return finding?.critical === true || ["ERROR", "CRITICAL", "FATAL"].includes(findingLevel(finding));
}

function isExplicitRegression(finding) {
  return finding?.regression === true
    || finding?.introducedByLot === true
    || finding?.currentBatch === true
    || ["pending", "current", "lot"].includes(String(finding?.introducedBy ?? "").toLowerCase());
}

function summarizeAdvisors(securityPayload, performancePayload) {
  const security = advisorFindings(securityPayload);
  const performance = advisorFindings(performancePayload);
  const rls = findRlsContractFindings(JSON.stringify(securityPayload ?? []));
  const actionableSecurity = security.filter((finding) => ["WARN", "ERROR", "CRITICAL"].includes(findingLevel(finding)));
  const actionablePerformance = performance.filter((finding) => ["WARN", "ERROR", "CRITICAL"].includes(findingLevel(finding)));
  const criticalSecurity = security.filter(isCriticalFinding);
  const criticalPerformance = performance.filter(isCriticalFinding);
  const regressions = [...security, ...performance].filter(isExplicitRegression);
  return {
    securityCount: security.length,
    performanceCount: performance.length,
    rlsFindings: rls,
    actionableSecurity,
    actionablePerformance,
    criticalSecurity,
    criticalPerformance,
    regressions,
    historicalSecurity: actionableSecurity.filter((finding) => !isCriticalFinding(finding) && !isExplicitRegression(finding)),
    historicalPerformance: actionablePerformance.filter((finding) => !isCriticalFinding(finding) && !isExplicitRegression(finding)),
  };
}

function extractCreatedObjects(sql) {
  const objects = [];
  const patterns = [
    /\bcreate\s+(?:or\s+replace\s+)?table\s+(?:if\s+not\s+exists\s+)?(public|private)\.([a-z0-9_]+)/gi,
    /\bcreate\s+(?:or\s+replace\s+)?(?:function|procedure|view|materialized\s+view)\s+(?:if\s+not\s+exists\s+)?(public|private)\.([a-z0-9_]+)/gi,
  ];
  for (const pattern of patterns) {
    for (const match of sql.matchAll(pattern)) objects.push(`${match[1].toLowerCase()}.${match[2].toLowerCase()}`);
  }
  return [...new Set(objects)];
}

function extractReferencedObjects(sql) {
  const references = [];
  const pattern = /\b(public|private)\.([a-z0-9_]+)/gi;
  for (const match of sql.matchAll(pattern)) references.push(`${match[1].toLowerCase()}.${match[2].toLowerCase()}`);
  return [...new Set(references)];
}

const UNRESOLVED_MODIFIED_OBJECT = "__unresolved_modified_object__";

function splitPrivilegeTargetList(value) {
  const targets = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote && value[index + 1] === quote) index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') quote = character;
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth < 0) return null;
    } else if (character === "," && depth === 0) {
      targets.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quote || depth !== 0) return null;
  targets.push(value.slice(start).trim());
  return targets.every(Boolean) ? targets : null;
}

function extractPrivilegeTargets(statement) {
  const onClause = statement.match(/\bon\s+([\s\S]+)$/i)?.[1];
  if (!onClause) return [UNRESOLVED_MODIFIED_OBJECT];
  const objectKind = onClause.match(/^(?:all\s+)?(tables?|sequences?|functions?|procedures?|routines?|types?|domains?|schemas?|databases?|languages?|large\s+objects?|foreign\s+data\s+wrappers?|foreign\s+servers?)\s+/i);
  if (!objectKind) return [UNRESOLVED_MODIFIED_OBJECT];
  const kind = objectKind[1].toLowerCase();
  const targets = onClause.slice(objectKind[0].length).split(/\s+(?:to|from|granted\s+by|cascade|restrict)\b/i, 1)[0].trim();
  if (/^all\b/i.test(onClause) || ["schemas", "schema", "databases", "database", "languages", "large objects", "foreign data wrappers", "foreign servers"].includes(kind)) {
    return [UNRESOLVED_MODIFIED_OBJECT];
  }
  const targetList = splitPrivilegeTargetList(targets);
  if (!targetList) return [UNRESOLVED_MODIFIED_OBJECT];
  const functionKind = ["functions", "function", "procedures", "procedure", "routines", "routine"].includes(kind);
  const parsed = targetList.map((target) => {
    const match = target.match(/^(?:(?<schema>[a-z_][a-z0-9_$]*)\.)?(?<object>[a-z_][a-z0-9_$]*)(?<signature>\s*\([\s\S]*\))?$/i);
    if (!match || (functionKind && !match.groups.signature) || (!functionKind && match.groups.signature)) return null;
    if (match.groups.signature && match.groups.signature.slice(1, -1).trim() !== ""
      && !splitPrivilegeTargetList(match.groups.signature.slice(1, -1))) return null;
    return `${(match.groups.schema ?? "public").toLowerCase()}.${match.groups.object.toLowerCase()}`;
  });
  return parsed.some((target) => !target) ? [UNRESOLVED_MODIFIED_OBJECT] : parsed;
}

function extractTriggerTargets(statement) {
  if (!/\b(?:create|drop|alter)\s+(?:constraint\s+)?trigger\b/i.test(statement)) return [];
  const target = statement.match(/\b(?:create\s+(?:constraint\s+)?trigger\s+[a-z_][a-z0-9_$]*[\s\S]*?\bon|(?:drop|alter)\s+(?:constraint\s+)?trigger\s+(?:if\s+exists\s+)?[a-z_][a-z0-9_$]*\s+on)\s+(?:only\s+)?(?:(?<schema>[a-z_][a-z0-9_$]*)\.)?(?<object>[a-z_][a-z0-9_$]*)\b/i);
  if (!target) return [UNRESOLVED_MODIFIED_OBJECT];
  return [`${(target.groups.schema ?? "public").toLowerCase()}.${target.groups.object.toLowerCase()}`];
}

function extractModifiedObjects(sql) {
  const objects = new Set(extractCreatedObjects(sql));
  const ddl = /\b(?:alter|drop)\s+(?:table|function|procedure|view|materialized\s+view|type|sequence)\s+(?:if\s+exists\s+)?(?:(public|private)\.)?([a-z0-9_]+)/gi;
  for (const match of sql.matchAll(ddl)) objects.add(`${(match[1] ?? "public").toLowerCase()}.${match[2].toLowerCase()}`);
  const policyTarget = /\b(?:create|alter|drop)\s+policy\s+[a-z0-9_]+\s+on\s+(?:(public|private)\.)?([a-z0-9_]+)/gi;
  for (const match of sql.matchAll(policyTarget)) objects.add(`${(match[1] ?? "public").toLowerCase()}.${match[2].toLowerCase()}`);
  for (const statement of splitSqlStatements(sql)) {
    if (/^\s*(?:grant|revoke)\b/i.test(statement)) {
      for (const target of extractPrivilegeTargets(statement)) objects.add(target);
    }
    for (const target of extractTriggerTargets(statement)) objects.add(target);
  }
  return [...objects];
}

function analyzeMigration(entry, creationIndex) {
  const sql = entry.sql;
  const sqlClassification = classifyMigrationSql(sql, entry);
  const executableSql = stripSqlComments(sql);
  const statements = splitSqlStatements(executableSql);
  const rlsPolicyChanges = statements.some((statement) => /^\s*(?:create|alter|drop)\s+policy\b|^\s*alter\s+table\b[\s\S]*\b(?:enable|disable|force|no)\s+row\s+level\s+security\b/i.test(statement));
  const grantChanges = statements.some((statement) => /^\s*(?:grant|revoke)\b/i.test(statement));
  const triggerChanges = statements.some((statement) => /^\s*(?:create|drop|alter)\s+(?:constraint\s+)?trigger\b/i.test(statement));
  const functionStatements = statements.filter((statement) => /^\s*create\s+(?:or\s+replace\s+)?(?:function|procedure)\b/i.test(statement));
  const functionAttributes = functionStatements.map((statement) => statement
    .replace(/\$([a-z_]\w*)\$[\s\S]*?\$\1\$|\$\$[\s\S]*?\$\$/gi, " ")
    .replace(/'(?:''|[^'])*'/g, " "));
  const securityDefinerChanges = functionAttributes.some((statement) => /\bsecurity\s+definer\b/i.test(statement));
  const transactionLockChanges = statements.some((statement) => /^\s*lock\s+table\b|^\s*set\s+(?:local\s+)?transaction\b/i.test(statement))
    || statements.some((statement) => /^\s*create\s+(?:or\s+replace\s+)?(?:function|procedure)\b/i.test(statement)
      && /\b(?:pg_advisory_(?:xact_)?lock\s*\(|for\s+(?:no\s+key\s+)?(?:update|share|key\s+share)\b)/i.test(statement.replace(/'(?:''|[^'])*'/g, " ")))
    || statements.some((statement) => /^\s*do\b/i.test(statement)
      && /\b(?:pg_advisory_(?:xact_)?lock\s*\(|for\s+(?:no\s+key\s+)?(?:update|share|key\s+share)\b)/i.test(statement.replace(/'(?:''|[^'])*'/g, " ")));
  const integrityChanges = statements.some((statement) =>
    /^\s*(?:alter\s+table\b[\s\S]*\b(?:add|alter|drop)\s+(?:constraint|primary\s+key|foreign\s+key|unique|check)\b|create\s+unique\s+index\b)/i.test(statement)
    || /^\s*alter\s+table\b[\s\S]*\balter\s+column\b[\s\S]*\bset\s+not\s+null\b/i.test(statement)
    || /^\s*alter\s+table\b[\s\S]*\badd\s+column\b[\s\S]*\bnot\s+null\b/i.test(statement)
    || /^\s*create\s+table\b[\s\S]*\b(?:primary\s+key|foreign\s+key|unique|check)\s*\(/i.test(statement));
  const rpcChanges = statements.some((statement) => /^\s*(?:create|drop)\s+(?:or\s+replace\s+)?(?:function|procedure)\b/i.test(statement));
  const createdObjects = extractCreatedObjects(executableSql);
  const modifiedObjects = extractModifiedObjects(executableSql);
  const referencedObjects = extractReferencedObjects(executableSql);
  const dependencyMigrations = referencedObjects
    .filter((objectName) => creationIndex.has(objectName) && creationIndex.get(objectName) < entry.index)
    .map((objectName) => entry.allIds[creationIndex.get(objectName)]);
  const forwardDependencies = referencedObjects
    .filter((objectName) => creationIndex.has(objectName) && creationIndex.get(objectName) > entry.index)
    .map((objectName) => ({ objectName, migration: entry.allIds[creationIndex.get(objectName)] }));
  const analysis = {
    id: entry.id,
    file: entry.file,
    sqlSha256: createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex"),
    ...sqlClassification,
    rlsPolicyChanges,
    grantChanges,
    triggerChanges,
    securityDefinerChanges,
    transactionLockChanges,
    integrityChanges,
    rpcChanges,
    createdObjects,
    modifiedObjects,
    referencedObjects,
    dependencyMigrations: [...new Set(dependencyMigrations)],
    forwardDependencies,
  };
  analysis.riskClass = classifyMigrationRisk(analysis);
  return analysis;
}

export function classifyMigrationRisk(analysis) {
  if (analysis?.reviewRequired || analysis?.destructive || analysis?.dataMutation
    || analysis?.forwardDependencies?.length || analysis?.sqlContractIssues?.length) return "REVIEW_REQUIRED";
  if (analysis?.reviewedDataMutation || analysis?.approval?.proofs?.length
    || analysis?.authorizationChanges
    || analysis?.rlsPolicyChanges || analysis?.grantChanges || analysis?.triggerChanges
    || analysis?.securityDefinerChanges || analysis?.transactionLockChanges
    || analysis?.integrityChanges) return "SENSITIVE";
  return "ORDINARY";
}

export function isSensitiveMigration(analysis) {
  return analysis?.riskClass === "SENSITIVE" || classifyMigrationRisk(analysis) === "SENSITIVE";
}

export function readLocalMigrations(root = migrationsRoot, { applicationSource = "" } = {}) {
  const files = fs.readdirSync(root).filter((file) => migrationFilePattern.test(file)).sort();
  const entries = files.map((file, index) => {
    const match = file.match(migrationFilePattern);
    return { id: match[1], file, index, sql: fs.readFileSync(path.join(root, file), "utf8") };
  });
  const allIds = entries.map((entry) => entry.id);
  const creationIndex = new Map();
  for (const entry of entries) {
    for (const objectName of extractCreatedObjects(stripSqlComments(entry.sql))) {
      if (!creationIndex.has(objectName)) creationIndex.set(objectName, entry.index);
    }
  }
  return entries.map((entry) => {
    const analysis = {
      ...analyzeMigration({ ...entry, allIds }, creationIndex),
      sqlContractIssues: findSqlContractCompatibilityIssues(stripSqlComments(entry.sql), applicationSource),
    };
    analysis.riskClass = classifyMigrationRisk(analysis);
    return analysis;
  });
}

function normalizeHistory(localEntries, remotePayload) {
  const rows = migrationRows(remotePayload);
  const localIds = localEntries.map((entry) => entry.id);
  const remoteIds = rows.map((row) => normalizeMigrationId(row?.remote ?? row?.version ?? row?.id ?? "")).filter(Boolean);
  const localRowIds = rows.map((row) => normalizeMigrationId(row?.local ?? row?.name ?? row?.version ?? "")).filter(Boolean);
  const mismatches = rows
    .filter((row) => row?.local && row?.remote && normalizeMigrationId(row.local) !== normalizeMigrationId(row.remote))
    .map((row) => ({ local: row.local, remote: row.remote }));
  const remotePrefix = localIds.slice(0, remoteIds.length);
  const prefixAligned = remoteIds.length <= localIds.length && remoteIds.every((id, index) => id === remotePrefix[index]);
  const localRowsAligned = localRowIds.length === 0 || localRowIds.every((id, index) => id === localIds[index]);
  const pending = prefixAligned ? localIds.slice(remoteIds.length) : localIds.filter((id) => !remoteIds.includes(id));
  return {
    localIds,
    remoteIds,
    localRowIds,
    pending,
    mismatches,
    aligned: mismatches.length === 0 && prefixAligned && localRowsAligned,
  };
}

function normalizeDryRunMigrations(payload) {
  return migrationRows(payload).map(migrationIdFromValue).filter(Boolean);
}

const ACTIONS_BY_CAUSE = Object.freeze({
  CLI_AUTH_OR_TARGET_UNVERIFIED: "Vérifier l'identité CLI, le projet lié et les permissions sans modifier l'historique.",
  CLI_COMMAND_FAILED: "Corriger l'accès ou la disponibilité de la commande, puis relancer le préflight ; ne pas utiliser migration repair.",
  MIGRATION_HISTORY_DIVERGED: "Arrêter et réconcilier l'historique par une procédure forward-only validée.",
  DRY_RUN_MISMATCH: "Arrêter et comparer la file complète avec db push --dry-run avant toute application.",
  MIGRATION_DATA_RISK: "Revoir la migration et obtenir une preuve SQL éphémère autorisée avant application.",
  MIGRATION_REVIEW_REQUIRED: "Revoir la migration SQL indécidable et obtenir une classification explicite avant application.",
  SQL_FORWARD_DEPENDENCY: "Corriger l'ordre ou la dépendance SQL dans une migration forward-only avant application.",
  SQL_CONTRACT_INCOMPATIBLE: "Coordonner la compatibilité du contrat SQL avec les consommateurs existants avant application.",
  SENSITIVE_PROOF_INVALID: "Fournir une preuve SQL éphémère valide dont les empreintes exactes et la provenance correspondent aux migrations et tests sensibles en attente.",
  SECURITY_ADVISOR_CRITICAL: "Résoudre le risque de sécurité critique avant application.",
  ADVISOR_REGRESSION: "Résoudre la régression Advisor explicitement attribuée à la file avant application.",
});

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
  for (const analysis of pendingAnalyses) {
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
  for (const analysis of pendingAnalyses) migrationRiskCounts[analysis.riskClass ?? classifyMigrationRisk(analysis)] += 1;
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
  console.log(`MIGRATION_RISK_CLASSES: ORDINARY=${summary.migrationRiskCounts?.ORDINARY ?? 0} SENSITIVE=${summary.migrationRiskCounts?.SENSITIVE ?? 0} REVIEW_REQUIRED=${summary.migrationRiskCounts?.REVIEW_REQUIRED ?? 0}`);
  console.log(`SENSITIVE_PROOF_STATUS: ${summary.sensitiveProofStatus ?? "NOT_REQUIRED"}`);
  console.log(`REQUIRED_SQL_PROOF_TARGETS: ${summary.requiredProofTargets?.join(",") || "NONE"}`);
  console.log(`MISSING_SQL_PROOF_TARGETS: ${summary.missingProofTargets?.join(",") || "NONE"}`);
  console.log(`SECURITY_ADVISOR_FINDINGS: ${summary.advisors.securityCount}`);
  console.log(`RLS_FINDINGS: ${summary.advisors.rlsCount}`);
  console.log(`PERFORMANCE_ADVISOR_FINDINGS: ${summary.advisors.performanceCount}`);
  console.log(`CRITICAL_ADVISOR_FINDINGS: ${(summary.advisors.criticalSecurityCount ?? 0) + (summary.advisors.criticalPerformanceCount ?? 0)}`);
  console.log(`ADVISOR_REGRESSIONS: ${summary.advisors.regressionCount ?? 0}`);
  console.log(`HISTORICAL_ADVISOR_WARNINGS: ${(summary.advisors.historicalSecurityCount ?? 0) + (summary.advisors.historicalPerformanceCount ?? 0)}`);
  console.log(`FIRST_BLOCKING_MIGRATION: ${summary.firstBlockingMigration}`);
  console.log(`ACTION_REQUIRED: ${summary.actionRequired}`);
  console.log(`REMOTE_WRITES: ${summary.remoteWrites}`);
  for (const cause of summary.causes) console.log(`CAUSE: ${cause.code} — ${cause.detail}`);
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
