import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { PYTHON_MAINTENANCE_MINIMUM_VERSION, resolvePythonRuntime } from "../ci/python-executable.mjs";

const ROOT = process.cwd();
const REQUIRED = [
  "AGENTS.md",
  "documentation/sessions/project_context.md",
  "documentation/sessions/history/latest-session.md",
];

function mustExist(relativePath) {
  const absolutePath = join(ROOT, relativePath);
  if (!existsSync(absolutePath)) {
    throw new Error(`Missing required bootstrap file: ${relativePath}`);
  }
}

function git(args, root = ROOT) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function collectGitResumeContext(root = ROOT, runGit = git) {
  const branch = runGit(["branch", "--show-current"], root);
  if (branch !== "main") {
    throw new Error(`MAIN_ONLY_MULTI_WRITER requires branch main; found ${branch || "detached HEAD"}.`);
  }
  return {
    head: runGit(["rev-parse", "HEAD"], root),
    originMain: runGit(["rev-parse", "origin/main"], root),
    log: runGit(["log", "-5", "--oneline", "origin/main"], root),
    status: runGit(["status", "--short", "--branch"], root),
  };
}

export function main() {
  for (const file of REQUIRED) mustExist(file);
  const context = collectGitResumeContext();
  console.log("Session bootstrap ready.");
  console.log("MODEL=MAIN-ONLY/MULTI-WRITER-COORDONNE");
  console.log("BRANCH=main");
  console.log(`HEAD=${context.head}`);
  console.log(`ORIGIN_MAIN=${context.originMain}`);
  console.log("RECENT_ORIGIN_MAIN:");
  console.log(context.log || "(no commits)");
  console.log("WORKTREE_STATUS:");
  console.log(context.status || "(clean)");
  try {
    const python = resolvePythonRuntime({ root: ROOT, minimumVersion: PYTHON_MAINTENANCE_MINIMUM_VERSION });
    console.log(`PYTHON_RUNTIME=AVAILABLE version=${python.version.join(".")} source=${python.source}`);
  } catch (error) {
    console.warn(`PYTHON_RUNTIME=UNAVAILABLE required=3.14+ (${error.message})`);
  }
  console.log("Files verified:");
  for (const file of REQUIRED) console.log(`- ${file}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
