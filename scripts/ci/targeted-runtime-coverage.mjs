import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { gitExecutable } from "./git-executable.mjs";
import { PYTHON_MAINTENANCE_MINIMUM_VERSION, resolvePythonExecutable as resolvePython } from "./python-executable.mjs";
import { directScriptTestDependencies, discoverScriptTestFiles, EXCLUSIVE_SCRIPT_TEST_FILES, selectDevelopmentScriptTests } from "./run-script-tests.mjs";
import { readFileNoFollowSync, resolvePathWithinRoot } from "./safe-paths.mjs";
import { runWithExecutionEvidence, verifyExecutionEvidence } from "../checks/execution-evidence.mjs";
import { assertCoverageCandidateIdentity, verifyDynamicCandidateMaterialization } from "./validation-evidence.mjs";
import { hasSameCoverageCandidateSnapshot, resolveCoverageCandidate } from "./coverage-publication.mjs";
import { reserveArtifactFamily } from "./candidate-lifecycle.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const normalize = (value) => value.replaceAll("\\", "/");
// Node still isolates each test file in its own process. Bound the number of
// simultaneous files while keeping a single c8 process and V8 output directory.
const NODE_TEST_CONCURRENCY = 3;
// Start measured long-running suites first while preserving the full selection.
const NODE_LONG_RUNNING_TESTS = [
  "scripts/ci/publish-main.test.mjs",
  "scripts/ci/duplication-publication.test.mjs",
  "scripts/checks/reception-gate.test.mjs",
  "scripts/ci/playwright-compact-diagnostics.test.mjs",
];
function scheduleNodeTests(tests) {
  return [...NODE_LONG_RUNNING_TESTS.filter((file) => tests.includes(file)),
    ...tests.filter((file) => !NODE_LONG_RUNNING_TESTS.includes(file))];
}
// These suites exercise real processes and Git repositories. The complete
// selection always includes them; fast measurements report them as deferred.
const NODE_INTEGRATION_TESTS = new Set([
  ...EXCLUSIVE_SCRIPT_TEST_FILES,
  "scripts/ci/duplication-publication.test.mjs",
  "scripts/checks/reception-gate.test.mjs",
]);
const git = (repositoryRoot, args) => execFileSync(gitExecutable(), args, {
  cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
}).trim();

export function resolvePythonExecutable({ platform = process.platform, root: repositoryRoot = root, fileExists = fs.existsSync, spawn } = {}) {
  return resolvePython({ platform, root: repositoryRoot, fileExists, spawn, minimumVersion: PYTHON_MAINTENANCE_MINIMUM_VERSION });
}

function pythonForScope(scope, repositoryRoot) {
  return scope === "python" ? resolvePythonExecutable({ root: repositoryRoot }) : null;
}

export function coverageCandidateIdentity({ repositoryRoot, scope }) {
  const candidate = resolveCoverageCandidate({ repositoryRoot });
  return assertCoverageCandidateIdentity({
    repositoryRoot, candidateSha: candidate.candidateSha, candidateScope: candidate.candidateScope, scope,
  });
}

export function normalizeTargetFiles(files, scope) {
  const prefix = { node: ["scripts/", "apps/web/scripts/"], mobile: ["apps/mobile/"], python: ["maintenance/python/"] }[scope];
  if (!prefix || !Array.isArray(files) || !files.length) throw new Error("TARGET_FILES_REQUIRED");
  const targets = [...new Set(files.map(normalize))].sort();
  if (targets.some((file) => !prefix.some((p) => file.startsWith(p))
    || file.split("/").some((part) => !part || part === "." || part === "..")
    || !/\.(?:[cm]?[jt]sx?|py)$/.test(file)
    || /(?:\.test\.|\.spec\.|\/test_|_test\.py$)/.test(file))) throw new Error("INVALID_TARGET_FILE");
  return targets;
}

