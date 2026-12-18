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

// Node's test runner executes each file in its own process. Some fixture tests
// also call repository helpers in-process, so isolate that test process too.
export function isolateTestRepositoryEnvironment() {
  const clean = temporaryRepositoryEnvironment();
  for (const key of Object.keys(process.env)) {
    if (!Object.hasOwn(clean, key)) delete process.env[key];
  }
}
