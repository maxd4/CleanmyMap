import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inventorySqlProofs } from "../ci/run-supabase-sql-proof.mjs";
import { splitSqlStatements, stripSqlComments } from "../ci/supabase-migration-sql.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../..");
const MIGRATIONS_RELATIVE = "apps/web/supabase/migrations";
const MIGRATION_FILE_PATTERN = /^(\d{14})_.+\.sql$/u;
const IDENTIFIER = '(?:"(?:[^"]|"")+"|[a-z_][a-z0-9_$]*)';

function maskToken(value) {
  return value.replace(/[^\n]/gu, " ");
}

function maskSqlStringLiterals(sql) {
  let output = "";
  let index = 0;
  while (index < sql.length) {
    const character = sql[index];
    if (character === "'") {
      const start = index;
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "\\") {
          index += 2;
          continue;
        }
        if (sql[index] === "'") {
          if (sql[index + 1] === "'") index += 2;
          else { index += 1; break; }
        } else index += 1;
      }
      output += maskToken(sql.slice(start, index));
      continue;
    }
    const dollarDelimiter = character === "$" ? sql.slice(index).match(/^\$(?:[a-z_][a-z0-9_]*)?\$/iu)?.[0] ?? "" : "";
    if (dollarDelimiter) {
      const start = index;
      index += dollarDelimiter.length;
      const end = sql.indexOf(dollarDelimiter, index);
      index = end < 0 ? sql.length : end + dollarDelimiter.length;
      output += maskToken(sql.slice(start, index));
      continue;
    }
    output += character;
    index += 1;
  }
  return output;
}

function identifierValue(value) {
  return String(value).replace(/^"|"$/gu, "").replaceAll('""', '"').toLowerCase();
}

function qualifiedTable(match) {
  if (!match) return null;
  const schema = identifierValue(match[1]);
  if (schema !== "public") return null;
  return `public.${identifierValue(match[2])}`;
}

function ensureTable(tables, name) {
  if (!tables.has(name)) {
    tables.set(name, { table: name, rlsEnabled: false, policies: new Set(), grants: new Map() });
  }
  return tables.get(name);
}

function parseCreatedTable(statement) {
  const match = statement.match(new RegExp(`^\\s*create\\s+(?:temporary\\s+|temp\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?(${IDENTIFIER})\\s*\\.\\s*(${IDENTIFIER})`, "iu"));
  return qualifiedTable(match);
}

function parseTableTargets(statement, action) {
  const pattern = new RegExp(`^\\s*${action}\\s+table\\s+(?:if\\s+(?:not\\s+)?exists\\s+)?((?:only\\s+)?${IDENTIFIER}\\s*\\.\\s*${IDENTIFIER}(?:\\s*,\\s*(?:only\\s+)?${IDENTIFIER}\\s*\\.\\s*${IDENTIFIER})*)`, "iu");
  const targetText = statement.match(pattern)?.[1];
  if (!targetText) return [];
  const targetPattern = new RegExp(`(?:only\\s+)?(${IDENTIFIER})\\s*\\.\\s*(${IDENTIFIER})`, "giu");
  return [...targetText.matchAll(targetPattern)].map(qualifiedTable).filter(Boolean);
}

function applyRlsStatement(statement, tables) {
  const match = statement.match(new RegExp(`^\\s*alter\\s+table\\s+(?:only\\s+)?(${IDENTIFIER})\\s*\\.\\s*(${IDENTIFIER})\\s+(enable|disable)\\s+row\\s+level\\s+security\\b`, "iu"));
  const table = qualifiedTable(match);
  if (table && tables.has(table)) tables.get(table).rlsEnabled = match[3].toLowerCase() === "enable";
}

function applyPolicyStatement(statement, tables) {
  const createMatch = statement.match(new RegExp(`^\\s*create\\s+policy\\s+(${IDENTIFIER})\\s+on\\s+(${IDENTIFIER})\\s*\\.\\s*(${IDENTIFIER})`, "iu"));
  if (createMatch) {
    const table = qualifiedTable([createMatch[0], createMatch[2], createMatch[3]]);
    if (table && tables.has(table)) tables.get(table).policies.add(identifierValue(createMatch[1]));
    return;
  }
  const dropMatch = statement.match(new RegExp(`^\\s*drop\\s+policy\\s+(?:if\\s+exists\\s+)?(${IDENTIFIER})\\s+on\\s+(${IDENTIFIER})\\s*\\.\\s*(${IDENTIFIER})`, "iu"));
  if (dropMatch) {
    const table = qualifiedTable([dropMatch[0], dropMatch[2], dropMatch[3]]);
    if (table && tables.has(table)) tables.get(table).policies.delete(identifierValue(dropMatch[1]));
  }
}

