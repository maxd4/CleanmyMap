import fs from "node:fs";
import path from "node:path";

const CANDIDATE_LIFECYCLE_FIXTURE_FILES = Object.freeze([
  "scripts/ci/artifact-references.mjs",
  "scripts/ci/artifact-storage-policy.mjs",
  "scripts/ci/candidate-artifact-budget.mjs",
  "scripts/ci/candidate-artifact-lock.mjs",
  "scripts/ci/candidate-artifact-materialization.mjs",
  "scripts/ci/candidate-artifact-path-utils.mjs",
  "scripts/ci/candidate-lifecycle.mjs",
  "scripts/ci/git-executable.mjs",
  "scripts/ci/safe-paths.mjs",
]);

export function copyCandidateLifecycleFixture({ repositoryRoot, fixtureRoot } = {}) {
  if (!repositoryRoot || !fixtureRoot) throw new Error("CANDIDATE_LIFECYCLE_FIXTURE_ROOT_REQUIRED");
  for (const relativePath of CANDIDATE_LIFECYCLE_FIXTURE_FILES) {
    const source = path.join(repositoryRoot, relativePath);
    const target = path.join(fixtureRoot, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
  return CANDIDATE_LIFECYCLE_FIXTURE_FILES;
}