const pythonSelector = String.raw`
import ast, json, pathlib, sys
root = pathlib.Path("maintenance/python")
targets = json.loads(sys.argv[1])
sources = {}
for directory in (root / "src", root / "scripts", root / "tests"):
    for file in directory.rglob("*.py"):
        if any(part in (".venv", "__pycache__") for part in file.parts): continue
        name = file.relative_to(root).as_posix()
        try:
            tree = ast.parse(file.read_text(encoding="utf-8-sig"))
            imports = set()
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imports.update(alias.name for alias in node.names)
                elif isinstance(node, ast.ImportFrom):
                    if node.module: imports.add(node.module)
                    imports.update(alias.name for alias in node.names)
            sources[name] = imports
        except (SyntaxError, UnicodeError):
            sources[name] = set()
def modules(name):
    parts = name.removesuffix(".py").split("/")
    return {".".join(parts), ".".join(parts[1:]), parts[-1]}
wanted = set(targets)
while True:
    found = {name for name, imports in sources.items() if any(
        imp == mod or imp.startswith(mod + ".")
        for target in wanted for mod in modules(target) if mod
        for imp in imports)}
    if found <= wanted: break
    wanted |= found
tests = sorted(name for name in wanted if name.startswith("tests/") and pathlib.Path(name).name.startswith("test_"))
for target in targets:
    stem = pathlib.Path(target).stem
    tests += [name for name in sources if name.startswith("tests/") and pathlib.Path(name).name == "test_" + stem + ".py"]
print(json.dumps(sorted({"maintenance/python/" + name for name in tests})))
`;

