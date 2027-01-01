import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyMigrationSql,
  findSqlContractCompatibilityIssues,
  splitSqlStatements,
  sqlQuotedTokenEnd,
  stripSqlComments,
} from './supabase-migration-sql.mjs';
import { findRlsContractFindings } from "../../apps/web/scripts/supabase-security-advisors.mjs";

const migrationsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apps/web/supabase/migrations');
const migrationFilePattern = /^(\d{14})_(.+)\.sql$/;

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

export function summarizeAdvisors(securityPayload, performancePayload) {
  const security = advisorFindings(securityPayload);
  const performance = advisorFindings(performancePayload);
  const rls = findRlsContractFindings(JSON.stringify(securityPayload ?? []));
  const actionableSecurity = security.filter((finding) => ["WARN", "ERROR", "CRITICAL"].includes(findingLevel(finding)));
  const actionablePerformance = performance.filter((finding) => ["WARN", "ERROR", "CRITICAL"].includes(findingLevel(finding)));
  const classified = new Map([...security, ...performance].map((finding) => [finding, classifyAdvisorFinding(finding)]));
  const criticalSecurity = security.filter((finding) => classified.get(finding).critical);
  const criticalPerformance = performance.filter((finding) => classified.get(finding).critical);
  const regressions = [...security, ...performance].filter((finding) => classified.get(finding).regression);
  return {
    securityCount: security.length,
    performanceCount: performance.length,
    rlsFindings: rls,
    actionableSecurity,
    actionablePerformance,
    criticalSecurity,
    criticalPerformance,
    regressions,
    historicalSecurity: actionableSecurity.filter((finding) => !classified.get(finding).critical && !classified.get(finding).regression),
    historicalPerformance: actionablePerformance.filter((finding) => !classified.get(finding).critical && !classified.get(finding).regression),
  };
}

function classifyAdvisorFinding(finding) {
  const level = findingLevel(finding);
  const introducedBy = String(finding?.introducedBy ?? "").toLowerCase();
  return {
    critical: finding?.critical === true || ["ERROR", "CRITICAL", "FATAL"].includes(level),
    regression: finding?.regression === true || finding?.introducedByLot === true
      || finding?.currentBatch === true || ["pending", "current", "lot"].includes(introducedBy),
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
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === "'" || character === '"') {
      const end = sqlQuotedTokenEnd(value, index);
      if (end < 0) return null;
      index = end - 1;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth < 0) return null;
    } else if (character === "," && depth === 0) {
      targets.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (depth !== 0) return null;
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
  const createTrigger = String.raw`\bcreate\s+(?:constraint\s+)?trigger\s+[a-z_][a-z0-9_$]*[\s\S]*?\bon`;
  const removeTrigger = String.raw`(?:drop|alter)\s+(?:constraint\s+)?trigger\s+(?:if\s+exists\s+)?[a-z_][a-z0-9_$]*\s+on`;
  const triggerTarget = String.raw`\s+(?:only\s+)?(?:(?<schema>[a-z_][a-z0-9_$]*)\.)?(?<object>[a-z_][a-z0-9_$]*)\b`;
  const triggerPattern = new RegExp(`(?:${createTrigger}|${removeTrigger})${triggerTarget}`, "i");
  const target = statement.match(triggerPattern);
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

// This public predicate accepts both pre-classified and raw migration analyses;
// its callers use the same domain contract across CLI and test entry points.
export function isSensitiveMigration(analysis) {
  if (analysis?.riskClass) return analysis.riskClass === "SENSITIVE";
  return classifyMigrationRisk(analysis) === "SENSITIVE";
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

export function normalizeHistory(localEntries, remotePayload) {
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

export function normalizeDryRunMigrations(payload) {
  return migrationRows(payload).map(migrationIdFromValue).filter(Boolean);
}

export const ACTIONS_BY_CAUSE = Object.freeze({
  CLI_AUTH_OR_TARGET_UNVERIFIED: "Vérifier l'identité CLI, le projet lié et les permissions sans modifier l'historique.",
  CLI_COMMAND_FAILED: "Corriger l'accès ou la disponibilité de la commande, puis relancer le préflight ; ne pas utiliser migration repair.",
  MIGRATION_HISTORY_DIVERGED: "Arrêter et réconcilier l'historique par une procédure forward-only validée.",
  DRY_RUN_MISMATCH: "Arrêter et comparer la file complète avec db push --dry-run avant toute application.",
  MIGRATION_DATA_RISK: "Revoir la migration et obtenir une preuve SQL éphémère autorisée avant application.",
  MIGRATION_REVIEW_REQUIRED: "Revoir la migration SQL indécidable et obtenir une classification explicite avant application.",
  PUBLIC_ACTION_GRANT_REVIEW_REQUIRED: "Retirer le grant public interdit ou limiter le privilège aux seules colonnes publiables avant application.",
  SQL_FORWARD_DEPENDENCY: "Corriger l'ordre ou la dépendance SQL dans une migration forward-only avant application.",
  SQL_CONTRACT_INCOMPATIBLE: "Coordonner la compatibilité du contrat SQL avec les consommateurs existants avant application.",
  SENSITIVE_PROOF_INVALID: "Fournir une preuve SQL éphémère valide dont les empreintes exactes et la provenance correspondent aux migrations et tests sensibles en attente.",
  SECURITY_ADVISOR_CRITICAL: "Résoudre le risque de sécurité critique avant application.",
  ADVISOR_REGRESSION: "Résoudre la régression Advisor explicitement attribuée à la file avant application.",
});
