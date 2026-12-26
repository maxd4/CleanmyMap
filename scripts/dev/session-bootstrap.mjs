import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { PYTHON_MAINTENANCE_MINIMUM_VERSION, resolvePythonRuntime } from "../ci/python-executable.mjs";

const ROOT = process.cwd();
const REQUIRED = [
  "AGENTS.md",
  "documentation/sessions/project_context.md",
  "documentation/sessions/history/latest-session.md",
];

function mustExist(relativePath, root = ROOT) {
  const absolutePath = join(root, relativePath);
  if (!existsSync(absolutePath)) {
    throw new Error(`Missing required bootstrap file: ${relativePath}`);
  }
}

function gitRaw(args, root = ROOT) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
}

function git(args, root = ROOT) {
  return gitRaw(args, root).trim();
}

export function summarizeWorktreeStatus(porcelain, maxEntries = 12) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 0) throw new RangeError("maxEntries must be a non-negative integer.");
  const tokens = String(porcelain ?? "").split("\0");
  const entries = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token || token.startsWith("## ")) continue;
    const code = token.slice(0, 2);
    const file = token.slice(3);
    const source = /[RC]/.test(code) ? tokens[++index] ?? "" : "";
    entries.push({ code, file, ...(source ? { source } : {}) });
  }
  const untracked = entries.filter(({ code }) => code === "??").length;
  const tracked = entries.filter(({ code }) => code !== "??");
  const staged = tracked.filter(({ code }) => code[0] !== " ").length;
  const unstaged = tracked.filter(({ code }) => code[1] !== " ").length;
  const displayed = entries.slice(0, maxEntries);
  const omitted = Math.max(0, entries.length - displayed.length);
  const lines = [
    `WORKTREE_FILES total=${entries.length} tracked=${tracked.length} staged=${staged} unstaged=${unstaged} untracked=${untracked}`,
    entries.length === 0 ? "WORKTREE_STATUS=(clean)" : `WORKTREE_STATUS showing=${displayed.length}/${entries.length} omitted=${omitted}`,
    ...displayed.map(({ code, file, source }) => `${code} ${JSON.stringify(file)}${source ? ` <- ${JSON.stringify(source)}` : ""}`),
  ];
  return { entries, tracked: tracked.length, staged, unstaged, untracked, omitted, text: lines.join("\n") };
}

export function collectGitResumeContext(root = ROOT, runGit = git, { maxStatusEntries = 12 } = {}) {
  const branch = runGit(["branch", "--show-current"], root);
  if (branch !== "main") {
    throw new Error(`MAIN_ONLY_MULTI_WRITER requires branch main; found ${branch || "detached HEAD"}.`);
  }
  const runGitRaw = runGit === git ? gitRaw : runGit;
  const worktree = summarizeWorktreeStatus(runGitRaw(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root), maxStatusEntries);
  return {
    head: runGit(["rev-parse", "HEAD"], root),
    originMain: runGit(["rev-parse", "origin/main"], root),
    log: runGit(["log", "-5", "--oneline", "origin/main"], root),
    status: worktree.text,
    worktree,
  };
}

function runBudgetSummary(root) {
  const result = spawnSync(process.execPath, [join(root, "scripts", "dev", "context-budget-check.mjs"), "--summary"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "", error: result.error };
}

export function main(args = process.argv.slice(2), dependencies = {}) {
  const root = dependencies.root ?? ROOT;
  const log = dependencies.log ?? console.log;
  const warn = dependencies.warn ?? console.warn;
  const unknown = args.filter((arg) => arg !== "--with-budget");
  if (unknown.length) {
    warn(`Usage: session-bootstrap.mjs [--with-budget] (unknown: ${unknown.join(", ")})`);
    return { exitCode: 2 };
  }
  for (const file of REQUIRED) {
    if (dependencies.mustExist) dependencies.mustExist(root, file);
    else mustExist(file, root);
  }
  const context = collectGitResumeContext(root, dependencies.runGit ?? git, { maxStatusEntries: dependencies.maxStatusEntries ?? 12 });
  log("Session bootstrap ready.");
  log("MODEL=MAIN-ONLY/MULTI-WRITER-COORDONNE");
  log("BRANCH=main");
  log(`HEAD=${context.head}`);
  log(`ORIGIN_MAIN=${context.originMain}`);
  log("RECENT_ORIGIN_MAIN:");
  log(context.log || "(no commits)");
  log(context.status);
  let exitCode = 0;
  if (args.includes("--with-budget")) {
    const result = (dependencies.runBudget ?? runBudgetSummary)(root);
    const status = result.status === 0 ? "PASS" : "FAIL";
    log(`SESSION_BUDGET=${status}`);
    const budgetOutput = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    if (budgetOutput) log(budgetOutput);
    if (result.error) warn(`SESSION_BUDGET_ERROR=${result.error.message}`);
    if (result.status !== 0) exitCode = result.status || 1;
  }
  try {
    const python = (dependencies.resolvePython ?? resolvePythonRuntime)({ root, minimumVersion: PYTHON_MAINTENANCE_MINIMUM_VERSION });
    log(`PYTHON_RUNTIME=AVAILABLE version=${python.version.join(".")} source=${python.source}`);
  } catch (error) {
    warn(`PYTHON_RUNTIME=UNAVAILABLE required=3.14+ (${error.message})`);
  }
  log(`FILES_VERIFIED=${REQUIRED.length}`);
  return { exitCode, context };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main().exitCode;
}