export function selectTargetedTests({ repositoryRoot = root, scope, files, mode = "complete", pythonExecutable = pythonForScope(scope, repositoryRoot) }) {
  const targets = normalizeTargetFiles(files, scope);
  if (!["complete", "fast"].includes(mode) || (mode === "fast" && scope !== "node")) throw new Error("INVALID_TARGETED_COVERAGE_MODE");
  if (scope === "node") {
    const allFiles = discoverScriptTestFiles(repositoryRoot);
    const selection = selectDevelopmentScriptTests({ allFiles, changedFiles: targets, root: repositoryRoot, includeIncomplete: true });
    if (!selection.reason.includes("transitive imports")) {
      const dirs = new Set(targets.map((file) => path.posix.dirname(file)));
      const local = allFiles.filter((file) => dirs.has(path.posix.dirname(file)));
      if (!local.length || local.length > 50) throw new Error("NODE_TARGET_SELECTION_INCOMPLETE");
      return partitionNodeSelection({ tests: local, reason: "directory fallback; dependency graph incomplete" }, mode, repositoryRoot, targets);
    }
    return partitionNodeSelection({ tests: selection.files, reason: selection.reason }, mode, repositoryRoot, targets);
  }
  if (scope === "mobile") return { tests: targets, reason: "vitest related dependency graph" };
  const output = execFileSync(pythonExecutable, ["-c", pythonSelector,
    JSON.stringify(targets.map((file) => file.slice("maintenance/python/".length)))],
  { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const tests = JSON.parse(output);
  if (!tests.length) throw new Error("PYTHON_TARGET_SELECTION_INCOMPLETE");
  return { tests, reason: "python import graph and matching test names" };
}

function partitionNodeSelection(selection, mode, repositoryRoot, targets) {
  if (mode === "complete") return selection;
  const tests = [];
  const deferredTests = [];
  for (const file of selection.tests) {
    let direct = false;
    if (!NODE_INTEGRATION_TESTS.has(file)) {
      try { direct = directScriptTestDependencies(file, repositoryRoot).some((dependency) => targets.includes(dependency)); }
      catch { /* Unclassified dependencies remain in the complete selection. */ }
    }
    (direct ? tests : deferredTests).push(file);
  }
  return { ...selection, tests, deferredTests, mode: "fast" };
}

export function targetedCoverageCommand({ repositoryRoot = root, scope, files, selection, reportRoot, pythonExecutable = pythonForScope(scope, repositoryRoot) }) {
  const targets = normalizeTargetFiles(files, scope);
  if (scope === "node") {
    const c8 = path.join(path.dirname(require.resolve("c8/package.json")), "bin", "c8.js");
    return { executable: process.execPath, cwd: repositoryRoot, args: [c8, "--all",
      ...targets.flatMap((file) => ["--src", path.posix.dirname(file), "--include", file]),
      `--temp-directory=${path.join(reportRoot, "v8")}`,
      "--reporter=lcov", "--reporter=json-summary", `--reports-dir=${path.join(reportRoot, "scripts/coverage")}`,
      process.execPath, "--test", `--test-concurrency=${NODE_TEST_CONCURRENCY}`, ...scheduleNodeTests(selection.tests)] };
  }
  if (scope === "mobile") {
    const vitest = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");
    return { executable: process.execPath, cwd: path.join(repositoryRoot, "apps/mobile"), args: [
      vitest, "related", ...targets.map((file) => file.slice("apps/mobile/".length)), "--run",
      "--config", "vitest.config.ts", "--configLoader", "runner", "--coverage",
      "--coverage.reporter=json-summary", "--coverage.reporter=lcov",
      `--coverage.reportsDirectory=${path.join(reportRoot, "apps/mobile/coverage")}`,
      ...targets.map((file) => `--coverage.include=${file.slice("apps/mobile/".length)}`),
    ] };
  }
  return { executable: pythonExecutable, cwd: repositoryRoot, args: ["-m", "coverage", "run", "--branch",
    "--source=maintenance/python/src,maintenance/python/scripts", `--data-file=${path.join(reportRoot, ".coverage")}`,
    "-m", "pytest", "-q", ...selection.tests] };
}

function configuration(repositoryRoot, candidateSha, scope) {
  const paths = ["package.json", "package-lock.json", "scripts/ci/targeted-runtime-coverage.mjs",
    "scripts/ci/run-script-tests.mjs", "scripts/checks/coverage-policy.mjs", "scripts/checks/execution-evidence.mjs",
    "scripts/ci/validation-evidence.mjs", "scripts/ci/coverage-publication.mjs",
    ...(scope === "mobile" ? ["apps/mobile/package.json", "apps/mobile/vitest.config.ts"] : []),
    ...(scope === "python" ? ["maintenance/python/pyproject.toml"] : [])];
  const toolVersions = { node: process.version };
  if (scope === "node") toolVersions.c8 = require("c8/package.json").version;
  if (scope === "mobile") toolVersions.vitest = require("vitest/package.json").version;
  if (scope === "python") {
    const executable = resolvePythonExecutable({ root: repositoryRoot });
    const options = { cwd: repositoryRoot, encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "pipe"] };
    toolVersions.python = execFileSync(executable, ["--version"], options).trim();
    toolVersions.coverage = execFileSync(executable, ["-m", "coverage", "--version"], options).trim();
  }
  return hash(JSON.stringify(toolVersions) + "\n" + paths.map((file) => {
    try { return file + ":" + hash(git(repositoryRoot, ["show", `${candidateSha}:${file}`])); }
    catch { return file + ":absent"; }
  }).join("\n"));
}

function cleanCandidate(repositoryRoot) {
  if (git(repositoryRoot, ["status", "--porcelain", "--untracked-files=normal"])) return null;
  return { sha: git(repositoryRoot, ["rev-parse", "HEAD"]), tree: git(repositoryRoot, ["rev-parse", "HEAD^{tree}"]) };
}

function reportPaths(scope) {
  if (scope === "python") return ["maintenance/python/coverage.xml"];
  const dir = scope === "mobile" ? "apps/mobile/coverage" : "scripts/coverage";
  return [dir + "/coverage-summary.json", dir + "/lcov.info"];
}

export function targetedNodeTestEnvironment(environment = process.env) {
  const result = { ...environment };
  // A nested Node test runner otherwise skips files when invoked by a test.
  delete result.NODE_TEST_CONTEXT;
  if (!result.CMM_DYNAMIC_CANDIDATE_ROOT) return result;
  // The materializer's Git shim and candidate identity belong to the parent.
  // Test fixtures create independent repositories and must use the real Git.
  const shim = path.resolve(path.dirname(result.CMM_DYNAMIC_CANDIDATE_ROOT), "git-shim");
  const pathKey = Object.keys(result).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const samePath = (value) => path.resolve(value).toLowerCase() === shim.toLowerCase();
  result[pathKey] = [path.dirname(gitExecutable()), ...(result[pathKey] ?? "").split(path.delimiter)
    .filter((entry) => entry && !samePath(entry))].join(path.delimiter);
  for (const key of ["CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_DYNAMIC_CANDIDATE_SHA", "CMM_CANONICAL_REPO_ROOT", "CMM_VALIDATION_SCOPE"]) delete result[key];
  return result;
}

export function executeTargeted({ repositoryRoot, scope, targets, selection, reportRoot, pythonExecutable, spawn = spawnSync }) {
  fs.mkdirSync(path.join(reportRoot, "maintenance/python"), { recursive: true });
  const command = targetedCoverageCommand({ repositoryRoot, scope, files: targets, selection, reportRoot, pythonExecutable });
  const result = spawn(command.executable, command.args, { cwd: command.cwd, stdio: "inherit", windowsHide: true, timeout: 120_000,
    ...(scope === "node" ? { env: targetedNodeTestEnvironment() } : {}) });
  if (result.error?.code === "ETIMEDOUT") throw new Error("TARGETED_COVERAGE_TIMEOUT", { cause: result.error });
  if (result.error || result.status !== 0) throw new Error("TARGETED_COVERAGE_EXECUTION_FAILED");
  if (scope === "python") {
    const xml = spawn(pythonExecutable, ["-m", "coverage", "xml", `--data-file=${path.join(reportRoot, ".coverage")}`,
      "-o", path.join(reportRoot, "maintenance/python/coverage.xml")], { cwd: repositoryRoot, stdio: "inherit", timeout: 120_000 });
    if (xml.error?.code === "ETIMEDOUT") throw new Error("TARGETED_COVERAGE_XML_TIMEOUT", { cause: xml.error });
    if (xml.error || xml.status !== 0) throw new Error("TARGETED_COVERAGE_XML_FAILED");
  }
  return reportPaths(scope).map((file) => ({ file, sha256: hash(fs.readFileSync(path.join(reportRoot, file))) }));
}

function executionArguments({ repositoryRoot, scope, targets, selection, reportRoot, pythonExecutable, modulePath = fileURLToPath(import.meta.url) }) {
  const payload = { repositoryRoot, scope, targets, selection, reportRoot, pythonExecutable };
  return [process.execPath, modulePath, "--execute-targeted",
    Buffer.from(JSON.stringify(payload)).toString("base64url")];
}

export function runTargetedRuntimeCoverage({ repositoryRoot = root, scope, files, mode = "complete", pythonExecutable = pythonForScope(scope, repositoryRoot) }) {
  if (scope === "python" && pythonExecutable !== resolvePythonExecutable({ root: repositoryRoot }))
    throw new Error("TARGETED_PYTHON_EXECUTABLE_MISMATCH");
  const targets = normalizeTargetFiles(files, scope);
  const selection = selectTargetedTests({ repositoryRoot, scope, files: targets, mode, pythonExecutable });
  if (!selection.tests.length) throw new Error("TARGETED_COVERAGE_NO_TESTS_SELECTED");
  const before = mode === "fast" ? null : cleanCandidate(repositoryRoot);
  const parent = path.join(repositoryRoot, "artifacts/validation/targeted-coverage");
  fs.mkdirSync(parent, { recursive: true });
  const reportRoot = fs.mkdtempSync(path.join(parent, scope + "-"));
  const executionOptions = { repositoryRoot, scope, targets, selection, reportRoot, pythonExecutable };
  let execution = null;
  if (mode === "fast") {
    executeTargeted(executionOptions);
    fs.writeFileSync(path.join(reportRoot, "selection.json"), JSON.stringify({
      status: "DIAGNOSTIC_FAST", scope, targets, selection,
    }, null, 2));
    return { status: "DIAGNOSTIC_FAST", reportRoot, selection };
  }
  if (before) {
    const artifactPath = normalize(path.relative(repositoryRoot, path.join(reportRoot, "execution.json")));
    const argv = executionArguments(executionOptions);
    const result = runWithExecutionEvidence({ repositoryRoot, artifactPath, argv });
    if (result.status !== "PASS") {
      const record = { artifactPath, artifactSha256: result.artifactSha256, argv };
      const canonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
      if (process.env.CMM_VALIDATION_SCOPE === "DYNAMIC_CANDIDATE" && canonicalRoot
        && process.env.CMM_DYNAMIC_CANDIDATE_ROOT && path.resolve(process.env.CMM_DYNAMIC_CANDIDATE_ROOT) === path.resolve(repositoryRoot)) {
        const diagnostic = retainFailedTargetedExecution({ repositoryRoot, evidenceRoot: canonicalRoot, candidateSha: before.sha, record });
        throw new Error(`TARGETED_COVERAGE_EXECUTION_FAILED:diagnostic=${diagnostic}`);
      }
      throw new Error(`TARGETED_COVERAGE_EXECUTION_FAILED:diagnostic=${path.join(repositoryRoot, artifactPath)}`);
    }
    execution = { artifactPath, artifactSha256: result.artifactSha256, argv: result.argv, command: argv.join(" ") };
  } else {
    executeTargeted(executionOptions);
  }
  const after = cleanCandidate(repositoryRoot);
  const reports = reportPaths(scope).map((file) => ({ file, sha256: hash(fs.readFileSync(path.join(reportRoot, file))) }));
  if (!before || JSON.stringify(before) !== JSON.stringify(after)) return { status: "DIAGNOSTIC_WORKTREE", reportRoot };
  const proof = { schema: "TARGETED_RUNTIME_COVERAGE_V1", scope, candidateSha: before.sha, treeSha: before.tree,
    targets, selection, configurationSha256: configuration(repositoryRoot, before.sha, scope), reports, execution };
  const directory = path.join(parent, "verified", before.sha, scope);
  fs.mkdirSync(directory, { recursive: true });
  const pointer = path.join(directory, hash(JSON.stringify(targets)) + ".json");
  const temporary = pointer + "." + randomUUID() + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify({ ...proof, reportDirectory: normalize(path.relative(repositoryRoot, reportRoot)) }), { flag: "wx" });
  fs.renameSync(temporary, pointer);
  if (process.env.CMM_VALIDATION_SCOPE === "DYNAMIC_CANDIDATE" && process.env.CMM_CANONICAL_REPO_ROOT
    && process.env.CMM_DYNAMIC_CANDIDATE_ROOT && path.resolve(process.env.CMM_DYNAMIC_CANDIDATE_ROOT) === path.resolve(repositoryRoot)) {
    retainTargetedCoverageEvidence({ repositoryRoot, evidenceRoot: process.env.CMM_CANONICAL_REPO_ROOT,
      candidateSha: before.sha, files: targets, scope, pythonExecutable });
  }
  return { status: "ATTESTED", proofPath: pointer };
}

