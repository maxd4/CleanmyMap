import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as gitTools from "./git-executable.mjs";
import * as safePathTools from "./safe-paths.mjs";

const gitExecutable = gitTools.gitExecutable ?? gitTools.default?.gitExecutable;
const resolveLexicalPathWithinRoot = safePathTools.resolveLexicalPathWithinRoot
  ?? safePathTools.default?.resolveLexicalPathWithinRoot;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot
  ?? safePathTools.default?.resolvePathWithinRoot;
if (typeof gitExecutable !== "function") {
  throw new Error("HOST_ENVIRONMENT: git-executable.mjs exposes no compatible gitExecutable function.");
}
if (typeof resolveLexicalPathWithinRoot !== "function" || typeof resolvePathWithinRoot !== "function") {
  throw new Error("HOST_ENVIRONMENT: safe-paths.mjs exposes no compatible bounded path resolvers.");
}

const VALIDATION_EVIDENCE_VERSION = 2;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/i;
export const VALIDATION_EVIDENCE_RELATIVE_ROOT = path.join(
  "artifacts",
  "validation",
  "mode-evidence",
);

export const FULL_VALIDATION_EVIDENCE_RELATIVE_ROOT = path.join("artifacts", "validation", "full");
export const DEPLOY_VALIDATION_EVIDENCE_RELATIVE_ROOT = path.join("artifacts", "validation", "deploy");
export const FULL_VALIDATION_LOCK_RELATIVE_PATH = path.join(FULL_VALIDATION_EVIDENCE_RELATIVE_ROOT, "running.json");

