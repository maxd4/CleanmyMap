#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "./git-executable.mjs";
import { CANDIDATE_FAMILIES, createCandidateMaterialization } from "./candidate-lifecycle.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const schemaCatalogPath = path.join(repositoryRoot, "apps/web/supabase/schema-catalog.READ_ONLY.sql");
const migrationsPath = path.join(repositoryRoot, "apps/web/supabase/migrations");
const supabaseCliPath = path.join(repositoryRoot, "node_modules/supabase/dist/supabase.js");
const CLI_TIMEOUT_MS = 60_000;
const CLI_MAX_BUFFER_BYTES = 8 * 1024 * 1024;
const SAFE_SCHEMAS = new Set(["public", "private", "storage"]);
const MIGRATION_PATTERN = /^(\d{14})_(.+)\.sql$/u;

function parseArgs(argv) {
  const targets = [];
  let queryOnly = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") return { help: true, targets, queryOnly };
    if (argument === "--query-only") {
      queryOnly = true;
      continue;
    }
    if (!["--table", "--view", "--rpc"].includes(argument)) {
      throw new Error(`Unknown argument: ${argument}`);
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${argument} requires schema.object`);
    index += 1;
    targets.push({ kind: argument.slice(2), value });
  }
  return { help: false, targets, queryOnly };
}

function parseQualifiedName(value, kind) {
  const parts = String(value ?? "").trim().split(".");
  if (parts.length !== 2 || parts.some((part) => !/^[A-Za-z_][A-Za-z0-9_$]*$/u.test(part))) {
    throw new Error(`Invalid ${kind} target; use an unquoted schema.name identifier.`);
  }
  const [schema, name] = parts;
  if (!SAFE_SCHEMAS.has(schema) || (kind === "rpc" && schema === "storage")) {
    throw new Error(`Unsupported schema for ${kind} target.`);
  }
  return { schema, name };
}

export function normalizeInspectionTargets(input) {
  if (!Array.isArray(input) || input.length === 0) throw new Error("Specify at least one --table, --view, or --rpc target.");
  const unique = new Map();
  for (const target of input) {
    const kind = String(target?.kind ?? "").trim();
    if (!["table", "view", "rpc"].includes(kind)) throw new Error(`Unsupported inspection target kind: ${kind || "missing"}`);
    const { schema, name } = parseQualifiedName(target.value, kind);
    const key = `${kind}:${schema}.${name}`;
    unique.set(key, { kind, schema, name, identity: `${schema}.${name}` });
  }
  return [...unique.values()].sort((left, right) => left.identity.localeCompare(right.identity) || left.kind.localeCompare(right.kind));
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function replaceOnce(source, needle, replacement) {
  const first = source.indexOf(needle);
  if (first < 0 || source.indexOf(needle, first + needle.length) >= 0) {
    throw new Error("Read-only schema catalog query no longer matches its target placeholders.");
  }
  return `${source.slice(0, first)}${replacement}${source.slice(first + needle.length)}`;
}

export function buildCatalogQuery(template, targets) {
  const relations = targets.filter(({ kind }) => kind === "table" || kind === "view").map(({ kind, schema, name }) => ({
    schema_name: schema,
    relation_name: name,
    requested_kind: kind,
  }));
  const functions = targets.filter(({ kind }) => kind === "rpc").map(({ schema, name }) => ({
    schema_name: schema,
    function_name: name,
  }));
  let query = replaceOnce(
    template,
    "jsonb_to_recordset('[]'::jsonb) AS targets(schema_name text, relation_name text, requested_kind text)",
    `jsonb_to_recordset(${sqlLiteral(JSON.stringify(relations))}::jsonb) AS targets(schema_name text, relation_name text, requested_kind text)`,
  );
  query = replaceOnce(
    query,
    "jsonb_to_recordset('[]'::jsonb) AS targets(schema_name text, function_name text)",
    `jsonb_to_recordset(${sqlLiteral(JSON.stringify(functions))}::jsonb) AS targets(schema_name text, function_name text)`,
  );
  return query;
}

function extractJsonValue(text) {
  const source = String(text ?? "").trim();
  for (let start = 0; start < source.length; start += 1) {
    if (source[start] !== "{" && source[start] !== "[") continue;
    const stack = [];
    let quoted = false;
    let escaped = false;
    for (let index = start; index < source.length; index += 1) {
      const character = source[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') quoted = false;
        continue;
      }
      if (character === '"') quoted = true;
      else if (character === "{" || character === "[") stack.push(character);
      else if (character === "}" || character === "]") {
        const opener = stack.pop();
        if ((opener === "{" && character !== "}") || (opener === "[" && character !== "]")) break;
        if (stack.length === 0) {
          try { return JSON.parse(source.slice(start, index + 1)); } catch { break; }
        }
      }
    }
  }
  throw new Error("Supabase CLI returned no valid JSON result.");
}

export function parseCatalogRows(output) {
  const payload = extractJsonValue(output);
  const findRows = (value, depth = 0) => {
    if (depth > 4 || !value || typeof value !== "object") return null;
    if (Array.isArray(value)) {
      if (value.every((entry) => entry && typeof entry === "object" && !Array.isArray(entry))) return value;
      return null;
    }
    for (const key of ["rows", "data", "result", "results", "query_result", "queryResult"]) {
      if (Object.hasOwn(value, key)) {
        const found = findRows(value[key], depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  const rows = findRows(payload);
  if (!rows || rows.some((row) => typeof row.kind !== "string" || typeof row.identity !== "string" || !row.metadata || typeof row.metadata !== "object")) {
    throw new Error("Supabase CLI JSON did not contain the expected schema catalog rows.");
  }
  return rows;
}

function localMigrationRecords() {
  return readdirSync(migrationsPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && MIGRATION_PATTERN.test(entry.name))
    .map((entry) => {
      const match = entry.name.match(MIGRATION_PATTERN);
      const filePath = path.join(migrationsPath, entry.name);
      return {
        id: match[1],
        file: `apps/web/supabase/migrations/${entry.name}`,
        name: match[2],
        sha256: createHash("sha256").update(readFileSync(filePath)).digest("hex"),
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));
}

function gitHeadAndMigrationState() {
  const head = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const migrationStatus = execFileSync(gitExecutable(), ["status", "--porcelain", "--", "apps/web/supabase/migrations"], { cwd: repositoryRoot, encoding: "utf8" });
  return { headSha: head, migrationFiles: migrationStatus.trim() ? "WORKTREE_LIVE_DIRTY" : "WORKTREE_LIVE_CLEAN" };
}

export function executeCatalogQuery(sql, { root = repositoryRoot, cliPath = supabaseCliPath, runCommand = spawnSync } = {}) {
  if (!statSync(cliPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("HOST_ENVIRONMENT: locked Supabase CLI entrypoint is unavailable.");
  }
  const lifecycle = createCandidateMaterialization({
    repositoryRoot: root,
    family: CANDIDATE_FAMILIES.SUPABASE_INSPECTION,
    key: randomUUID(),
    purpose: "read-only-schema-catalog-query",
  });
  const queryPath = path.join(lifecycle.materializedRoot, "catalog-query.sql");
  try {
    mkdirSync(lifecycle.materializedRoot, { recursive: true });
    writeFileSync(queryPath, sql, { encoding: "utf8", flag: "wx" });
    const result = runCommand(process.execPath, [
      cliPath,
      "db", "query", "--linked", "--workdir", "apps/web", "--output-format", "json", "--agent", "yes", "--file", queryPath,
    ], {
      cwd: root,
      encoding: "utf8",
      timeout: CLI_TIMEOUT_MS,
      maxBuffer: CLI_MAX_BUFFER_BYTES,
      windowsHide: true,
    });
    if (result.error || result.status !== 0 || result.signal) {
      const category = result.error?.code === "ETIMEDOUT" ? "SUPABASE_QUERY_TIMEOUT" : "SUPABASE_LINKED_QUERY_FAILED";
      throw new Error(`${category}: linked read-only schema inspection failed; CLI output withheld.`);
    }
    return result.stdout;
  } finally {
    lifecycle.cleanup();
  }
}

function executeLinkedCatalogQuery(sql) { return executeCatalogQuery(sql); }

function assertTargetsObserved(rows, targets) {
  const relationRows = new Set(rows.filter(({ kind }) => kind === "relation").map(({ identity }) => identity.replaceAll('"', "")));
  const functionRows = rows.filter(({ kind }) => kind === "function").map(({ identity }) => identity.replaceAll('"', ""));
  const missing = targets.filter(({ kind, identity }) => kind === "rpc"
    ? !functionRows.some((candidate) => candidate.startsWith(`${identity}(`))
    : !relationRows.has(identity));
  if (missing.length > 0) throw new Error(`Requested target(s) were not found in observed schema: ${missing.map(({ identity }) => identity).join(", ")}`);
}

export function buildInspectionContext({ rows, targets, localMigrations, headSha, migrationFiles }) {
  assertTargetsObserved(rows, targets);
  const remoteAppliedIds = new Set(rows.filter(({ kind }) => kind === "applied_migration").map(({ identity }) => identity));
  const observed = rows.filter(({ kind }) => kind !== "applied_migration");
  return {
    schemaVersion: 1,
    kind: "cleanmymap-supabase-contract-inspection",
    source: { kind: "LINKED_READ_ONLY", headSha, migrationFiles },
    targets: targets.map(({ kind, identity }) => ({ kind, identity })),
    schema: { status: "OBSERVED_REMOTE", objects: observed },
    migrations: {
      status: "LOCAL_PLAN_COMPARED_WITH_REMOTE_HISTORY",
      appliedRemoteIds: [...remoteAppliedIds].sort(),
      localFiles: localMigrations,
      pendingLocal: localMigrations.filter(({ id }) => !remoteAppliedIds.has(id)).map(({ id, file, name, sha256 }) => ({ id, file, name, sha256, status: "PLANNED_NOT_OBSERVED" })),
    },
    persistence: "STDOUT_ONLY_EPHEMERAL_CONTEXT",
  };
}

export async function inspectSupabaseContract({ targets, readQuery = executeLinkedCatalogQuery } = {}) {
  const normalizedTargets = normalizeInspectionTargets(targets);
  const template = readFileSync(schemaCatalogPath, "utf8");
  const query = buildCatalogQuery(template, normalizedTargets);
  const rows = parseCatalogRows(await readQuery(query));
  return buildInspectionContext({ rows, targets: normalizedTargets, localMigrations: localMigrationRecords(), ...gitHeadAndMigrationState() });
}

function helpText() {
  return [
    "Inspect selected public/private/storage tables, views and RPC metadata from the linked Supabase project.",
    "Usage: node scripts/ci/inspect-supabase-contract.mjs (--table schema.name | --view schema.name | --rpc schema.name) [...targets]",
    "Use --query-only to emit the fixed catalog SELECT for the connected Supabase MCP read tool.",
    "The command runs only a fixed catalog SELECT through the linked Supabase CLI and writes the ephemeral context to stdout.",
  ].join("\n");
}

export async function main(argv = process.argv.slice(2), write = (value) => process.stdout.write(value)) {
  try {
    const parsed = parseArgs(argv);
    if (parsed.help) {
      write(`${helpText()}\n`);
      return 0;
    }
    if (parsed.queryOnly) {
      const targets = normalizeInspectionTargets(parsed.targets);
      const query = buildCatalogQuery(readFileSync(schemaCatalogPath, "utf8"), targets);
      write(`${query}\n`);
      return 0;
    }
    const context = await inspectSupabaseContract({ targets: parsed.targets });
    write(`${JSON.stringify(context, null, 2)}\n`);
    return 0;
  } catch (error) {
    const safeMessage = error instanceof Error ? error.message : "Supabase inspection failed.";
    process.stderr.write(`SUPABASE_CONTRACT_INSPECTION: FAIL ${safeMessage}\n`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().then((exitCode) => { process.exitCode = exitCode; });
}