// Failed executions are retained for diagnosis only. They never receive a
// coverage proof or enter the reusable bundle namespace.
function retainFailedTargetedExecution({ repositoryRoot, evidenceRoot, candidateSha, record }) {
  const identity = verifyDynamicCandidateMaterialization({ repositoryRoot: evidenceRoot, candidateRoot: repositoryRoot, candidateSha });
  if (!identity.verified || !verifyExecutionEvidence(repositoryRoot, record, candidateSha, { expectedStatus: "FAIL" }))
    throw new Error("TARGETED_COVERAGE_FAILED_EXECUTION_UNVERIFIED");
  const files = [record.artifactPath, record.artifactPath + ".stdout", record.artifactPath + ".stderr"].map((file) => ({
    file, bytes: readFileNoFollowSync(resolvePathWithinRoot(repositoryRoot, file), { maxBytes: 64 * 1024 * 1024 }).bytes,
  }));
  const runId = `targeted-failure-${randomUUID()}`;
  const bundle = resolvePathWithinRoot(evidenceRoot, `artifacts/coverage-publication/${candidateSha}/${runId}`);
  const reservation = reserveArtifactFamily({ repositoryRoot: evidenceRoot, family: "coverage-publication", type: candidateSha,
    runId, outputPath: bundle, maximumBytes: files.reduce((sum, item) => sum + item.bytes.length, 4096) });
  try {
    for (const { file, bytes } of files) {
      const destination = resolvePathWithinRoot(bundle, file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, bytes, { flag: "wx" });
    }
    fs.writeFileSync(path.join(bundle, "diagnostic.json"), JSON.stringify({ status: "FAIL", candidateSha, execution: record }), { flag: "wx" });
    reservation.check();
  } finally { reservation.release(); }
  return path.join(bundle, "diagnostic.json");
}