function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function gitHead(repositoryRoot) {
  try {
    return execFileSync(gitExecutable(), ["rev-parse", "HEAD"], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "NO_GIT_HEAD";
  }
}

export function getCandidateSha(repositoryRoot = process.cwd()) {
  return gitHead(repositoryRoot);
}

function readStagedFile(repositoryRoot, relativePath) {
  const safeRelativePath = normalizeCandidatePath(repositoryRoot, relativePath, "STAGED");
  try {
    return execFileSync(gitExecutable(), ["show", `:${safeRelativePath}`], {
      cwd: repositoryRoot,
      encoding: "buffer",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (error) {
    try {
      execFileSync(gitExecutable(), ["ls-files", "--cached", "--error-unmatch", "--", safeRelativePath], {
        cwd: repositoryRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch (indexError) {
      if (indexError?.status === 1) return null;
      throw new Error(`Unable to inspect staged candidate path ${safeRelativePath}: ${indexError instanceof Error ? indexError.message : String(indexError)}`);
    }
    throw new Error(`Unable to read staged candidate path ${safeRelativePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function readCandidateFile(repositoryRoot, relativePath, candidateScope) {
  const safeRelativePath = normalizeCandidatePath(repositoryRoot, relativePath, candidateScope);
  if (candidateScope === "STAGED") return readStagedFile(repositoryRoot, safeRelativePath);
  const absolutePath = resolvePathWithinRoot(repositoryRoot, safeRelativePath, { label: "validation candidate" });
  try {
    return fs.readFileSync(absolutePath);
  } catch {
    return null;
  }
}

function normalizeCandidatePath(repositoryRoot, relativePath, candidateScope = "WORKTREE_LIVE") {
  const normalized = normalizePath(relativePath);
  const resolveCandidatePath = candidateScope === "STAGED"
    ? resolveLexicalPathWithinRoot
    : resolvePathWithinRoot;
  return path.relative(
    path.resolve(repositoryRoot),
    resolveCandidatePath(repositoryRoot, normalized, { label: "validation candidate" }),
  ).replaceAll("\\", "/");
}

function readGitLines(repositoryRoot, args, { allowFailure = true } = {}) {
  try {
    return execFileSync(gitExecutable(), args, {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch (error) {
    if (!allowFailure) throw error;
    return [];
  }
}

export function getWorktreeCandidateFiles(repositoryRoot = process.cwd(), { strict = false, readGitLinesFn = readGitLines } = {}) {
  const generatedDependencyLinks = new Set([
    "node_modules",
    "apps/web/node_modules",
    "apps/mobile/node_modules",
  ]);
  const isGeneratedDependencyLink = (relativePath) => {
    const normalized = normalizePath(relativePath);
    if (!generatedDependencyLinks.has(normalized)) return false;
    try {
      return fs.lstatSync(path.resolve(repositoryRoot, ...normalized.split("/"))).isSymbolicLink();
    } catch {
      return false;
    }
  };
  const readInventory = (args, label) => {
    try {
      return readGitLinesFn(repositoryRoot, args, { allowFailure: !strict });
    } catch (error) {
      throw new Error(
        `Git worktree candidate inventory failed while reading ${label}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  };
  return [...new Set([
    ...readInventory(["diff", "--name-only", "HEAD", "--"], "unstaged tracked files"),
    ...readInventory(["diff", "--cached", "--name-only", "--"], "staged files"),
    ...readInventory(["ls-files", "--others", "--exclude-standard"], "untracked files"),
  ].map(normalizePath))].filter((file) => !isGeneratedDependencyLink(file))
    .sort((left, right) => left.localeCompare(right, "en"));
}

function getStagedCandidateFiles(repositoryRoot = process.cwd()) {
  try {
    return [...new Set(
      readGitLines(repositoryRoot, ["diff", "--cached", "--name-only", "--"], { allowFailure: false }).map(normalizePath),
    )].sort((left, right) => left.localeCompare(right, "en"));
  } catch (error) {
    throw new Error(`STAGED candidate files could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const COVERAGE_IDENTITY_VERSION = 1;
const COVERAGE_CONTROL_PATHS = Object.freeze([
  "scripts/ci/",
  "scripts/checks/coverage-",
  "scripts/checks/check-coverage",
  "scripts/checks/write-coverage",
]);
const NODE_COVERAGE_PATHS = Object.freeze([
  "scripts/",
  "apps/web/scripts/",
  "package.json",
  "package-lock.json",
  "apps/web/package.json",
  "apps/web/package-lock.json",
]);
const PYTHON_COVERAGE_PATHS = Object.freeze([
  "maintenance/python/src/",
  "maintenance/python/scripts/",
  "maintenance/python/tests/",
  "maintenance/python/pyproject.toml",
  "maintenance/python/setup.cfg",
  "maintenance/python/pytest.ini",
  "maintenance/python/tox.ini",
  "maintenance/python/requirements",
  ...COVERAGE_CONTROL_PATHS,
]);
const MOBILE_COVERAGE_PATHS = Object.freeze([
  "apps/mobile/",
  "package.json",
  "package-lock.json",
  "apps/mobile/package.json",
  "apps/mobile/package-lock.json",
  ...COVERAGE_CONTROL_PATHS,
]);

function isCoveragePathForScope(file, scope) {
  const normalized = normalizePath(file);
  if (
    normalized.startsWith("apps/web/coverage/")
    || normalized.startsWith("apps/mobile/coverage/")
    || normalized.startsWith("scripts/coverage/")
    || normalized === "maintenance/python/coverage.xml"
  ) return false;
  const prefixes = scope === "node"
    ? NODE_COVERAGE_PATHS
    : scope === "python"
      ? PYTHON_COVERAGE_PATHS
      : scope === "mobile"
        ? MOBILE_COVERAGE_PATHS
        : [];
  return prefixes.some((prefix) => normalized === prefix || normalized.startsWith(prefix));
}

export function getCandidateTreeSha(repositoryRoot, candidateSha) {
  try {
    return execFileSync(gitExecutable(), ["rev-parse", `${candidateSha}^{tree}`], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export function verifyDynamicCandidateMaterialization({ repositoryRoot, candidateRoot, candidateSha } = {}) {
  const fail = (reason) => ({ verified: false, reason });
  if (!/^[0-9a-f]{40}$/i.test(String(candidateSha ?? "")) || !candidateRoot) return fail("DYNAMIC_CANDIDATE_MATERIALIZATION_MISSING");
  const canonicalRoot = path.resolve(repositoryRoot ?? "");
  const materializedRoot = path.dirname(path.resolve(candidateRoot));
  const markerPath = path.join(materializedRoot, ".cleanmymap-candidate.json");
  try {
    const rootReal = verifyDynamicCandidateMarker({ markerPath, candidateRoot, canonicalRoot, materializedRoot, candidateSha });
    return attestCleanDynamicCandidate({ candidateRoot, candidateSha, canonicalRoot, materializedRoot, rootReal, fail });
  } catch (error) {
    return fail(`DYNAMIC_CANDIDATE_MATERIALIZATION_INVALID: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function verifyDynamicCandidateMarker({ markerPath, candidateRoot, canonicalRoot, materializedRoot, candidateSha }) {
  const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
  const rootReal = fs.realpathSync(candidateRoot);
  const expectedRootReal = fs.realpathSync(path.join(materializedRoot, "tree"));
  const markerMatches = rootReal === expectedRootReal && marker.generated === true
    && marker.cleanupRequired === true && marker.family === "prepush-candidate"
    && marker.purpose === "dynamic-validation" && marker.key === candidateSha
    && path.resolve(marker.repositoryRoot) === canonicalRoot
    && path.resolve(marker.materializedRoot) === materializedRoot;
  if (!markerMatches) throw new Error("DYNAMIC_CANDIDATE_MARKER_MISMATCH");
  return rootReal;
}

function attestCleanDynamicCandidate({ candidateRoot, candidateSha, canonicalRoot, materializedRoot, rootReal, fail }) {
  const head = getCandidateSha(candidateRoot);
  const treeSha = getCandidateTreeSha(candidateRoot, head);
  const status = execFileSync(gitExecutable(), ["status", "--porcelain", "--untracked-files=all"], {
    cwd: candidateRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  if (head !== candidateSha || !/^[0-9a-f]{40}$/i.test(treeSha) || status) {
    return fail(`DYNAMIC_CANDIDATE_TREE_NOT_CLEAN: ${status || "HEAD_OR_TREE_MISMATCH"}`);
  }
  const attestation = {
    verified: true,
    method: "materialized-git-tree-v1",
    candidateSha: head,
    candidateTreeSha: treeSha,
    repositoryRoot: canonicalRoot,
    materializedRoot,
    candidateRoot: rootReal,
  };
  attestation.proofSha = createHash("sha256").update(JSON.stringify(attestation)).digest("hex");
  return attestation;
}

export function verifyCiCheckoutCandidate({ repositoryRoot = process.cwd(), candidateSha, expectedSha } = {}) {
  const fail = (reason) => ({ verified: false, reason });
  if (!COMMIT_SHA_PATTERN.test(String(candidateSha ?? ""))
    || !COMMIT_SHA_PATTERN.test(String(expectedSha ?? ""))) return fail("CI_CHECKOUT_SHA_MISSING");
  const root = path.resolve(repositoryRoot);
  try {
    const head = execFileSync(gitExecutable(), ["rev-parse", "--verify", "HEAD^{commit}"], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (head !== candidateSha || head !== expectedSha) return fail("CI_CHECKOUT_SHA_MISMATCH");
    const candidateTreeSha = execFileSync(gitExecutable(), ["rev-parse", "--verify", `${head}^{tree}`], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!COMMIT_SHA_PATTERN.test(candidateTreeSha)) return fail("CI_CHECKOUT_TREE_MISSING");
    const status = execFileSync(gitExecutable(), ["status", "--porcelain", "--untracked-files=no"], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (status) return fail("CI_CHECKOUT_TRACKED_FILES_CHANGED");
    const proof = {
      verified: true,
      method: "github-actions-checkout-v1",
      candidateSha: head,
      candidateTreeSha,
      repositoryRoot: root,
    };
    proof.proofSha = createHash("sha256").update(JSON.stringify(proof)).digest("hex");
    return proof;
  } catch {
    return fail("CI_CHECKOUT_GIT_VERIFICATION_FAILED");
  }
}

export function isVerifiedDynamicCandidateEvidence(attestation, candidateSha, candidateTreeSha) {
  if (attestation?.verified !== true || attestation.method !== "materialized-git-tree-v1"
    || attestation.candidateSha !== candidateSha || attestation.candidateTreeSha !== candidateTreeSha
    || !/^[0-9a-f]{64}$/i.test(attestation.proofSha ?? "")) return false;
  const { proofSha, ...payload } = attestation;
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex") === proofSha;
}

export function getCoverageCandidateTreeSha(repositoryRoot = process.cwd(), candidateSha) {
  return getCandidateTreeSha(repositoryRoot, candidateSha);
}

export function assertCoverageCandidateIdentity({
  repositoryRoot = process.cwd(),
  candidateSha,
  candidateScope,
  scope,
  expectedIdentity = null,
} = {}) {
  const { normalizedScope, normalizedCandidateScope } = validateCoverageIdentityScopes({ scope, candidateScope });
  const currentSha = getCandidateSha(repositoryRoot);
  const treeSha = getCandidateTreeSha(repositoryRoot, candidateSha);
  if (!COMMIT_SHA_PATTERN.test(String(candidateSha ?? "")) || currentSha !== candidateSha || !/^[0-9a-f]{40}$/i.test(treeSha)) {
    throw new Error(`Coverage candidate identity is not attached to the declared Git SHA: ${candidateSha ?? "<missing>"}.`);
  }

  const relevantDirtyFiles = getWorktreeCandidateFiles(repositoryRoot, {
    strict: normalizedCandidateScope !== "WORKTREE",
  })
    .filter((file) => isCoveragePathForScope(file, normalizedScope));
  const identity = {
    version: COVERAGE_IDENTITY_VERSION,
    method: "git-tree-v1",
    candidateSha,
    candidateScope: normalizedCandidateScope,
    scope: normalizedScope,
    sourceTreeSha: treeSha,
    relevantDirtyFiles,
    verified: normalizedCandidateScope !== "WORKTREE" && relevantDirtyFiles.length === 0,
  };

  if (normalizedCandidateScope !== "WORKTREE" && relevantDirtyFiles.length > 0) {
    throw new Error(
      `Coverage candidate identity is not exact for ${normalizedScope}/${candidateSha}; dirty relevant files: ${relevantDirtyFiles.join(", ")}.`,
    );
  }
  verifyExpectedCoverageIdentity(identity, expectedIdentity, normalizedScope);
  return identity;
}

function validateCoverageIdentityScopes({ scope, candidateScope }) {
  const normalizedScope = String(scope ?? "").toLowerCase();
  if (!["node", "python", "mobile"].includes(normalizedScope)) {
    throw new Error(`Coverage candidate identity is unsupported for scope: ${scope ?? "<missing>"}.`);
  }
  const normalizedCandidateScope = String(candidateScope ?? "").toUpperCase();
  if (!["WORKTREE", "DYNAMIC_CANDIDATE", "CI_CANDIDATE"].includes(normalizedCandidateScope)) {
    throw new Error(`Coverage candidate identity has an unsupported candidate scope: ${candidateScope ?? "<missing>"}.`);
  }
  return { normalizedScope, normalizedCandidateScope };
}

function verifyExpectedCoverageIdentity(identity, expectedIdentity, scope) {
  if (expectedIdentity === null) return;
  const expected = typeof expectedIdentity === "string" ? JSON.parse(expectedIdentity) : expectedIdentity;
  const fields = ["version", "method", "candidateSha", "candidateScope", "scope", "sourceTreeSha"];
  if (fields.some((field) => expected?.[field] !== identity[field])) {
    throw new Error(`Coverage candidate identity changed during ${scope} execution.`);
  }
}

export function createCandidateFingerprint({
  repositoryRoot = process.cwd(),
  candidateScope = "WORKTREE",
  changedFiles = [],
  candidateSha,
  freezeCandidateFiles = false,
} = {}) {
  const scope = String(candidateScope).toUpperCase();
  const candidateFiles = scope === "STAGED" && !freezeCandidateFiles
    ? getStagedCandidateFiles(repositoryRoot)
    : changedFiles;
  const files = [...new Set(candidateFiles.map((file) => normalizeCandidatePath(repositoryRoot, file, scope)))].sort((left, right) => left.localeCompare(right, "en"));
  const hash = createHash("sha256");
  hash.update(JSON.stringify({
    version: VALIDATION_EVIDENCE_VERSION,
    repositoryRoot: path.resolve(repositoryRoot),
    candidateScope: scope,
    gitHead: candidateSha ?? gitHead(repositoryRoot),
    files,
  }));
  for (const file of files) {
    const contents = readCandidateFile(repositoryRoot, file, scope);
    hash.update(`\nFILE:${file}\n`);
    hash.update(contents === null ? "MISSING\n" : contents);
  }
  return hash.digest("hex");
}

function commandKey(command) {
  return {
    executable: command.executable,
    args: command.args ?? [],
  };
}

export function createValidationEvidenceKey({
  candidateFingerprint,
  check,
  candidateScope,
  configuration = {},
} = {}) {
  const payload = {
    version: VALIDATION_EVIDENCE_VERSION,
    candidateFingerprint,
    checkId: check.id,
    command: commandKey(check.command),
    candidateScope,
    configuration,
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      environment: Object.fromEntries(
        ["CI", "NODE_ENV", "TZ", "LANG", "LC_ALL", "NODE_OPTIONS", "VITEST_POOL_SIZE", "VITEST_MAX_THREADS", "VITEST_MIN_THREADS"]
          .filter((key) => process.env[key] !== undefined)
          .map((key) => [key, createHash("sha256").update(String(process.env[key])).digest("hex")]),
      ),
    },
    scheduler: {
      timeoutPolicy: "process-tree-v1",
    },
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
