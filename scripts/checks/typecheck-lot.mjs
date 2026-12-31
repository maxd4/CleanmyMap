import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { packageManagerInvocation } from "../ci/package-manager-invocation.mjs";

const WINDOWS_TSC_DIAGNOSTIC_RE = /^(?<file>.+?)\((?<line>\d+),(?<column>\d+)\):\s*error\s+(?<code>TS\d+):\s*(?<message>.+)$/;
const COLON_TSC_DIAGNOSTIC_RE = /^(?<file>.+?):(?<line>\d+):(?<column>\d+)\s*-\s*error\s+(?<code>TS\d+):\s*(?<message>.+)$/;

function normalizeRepoPath(rawPath, workspacePrefix = "") {
  const normalized = String(rawPath ?? "").trim().replaceAll("\\", "/").replace(/^\.\//, "");
  if (!normalized) return "";
  if (!workspacePrefix) return normalized;
  const prefix = workspacePrefix.replaceAll("\\", "/").replace(/\/+$/, "");
  if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return normalized;
  if (normalized.startsWith("apps/") || normalized.startsWith("scripts/") || normalized.startsWith("packages/")) {
    return normalized;
  }
  return `${prefix}/${normalized}`;
}

export function parseTypeScriptDiagnostics(output, workspacePrefix = "apps/web") {
  const diagnostics = [];
  const lines = String(output ?? "").split(/\r?\n/);
  for (const line of lines) {
    const match = WINDOWS_TSC_DIAGNOSTIC_RE.exec(line) ?? COLON_TSC_DIAGNOSTIC_RE.exec(line);
    if (!match?.groups) continue;
    const file = normalizeRepoPath(match.groups.file, workspacePrefix);
    if (!file) continue;
    diagnostics.push({
      file,
      line: Number(match.groups.line),
      column: Number(match.groups.column),
      code: match.groups.code,
      message: match.groups.message.trim(),
      raw: line.trim(),
    });
  }
  return diagnostics;
}

export function parseGitDirtyFiles(statusOutput) {
  const dirty = new Set();
  const lines = String(statusOutput ?? "").split(/\r?\n/);
  for (const line of lines) {
    if (line.length < 4) continue;
    const rawEntry = line.slice(3).trim();
    if (!rawEntry) continue;
    const arrowIndex = rawEntry.indexOf(" -> ");
    if (arrowIndex >= 0) {
      dirty.add(normalizeRepoPath(unquoteGitPath(rawEntry.slice(0, arrowIndex))));
      dirty.add(normalizeRepoPath(unquoteGitPath(rawEntry.slice(arrowIndex + 4))));
    } else {
      dirty.add(normalizeRepoPath(unquoteGitPath(rawEntry)));
    }
  }
  dirty.delete("");
  return dirty;
}

function unquoteGitPath(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replaceAll('\\"', '"').replaceAll("\\\\", "\\");
  }
  return trimmed;
}

export function classifyTypecheckDiagnostics({
  exitCode,
  diagnostics,
  lotFiles,
  dirtyFiles,
}) {
  const normalizedLot = new Set([...lotFiles].map((file) => normalizeRepoPath(file)).filter(Boolean));
  const normalizedDirty = new Set([...dirtyFiles].map((file) => normalizeRepoPath(file)).filter(Boolean));
  const blocking = [];
  const foreignDirty = [];

  for (const diagnostic of diagnostics) {
    const file = normalizeRepoPath(diagnostic.file);
    const isInLot = normalizedLot.has(file);
    const isForeignDirty = !isInLot && normalizedDirty.has(file);
    if (isForeignDirty) {
      foreignDirty.push({ ...diagnostic, file, reason: "DIRTY_FOREIGN" });
    } else {
      blocking.push({
        ...diagnostic,
        file,
        reason: isInLot ? "IN_LOT" : "CLEAN_CONSUMER_OR_UNATTRIBUTED",
      });
    }
  }

  const unparsedError = exitCode !== 0 && diagnostics.length === 0;
  const status = unparsedError || blocking.length > 0
    ? "FAIL"
    : foreignDirty.length > 0
      ? "PASS_WITH_FOREIGN_DIRTY"
      : "PASS";

  return { status, blocking, foreignDirty, unparsedError };
}