function retainedTargetedProof({ evidenceRoot, repositoryRoot, candidateSha, scope, targets }) {
  const publication = resolvePathWithinRoot(evidenceRoot, "artifacts/coverage-publication", { label: "coverage publication" });
  if (!fs.existsSync(publication)) return [];
  const found = [];
  const key = hash(JSON.stringify(targets)).slice(0, 16);
  const candidates = fs.readdirSync(publication, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[0-9a-f]{40}$/i.test(entry.name))
    .map((entry) => entry.name).sort((a, b) => Number(b === candidateSha) - Number(a === candidateSha) || a.localeCompare(b));
  if (candidates.length > 256) throw new Error("TARGETED_COVERAGE_SEARCH_LIMIT");
  for (const sha of candidates) {
    if (sha !== candidateSha && !hasSameCoverageCandidateSnapshot(repositoryRoot, sha, candidateSha)) continue;
    const directory = resolvePathWithinRoot(publication, sha, { label: "coverage candidate" });
    const matches = fs.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(`targeted-${scope}-${key}-`))
      .sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of matches) {
      const bundle = resolvePathWithinRoot(directory, entry.name, { label: "targeted coverage bundle" });
      const proofPath = resolvePathWithinRoot(bundle, "proof.json", { label: "targeted coverage proof" });
      if (fs.existsSync(proofPath)) found.push({ bundle, proofPath, sha });
      if (found.length > 256) throw new Error("TARGETED_COVERAGE_SEARCH_LIMIT");
    }
  }
  return found;
}

