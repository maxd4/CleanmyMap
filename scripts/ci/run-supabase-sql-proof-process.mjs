import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { trustedCommandEnvironment } from "./git-executable.mjs";
import { repositoryRoot, logDirectory, MAX_CAPTURED_PROCESS_BYTES, DEFAULT_PROCESS_TIMEOUT_MS } from "./run-supabase-sql-proof-config.mjs";
import { normalizePath, parsePlanLine } from "./run-supabase-sql-proof-analysis.mjs";

export function commandName() {
  return process.platform === "win32" ? resolve(repositoryRoot, "node_modules/.bin/supabase.cmd") : resolve(repositoryRoot, "node_modules/.bin/supabase");
}

export function psqlCommand() {
  return process.platform === "win32" ? "psql" : "/usr/bin/psql";
}

function assertLocalDbUrl(dbUrl) {
  const parsed = new URL(dbUrl);
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
    throw new Error("Refusing non-local DB_URL for SQL contract proof.");
  }
  return dbUrl;
}

export function parseLocalDbUrl(raw) {
  const start = String(raw ?? "").indexOf("{");
  if (start < 0) throw new Error("Supabase status did not return JSON for apps/web.");
  const status = JSON.parse(String(raw).slice(start));
  const dbUrl = String(status.DB_URL ?? "").trim();
  if (!dbUrl) throw new Error("Supabase status did not include DB_URL for apps/web.");
  return assertLocalDbUrl(dbUrl);
}

export function resolveLocalDbUrl() {
  const raw = execFileSync(commandName(), ["status", "--workdir", "apps/web", "--output", "json"], {
    cwd: repositoryRoot,
    env: trustedCommandEnvironment(process.env, [commandName()]),
    encoding: "utf8",
  });
  return parseLocalDbUrl(raw);
}

export function supabaseNetworkArgs(env = process.env) {
  const networkId = String(env.CMM_SUPABASE_NETWORK_ID ?? "").trim();
  return networkId ? ["--network-id", networkId] : [];
}

export function pgtapCliPath(recordPath) {
  return String(recordPath).replaceAll("\\", "/");
}

export function pgtapDiagnosticArgs(recordPath, dbUrl, schema) {
  return pgtapDiagnosticArgsForSchema(recordPath, dbUrl, schema);
}

export function pgtapDiagnosticArgsForSchema(recordPath, dbUrl, schema) {
  if (!/^[a-z_][a-z0-9_]*$/iu.test(String(schema))) {
    throw new Error("PGTAP_RUNTIME_SCHEMA_INVALID");
  }
  return [
    "-X",
    "-v", "ON_ERROR_STOP=1",
    "-v", "VERBOSITY=verbose",
    "-c", `SET search_path = ${schema}, extensions, public`,
    "-A", "-t",
    "-f", resolve(repositoryRoot, recordPath),
    dbUrl,
  ];
}

export function pgtapRuntimeSchemaQueryArgs(dbUrl) {
  return [
    "-X", "-v", "ON_ERROR_STOP=1", "-A", "-t",
    "-c",
    "select n.nspname from pg_catalog.pg_extension e "
      + "join pg_catalog.pg_namespace n on n.oid = e.extnamespace "
      + "where e.extname = 'pgtap' and pg_catalog.to_regprocedure("
      + "pg_catalog.format('%I.plan(integer)', n.nspname)) is not null",
    dbUrl,
  ];
}

export function pgtapInstallArgs(dbUrl) {
  assertLocalDbUrl(dbUrl);
  return [
    "-X", "-v", "ON_ERROR_STOP=1",
    "-c", "create extension if not exists pgtap with schema extensions",
    dbUrl,
  ];
}

export function parsePgtapRuntimeSchema(output, exitCode = 0) {
  if (exitCode !== 0) throw new Error("PGTAP_RUNTIME_INSPECTION_FAILED");
  const schemas = String(output ?? "").split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
  if (schemas.length !== 1 || !/^[a-z_][a-z0-9_]*$/iu.test(schemas[0])) {
    throw new Error(schemas.length === 0 ? "PGTAP_EXTENSION_OR_PLAN_MISSING" : "PGTAP_RUNTIME_SCHEMA_AMBIGUOUS");
  }
  return schemas[0];
}

export function prioritizePaths(paths, priorityPaths = []) {
  const priority = new Set(priorityPaths.map((path) => normalizePath(path)).filter(Boolean));
  return [...paths].sort((left, right) => {
    const leftPriority = priority.has(normalizePath(left)) ? 0 : 1;
    const rightPriority = priority.has(normalizePath(right)) ? 0 : 1;
    return leftPriority - rightPriority || left.localeCompare(right);
  });
}

export function captureProcessText(current, chunk, maxBytes = MAX_CAPTURED_PROCESS_BYTES) {
  const remaining = Math.max(0, maxBytes - Buffer.byteLength(current, "utf8"));
  if (remaining === 0) return current;
  let captured = current + Buffer.from(chunk).subarray(0, remaining).toString("utf8");
  while (Buffer.byteLength(captured, "utf8") > maxBytes) captured = captured.slice(0, -1);
  return captured;
}