function applyGrantStatement(statement, tables) {
  const match = statement.match(/^\s*grant\s+([\s\S]+?)\s+on\s+(?:table\s+)?([\s\S]+?)\s+to\s+([\s\S]+?)(?:\s+with\s+grant\s+option)?\s*$/iu);
  if (!match) return;
  const roles = match[3].split(",").map((role) => role.trim().replace(/^group\s+/iu, "").replace(/^role\s+/iu, ""));
  const browserRoles = roles.filter((role) => ["public", "anon", "authenticated"].includes(identifierValue(role)));
  if (browserRoles.length === 0) return;
  const targets = match[2].replace(/^only\s+/iu, "");
  const targetPattern = new RegExp(`(${IDENTIFIER})\\s*\\.\\s*(${IDENTIFIER})`, "giu");
  for (const target of targets.matchAll(targetPattern)) {
    const table = qualifiedTable(target);
    if (!table) continue;
    const state = tables.get(table);
    if (!state) continue;
    for (const role of browserRoles) {
      const normalizedRole = identifierValue(role);
      const privileges = state.grants.get(normalizedRole) ?? new Set();
      privileges.add(match[1].replace(/\s+/gu, " ").trim().toUpperCase());
      state.grants.set(normalizedRole, privileges);
    }
  }
}

function migrationFiles(root) {
  const directory = path.join(root, MIGRATIONS_RELATIVE);
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory)
    .filter((file) => MIGRATION_FILE_PATTERN.test(file))
    .sort((left, right) => left.localeCompare(right, "en"));
}

function readProofReferences(root, proofFiles, tables) {
  const proofSources = proofFiles.map((file) => ({
    file,
    sql: stripSqlComments(fs.readFileSync(path.join(root, file), "utf8")),
  }));
  return new Map([...tables.keys()].map((table) => {
    const tableName = table.slice("public.".length).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const pattern = new RegExp(`\\bpublic\\s*\\.\\s*(?:"${tableName}"|${tableName})\\b`, "iu");
    return [table, proofSources.filter((proof) => pattern.test(proof.sql)).map((proof) => proof.file)];
  }));
}

export function analyzeRlsCoverage(root = REPOSITORY_ROOT) {
  const tables = new Map();
  for (const file of migrationFiles(root)) {
    const rawSql = fs.readFileSync(path.join(root, MIGRATIONS_RELATIVE, file), "utf8");
    const sql = maskSqlStringLiterals(stripSqlComments(rawSql));
    for (const statement of splitSqlStatements(sql)) {
      const createdTable = parseCreatedTable(statement);
      if (createdTable) ensureTable(tables, createdTable);
      for (const droppedTable of parseTableTargets(statement, "drop")) tables.delete(droppedTable);
      applyRlsStatement(statement, tables);
      applyPolicyStatement(statement, tables);
      applyGrantStatement(statement, tables);
    }
  }

  const inventory = inventorySqlProofs(root);
  const pgtapFiles = inventory.pgtap.filter((file) => fs.existsSync(path.join(root, file)));
  const references = readProofReferences(root, pgtapFiles, tables);
  const rows = [...tables.values()].map((state) => ({
    table: state.table,
    rlsEnabled: state.rlsEnabled,
    policies: [...state.policies].sort((a, b) => a.localeCompare(b, "en")),
    browserGrants: [...state.grants.entries()]
      .sort(([left], [right]) => left.localeCompare(right, "en"))
      .map(([role, privileges]) => ({ role, privileges: [...privileges].sort((a, b) => a.localeCompare(b, "en")) })),
    pgtapFiles: references.get(state.table) ?? [],
  })).sort((left, right) => left.table.localeCompare(right.table, "en"));

  return {
    schemaVersion: 1,
    summary: {
      tables: rows.length,
      withoutRls: rows.filter((row) => !row.rlsEnabled).length,
      withoutPolicy: rows.filter((row) => row.policies.length === 0).length,
      withoutPgtap: rows.filter((row) => row.pgtapFiles.length === 0).length,
    },
    tables: rows,
  };
}

function printReport(report) {
  console.log(
    `RLS_COVERAGE tables=${report.summary.tables}`
    + ` withoutRls=${report.summary.withoutRls}`
    + ` withoutPolicy=${report.summary.withoutPolicy}`
    + ` withoutPgtap=${report.summary.withoutPgtap}`,
  );
  const findings = report.tables.filter((table) => !table.rlsEnabled || table.policies.length === 0 || table.pgtapFiles.length === 0);
  for (const row of findings.slice(0, 10)) {
    console.log(
      `${row.table} | rls=${row.rlsEnabled ? "enabled" : "missing"}`
      + ` policies=${row.policies.length} browserGrants=${row.browserGrants.length}`
      + ` pgtap=${row.pgtapFiles.length}`,
    );
  }
  if (findings.length > 10) console.log(`... ${findings.length - 10} additional table rows available with --json`);
}

function runRlsCoverageAudit(argv = process.argv.slice(2), root = REPOSITORY_ROOT) {
  if (argv.some((argument) => argument !== "--json")) {
    console.error("Usage: npm run audit:rls-coverage [-- --json]");
    return 2;
  }
  const report = analyzeRlsCoverage(root);
  if (argv.includes("--json")) console.log(`${JSON.stringify(report, null, 2)}\n`);
  else printReport(report);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH
  && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runRlsCoverageAudit();
}