// Reuse a verified superset or several independently verified subsets. Every
// bundle is checked against its complete original selection before any file
// from it is admitted to the requested perimeter.
export function findRetainedTargetedCoverage({ repositoryRoot, evidenceRoot = repositoryRoot, scope, candidateSha, files,
  pythonExecutable = pythonForScope(scope, repositoryRoot) }) {
  const missing = new Set(normalizeTargetFiles(files, scope));
  const publication = resolvePathWithinRoot(evidenceRoot, "artifacts/coverage-publication", { label: "coverage publication" });
  const proofs = [];
  const rejected = [];
  if (!fs.existsSync(publication)) return { proofs, missing: [...missing], rejected };
  const candidates = fs.readdirSync(publication, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[0-9a-f]{40}$/i.test(entry.name))
    .map((entry) => entry.name).sort((a, b) => Number(b === candidateSha) - Number(a === candidateSha) || a.localeCompare(b));
  if (candidates.length > 256) throw new Error("TARGETED_COVERAGE_SEARCH_LIMIT");
  let scanned = 0;
  for (const sha of candidates) {
    const directory = resolvePathWithinRoot(publication, sha);
    const bundles = fs.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(`targeted-${scope}-`)).sort((a, b) => a.name.localeCompare(b.name));
    if (!bundles.length) continue;
    if (sha !== candidateSha && !hasSameCoverageCandidateSnapshot(repositoryRoot, sha, candidateSha)) continue;
    for (const entry of bundles) {
      if (++scanned > 256) throw new Error("TARGETED_COVERAGE_SEARCH_LIMIT");
      try {
        const bundle = resolvePathWithinRoot(directory, entry.name);
        const proof = JSON.parse(readFileNoFollowSync(resolvePathWithinRoot(bundle, "proof.json"), { maxBytes: 1024 * 1024 }).bytes);
        const targets = normalizeTargetFiles(proof.targets, scope);
        if (!targets.some((file) => missing.has(file))) continue;
        const verified = validateTargetedRuntimeCoverage({ repositoryRoot, evidenceRoot, scope, candidateSha, files: targets, pythonExecutable });
        const covered = targets.filter((file) => missing.delete(file));
        proofs.push({ ...verified, files: covered });
        if (!missing.size) return { proofs, missing: [], rejected };
      } catch (error) {
        rejected.push(String(error instanceof Error ? error.message : error).slice(0, 300));
      }
    }
  }
  return { proofs, missing: [...missing], rejected };
}