export function classifyProofFailure({ output = "", code = null, signal = null, timedOut = false, diagnostic = "" } = {}) {
  const text = `${output}\n${diagnostic}`;
  const sqlstate = text.match(/\b(?:SQLSTATE|SQL\s+state)\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase()
    ?? text.match(/\b(?:ERROR|FATAL|PANIC):\s*([0-9A-Z]{5}):/i)?.[1]?.toUpperCase()
    ?? null;
  let category = "UNKNOWN";
  let origin = "UNPROVEN";
  if (timedOut || signal) {
    category = "PROCESS_INTERRUPTED";
    origin = "PROCESS";
  } else if (/\bfixture (?:is )?(?:invalid|malformed)\b/i.test(text) || /\bPROOF_PHASE=fixture(?:[._-]|\b)/i.test(text)) {
    category = "FIXTURE_INVALID";
    origin = "FIXTURE_DIAGNOSTIC";
  } else if (/\bPROOF_EXPECTED_ERROR_ASSERTION=1\b/i.test(text)) {
    category = sqlstate === "42501" ? "EXPECTED_AUTHZ_REFUSAL_MISMATCH" : "EXPECTED_ERROR_ASSERTION_MISMATCH";
    origin = "PGTAP_EXPECTED_ERROR";
  } else if (sqlstate === "42501" || /\bpermission denied\b/i.test(text)) {
    category = "PRIVILEGE_ERROR";
    origin = "POSTGRESQL";
  } else if (sqlstate || /\bERROR:\s|\bFATAL:\s/i.test(text)) {
    category = "UNCAUGHT_SQL_ERROR";
    origin = sqlstate ? "POSTGRESQL" : "UNPROVEN";
  } else if (/\bnot ok\s+\d+\b|\bfailed (?:assertion|tests?)\b|\bResult\s*:\s*FAIL\b/i.test(text)) {
    category = "ASSERTION_FAILED";
    origin = "PGTAP_ASSERTION";
  } else if (/\bbail out!\b/i.test(text) || /(?:incomplete|plan mismatch|numbering is incomplete|test count mismatch)/i.test(diagnostic)) {
    category = "PLAN_INCOMPLETE_OR_INTERRUPTED";
    origin = "PGTAP_STREAM";
  } else if (code !== null) {
    category = "PROCESS_EXIT";
    origin = "PROCESS";
  }
  return { category, origin, sqlstate };
}

export function pgTapCounts(output, planned = null) {
  const lines = String(output ?? "").split(/\r?\n/u);
  const assertions = lines.filter((line) => /^\s*(?:ok|not ok)\s+\d+\b/i.test(line));
  const failed = assertions.filter((line) => /^\s*not ok\b/i.test(line)).length;
  const plan = lines.map(parsePlanLine).find((value) => value !== null) ?? planned;
  const summaryTests = String(output ?? "").match(/\bTests\s*=\s*(\d+)\b/i)?.[1];
  const summaryFailed = String(output ?? "").match(/\bFailed\s*=\s*(\d+)\b/i)?.[1];
  const executed = assertions.length || (summaryTests ? Number(summaryTests) : null);
  const failedCount = assertions.length > 0 ? failed : summaryFailed ? Number(summaryFailed) : null;
  return {
    planned: plan ?? null,
    executed,
    passed: executed === null || failedCount === null ? null : Math.max(0, executed - failedCount),
    failed: failedCount,
  };
}

export function runCommand(command, args, { logName, env = trustedCommandEnvironment(process.env, [command]), timeoutMs = DEFAULT_PROCESS_TIMEOUT_MS } = {}) {
  return new Promise((resolveResult, rejectResult) => {
    const child = spawn(command, args, { cwd: repositoryRoot, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let externallyCancelled = null;
    let settled = false;
    let forceKillTimer = null;
    let closeDeadline = null;
    let orphanDrainTimer = null;
    const signalChild = (signal) => {
      if (!child.pid) return;
      try {
        if (process.platform !== "win32") process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch { /* The process group may already have exited. */ }
    };
    const terminate = (signal) => {
      signalChild(signal);
      forceKillTimer = setTimeout(() => signalChild("SIGKILL"), 5000);
      forceKillTimer.unref();
      closeDeadline = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, 6500);
      closeDeadline.unref();
    };
    const onTerm = () => { externallyCancelled = "SIGTERM"; terminate("SIGTERM"); };
    const onInt = () => { externallyCancelled = "SIGINT"; terminate("SIGTERM"); };
    process.once("SIGTERM", onTerm);
    process.once("SIGINT", onInt);
    const timeout = setTimeout(() => {
      timedOut = true;
      terminate("SIGTERM");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdoutBytes += chunk.length; stdout = captureProcessText(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderrBytes += chunk.length; stderr = captureProcessText(stderr, chunk); });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      process.removeListener("SIGTERM", onTerm);
      process.removeListener("SIGINT", onInt);
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (closeDeadline) clearTimeout(closeDeadline);
      if (orphanDrainTimer) clearTimeout(orphanDrainTimer);
      rejectResult(error);
    });
    child.once("exit", () => {
      clearTimeout(timeout);
      if (timedOut || externallyCancelled) return;
      orphanDrainTimer = setTimeout(() => {
        if (!settled) terminate("SIGTERM");
      }, 1000);
      orphanDrainTimer.unref();
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      process.removeListener("SIGTERM", onTerm);
      process.removeListener("SIGINT", onInt);
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (closeDeadline) clearTimeout(closeDeadline);
      if (orphanDrainTimer) clearTimeout(orphanDrainTimer);
      const output = `${stdout}${stderr}`;
      mkdirSync(logDirectory, { recursive: true });
      writeFileSync(resolve(logDirectory, `${logName}.log`), output, "utf8");
      resolveResult({
        code: code ?? 1,
        signal: externallyCancelled ?? signal,
        stdout,
        stderr,
        output,
        timedOut,
        externallyCancelled: Boolean(externallyCancelled),
        outputTruncated: stdoutBytes > MAX_CAPTURED_PROCESS_BYTES || stderrBytes > MAX_CAPTURED_PROCESS_BYTES,
      });
    });
  });
}
