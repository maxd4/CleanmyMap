import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Temporary Git repositories must not inherit the enclosing candidate's identity
// or Git's repository/index overrides. Keep the parent environment intact.
const REPOSITORY_KEYS = new Set([
  "CMM_CANONICAL_REPO_ROOT", "CMM_VALIDATION_SCOPE", "CMM_NODE_TEST_BASE_SHA", "CANDIDATE_SHA",
  "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX", "GIT_NAMESPACE", "GIT_SHALLOW_FILE",
]);

export function temporaryRepositoryEnvironment(source = process.env) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => {
    const name = key.toUpperCase();
    return !name.startsWith("CMM_DYNAMIC_CANDIDATE_") && !REPOSITORY_KEYS.has(name);
  }));
}

export function temporaryRepositoryGit(root) {
  const env = temporaryRepositoryEnvironment();
  return (...args) => execFileSync("git", args, {
    cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function initializeTemporaryRepository(root) {
  const git = temporaryRepositoryGit(root);
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@localhost");
  return git;
}

export function writeTemporaryRepositoryFile(root, file, contents) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

// Node's test runner executes each file in its own process. Some fixture tests
// also call repository helpers in-process, so isolate that test process too.
export function isolateTestRepositoryEnvironment() {
  const clean = temporaryRepositoryEnvironment();
  for (const key of Object.keys(process.env)) {
    if (!Object.hasOwn(clean, key)) delete process.env[key];
  }
}