// Only a verified materialization may transfer its already validated evidence.
// The original command and candidate identity remain unchanged in the bundle.
function retainTargetedCoverageEvidence({ repositoryRoot, evidenceRoot, candidateSha, files, scope,
  pythonExecutable = pythonForScope(scope, repositoryRoot) }) {
  const materialization = verifyDynamicCandidateMaterialization({ repositoryRoot: evidenceRoot, candidateRoot: repositoryRoot, candidateSha });
  if (!materialization.verified) throw new Error(`TARGETED_COVERAGE_MATERIALIZATION_UNVERIFIED:${materialization.reason}`);
  const verified = validateTargetedRuntimeCoverage({ repositoryRoot, scope, candidateSha, files, pythonExecutable, searchRetained: false });
  const targets = normalizeTargetFiles(files, scope);
  const pointer = resolvePathWithinRoot(repositoryRoot,
    `artifacts/validation/targeted-coverage/verified/${candidateSha}/${scope}/${hash(JSON.stringify(targets))}.json`);
  const proof = JSON.parse(readFileNoFollowSync(pointer, { maxBytes: 1024 * 1024 }).bytes);
  const reportDirectory = normalize(proof.reportDirectory);
  if (!/^artifacts\/validation\/targeted-coverage\/(?:node|mobile|python)-[a-z0-9]+$/i.test(reportDirectory)
    || proof.execution.artifactPath !== reportDirectory + "/execution.json") throw new Error("TARGETED_COVERAGE_BUNDLE_PATH_INVALID");
  const relatives = [...reportPaths(scope), "execution.json", "execution.json.stdout", "execution.json.stderr"]
    .map((file) => `${reportDirectory}/${file}`);
  const contents = relatives.map((file) => ({ file, bytes: readFileNoFollowSync(
    resolvePathWithinRoot(repositoryRoot, file), { maxBytes: 64 * 1024 * 1024, label: "targeted coverage evidence" }).bytes }));
  const payload = Buffer.from(JSON.stringify({ ...proof, originRepositoryRoot: path.resolve(repositoryRoot) }));
  const runId = `targeted-${scope}-${hash(JSON.stringify(targets)).slice(0, 16)}-${randomUUID()}`;
  const relativeBundle = `artifacts/coverage-publication/${candidateSha}/${runId}`;
  const bundle = resolvePathWithinRoot(evidenceRoot, relativeBundle);
  const reservation = reserveArtifactFamily({ repositoryRoot: evidenceRoot, family: "coverage-publication", type: candidateSha,
    runId, outputPath: bundle, maximumBytes: contents.reduce((sum, item) => sum + item.bytes.length, payload.length) + 4096 });
  try {
    fs.mkdirSync(bundle, { recursive: true });
    for (const { file, bytes } of contents) {
      const destination = resolvePathWithinRoot(bundle, file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, bytes, { flag: "wx" });
    }
    fs.writeFileSync(path.join(bundle, "proof.json"), payload, { flag: "wx" });
    reservation.check();
  } finally { reservation.release(); }
  return { bundle, sourceRoot: verified.root };
}

export function validateTargetedRuntimeCoverage({ repositoryRoot, scope, candidateSha, files,
  evidenceRoot = repositoryRoot, searchRetained = true, pythonExecutable = pythonForScope(scope, repositoryRoot) }) {
  if (scope === "python" && pythonExecutable !== resolvePythonExecutable({ root: repositoryRoot }))
    throw new Error("TARGETED_PYTHON_EXECUTABLE_MISMATCH");
  const targets = normalizeTargetFiles(files, scope);
  const identity = cleanCandidate(repositoryRoot);
  if (!identity || identity.sha !== candidateSha) throw new Error("TARGETED_CANDIDATE_NOT_CLEAN");
  const pointer = path.join(repositoryRoot, "artifacts/validation/targeted-coverage/verified", candidateSha, scope,
    hash(JSON.stringify(targets)) + ".json");
  const candidates = fs.existsSync(pointer) ? [null] : [];
  if (searchRetained) candidates.push(...retainedTargetedProof({ evidenceRoot, repositoryRoot, candidateSha, scope, targets }));
  if (!candidates.length) throw new Error("TARGETED_COVERAGE_NOT_MEASURED");
  const errors = [];
  for (const retained of candidates) {
    try {
      return validateTargetedProofAt({ repositoryRoot, scope, candidateSha, targets, pythonExecutable, identity, pointer, retained });
    } catch (error) { errors.push(String(error instanceof Error ? error.message : error)); }
  }
  throw new Error(`TARGETED_COVERAGE_PROOF_UNVERIFIED:${[...new Set(errors)].join("|")}`);
}