function parseCliArgs(argv) {
  let workspace = "apps/web";
  let json = false;
  let tscOutputFile = "";
  const lotFiles = [];

  for (const arg of argv) {
    if (arg === "--json") {
      json = true;
    } else if (arg.startsWith("--workspace=")) {
      workspace = arg.slice("--workspace=".length).trim();
    } else if (arg.startsWith("--tsc-output-file=")) {
      tscOutputFile = arg.slice("--tsc-output-file=".length).trim();
    } else if (arg.startsWith("--files=")) {
      for (const item of arg.slice("--files=".length).split(",")) {
        const normalized = normalizeRepoPath(item);
        if (normalized) lotFiles.push(normalized);
      }
    } else if (arg === "--help" || arg === "-h") {
      return { help: true, workspace, json, tscOutputFile, lotFiles };
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (workspace !== "apps/web" && workspace !== "apps/mobile") {
    throw new Error(`Unsupported workspace "${workspace}" (expected apps/web or apps/mobile).`);
  }

  return { help: false, workspace, json, tscOutputFile, lotFiles };
}

function runCommand(command, args, cwd) {
  const invocation = command === "git"
    ? { executable: gitExecutable(), prefixArgs: [] }
    : packageManagerInvocation({
      name: "npm",
      executable: process.platform === "win32" ? "npm.cmd" : "npm",
    });
  return spawnSync(invocation.executable, [...invocation.prefixArgs, ...args], {
    cwd,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024,
  });
}

function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: node scripts/checks/typecheck-lot.mjs --files=path1,path2 [--workspace=apps/web|apps/mobile] [--json]");
    return 0;
  }

  const repoRoot = process.cwd();
  const gitResult = runCommand("git", ["status", "--porcelain=v1"], repoRoot);
  if (gitResult.status !== 0) {
    console.error("Failed to read git status for typecheck attribution.");
    return 1;
  }
  const dirtyFiles = parseGitDirtyFiles(gitResult.stdout);

  let tscExitCode = 0;
  let tscOutput = "";
  if (options.tscOutputFile) {
    tscOutput = fs.readFileSync(path.resolve(repoRoot, options.tscOutputFile), "utf8");
    tscExitCode = tscOutput.trim() ? 1 : 0;
  } else {
    const typecheckResult = runCommand("npm", ["run", "typecheck", "-w", options.workspace], repoRoot);
    tscExitCode = typecheckResult.status ?? 1;
    tscOutput = `${typecheckResult.stdout ?? ""}\n${typecheckResult.stderr ?? ""}`;
  }

  const diagnostics = parseTypeScriptDiagnostics(tscOutput, options.workspace);
  const result = classifyTypecheckDiagnostics({
    exitCode: tscExitCode,
    diagnostics,
    lotFiles: options.lotFiles,
    dirtyFiles,
  });

  if (options.json) {
    console.log(JSON.stringify({ workspace: options.workspace, lotFiles: options.lotFiles, ...result }, null, 2));
  } else {
    console.log(`typecheck:lot (${options.workspace}): ${result.status}`);
    if (result.unparsedError) {
      console.error("Unparsed typecheck failure (fail-closed):");
      console.error(tscOutput.trim().slice(0, 4000));
    }
    if (result.blocking.length > 0) {
      console.error(`Blocking errors (${result.blocking.length}):`);
      for (const item of result.blocking) {
        console.error(`  [${item.reason}] ${item.file}:${item.line}:${item.column} ${item.code}: ${item.message}`);
      }
    }
    if (result.foreignDirty.length > 0) {
      console.log(`Foreign dirty errors (${result.foreignDirty.length}) — not blocking this lot:`);
      for (const item of result.foreignDirty) {
        console.log(`  [DIRTY_FOREIGN] ${item.file}:${item.line}:${item.column} ${item.code}: ${item.message}`);
      }
    }
  }

  return result.status === "FAIL" ? 1 : 0;
}

const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