function validateTargetedProofAt({ repositoryRoot, scope, candidateSha, targets, pythonExecutable, identity, pointer, retained }) {
  const proof = JSON.parse(readFileNoFollowSync(retained?.proofPath ?? pointer, { maxBytes: 1024 * 1024 }).bytes);
  const attestedSha = retained?.sha ?? candidateSha;
  const storageRoot = retained?.bundle ?? repositoryRoot;
  if (proof.schema !== "TARGETED_RUNTIME_COVERAGE_V1" || proof.scope !== scope || proof.candidateSha !== attestedSha
    || proof.treeSha !== identity.tree || JSON.stringify(proof.targets) !== JSON.stringify(targets)
    || proof.configurationSha256 !== configuration(repositoryRoot, candidateSha, scope)
    || JSON.stringify(proof.selection) !== JSON.stringify(selectTargetedTests({ repositoryRoot, scope, files: targets, pythonExecutable })))
    throw new Error("TARGETED_COVERAGE_PROOF_MISMATCH");
  const reportRoot = resolvePathWithinRoot(storageRoot, proof.reportDirectory, { label: "targeted coverage report" });
  const originRoot = retained ? proof.originRepositoryRoot : repositoryRoot;
  if (!originRoot || !path.isAbsolute(originRoot)) throw new Error("TARGETED_COVERAGE_ORIGIN_INVALID");
  const argv = executionArguments({ repositoryRoot: originRoot, scope, targets, selection: proof.selection,
    reportRoot: path.join(originRoot, proof.reportDirectory), pythonExecutable,
    modulePath: retained ? path.join(originRoot, "scripts/ci/targeted-runtime-coverage.mjs") : fileURLToPath(import.meta.url) });
  if (!proof.execution || !verifyExecutionEvidence(storageRoot, proof.execution, attestedSha, { expectedArgv: argv, gitRepositoryRoot: repositoryRoot }))
    throw new Error("TARGETED_COVERAGE_EXECUTION_UNVERIFIED");
  const expected = reportPaths(scope);
  if (!Array.isArray(proof.reports) || proof.reports.length !== expected.length
    || expected.some((file) => !proof.reports.some((report) => report.file === file
      && report.sha256 === hash(fs.readFileSync(path.join(reportRoot, file))))))
    throw new Error("TARGETED_COVERAGE_REPORT_MISMATCH");
  const stdout = fs.readFileSync(resolvePathWithinRoot(storageRoot, proof.execution.artifactPath + ".stdout",
    { label: "targeted execution output" }), "utf8");
  if (!stdout.includes("TARGETED_REPORTS_SHA256:" + hash(JSON.stringify(proof.reports))))
    throw new Error("TARGETED_COVERAGE_EXECUTION_REPORT_MISMATCH");
  return { status: "PASS", root: reportRoot, attestedCandidateSha: attestedSha };
}

export function targetedCoverageArguments(argv) {
  const argument = argv.find((arg) => arg.startsWith("--files="));
  return argument ? argument.slice("--files=".length).split(",").filter(Boolean) : null;
}

export function runCoverageEntryPoint({ argv, scope, repositoryRoot, runDefault, prepareBudget,
  pythonExecutable = pythonForScope(scope, repositoryRoot), runTargeted = runTargetedRuntimeCoverage, log = console.log, reportError = console.error }) {
  const files = targetedCoverageArguments(argv);
  const fast = argv.includes("--fast");
  if (fast && (!files || scope !== "node")) {
    reportError("INVALID_TARGETED_COVERAGE_MODE");
    return 1;
  }
  const noReuseScan = argv.includes("--no-reuse-scan");
  const previousReuseSetting = process.env.CMM_COVERAGE_REUSE_SCAN;
  const previousRunCache = process.env.CMM_COVERAGE_REUSE_SCAN_CACHE;
  const runCache = noReuseScan ? null : previousRunCache ?? path.join(os.tmpdir(), `cleanmymap-coverage-reuse-${process.pid}-${randomUUID()}.json`);
  if (noReuseScan) process.env.CMM_COVERAGE_REUSE_SCAN = "false";
  if (runCache) process.env.CMM_COVERAGE_REUSE_SCAN_CACHE = runCache;
  try {
    if (!files) {
      prepareBudget({ root: repositoryRoot });
      return runDefault({ measure: argv.includes("--measure") || argv.includes("--informative") });
    }
    normalizeTargetFiles(files, scope);
    prepareBudget({ root: repositoryRoot });
    log(JSON.stringify(runTargeted({ repositoryRoot, scope, files, pythonExecutable, ...(fast ? { mode: "fast" } : {}) })));
    return 0;
  } catch (error) {
    reportError(error instanceof Error ? error.message : String(error));
    return 1;
  } finally {
    if (previousReuseSetting === undefined) delete process.env.CMM_COVERAGE_REUSE_SCAN;
    else process.env.CMM_COVERAGE_REUSE_SCAN = previousReuseSetting;
    if (previousRunCache === undefined) delete process.env.CMM_COVERAGE_REUSE_SCAN_CACHE;
    else process.env.CMM_COVERAGE_REUSE_SCAN_CACHE = previousRunCache;
    if (!previousRunCache && runCache) {
      try { fs.rmSync(runCache, { force: true }); } catch { /* The run cache is an optional performance hint. */ }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  && process.argv[2] === "--execute-targeted") {
  const options = JSON.parse(Buffer.from(process.argv[3], "base64url").toString("utf8"));
  const reports = executeTargeted(options);
  process.stdout.write("TARGETED_REPORTS_SHA256:" + hash(JSON.stringify(reports)) + "\n");
}
