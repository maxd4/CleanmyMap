import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { gitExecutable } from "./git-executable.mjs";
import { directScriptTestDependencies, discoverScriptTestFiles, EXCLUSIVE_SCRIPT_TEST_FILES, selectDevelopmentScriptTests } from "./run-script-tests.mjs";
import { resolvePathWithinRoot } from "./safe-paths.mjs";
import { runWithExecutionEvidence, verifyExecutionEvidence } from "../checks/execution-evidence.mjs";
import { assertCoverageCandidateIdentity } from "./validation-evidence.mjs";
import { resolveCoverageCandidate } from "./coverage-publication.mjs";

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

export function resolvePythonExecutable({ platform = process.platform, root: repositoryRoot = root, fileExists = fs.existsSync } = {}) {
  const parts = platform === "win32"
    ? ["maintenance", "python", ".venv", "Scripts", "python.exe"]
    : ["maintenance", "python", ".venv", "bin", "python"];
  const executable = path.join(repositoryRoot, ...parts);
  return fileExists(executable) ? executable : "python";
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

export function selectTargetedTests({ repositoryRoot = root, scope, files, mode = "complete", pythonExecutable = resolvePythonExecutable({ root: repositoryRoot }) }) {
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

export function targetedCoverageCommand({ repositoryRoot = root, scope, files, selection, reportRoot, pythonExecutable = resolvePythonExecutable({ root: repositoryRoot }) }) {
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
    "scripts/ci/run-script-tests.mjs", "scripts/checks/coverage-policy.mjs",
    ...(scope === "mobile" ? ["apps/mobile/package.json", "apps/mobile/vitest.config.ts"] : []),
    ...(scope === "python" ? ["maintenance/python/pyproject.toml"] : [])];
  return hash(paths.map((file) => {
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

function executionArguments({ repositoryRoot, scope, targets, selection, reportRoot, pythonExecutable }) {
  const payload = { repositoryRoot, scope, targets, selection, reportRoot, pythonExecutable };
  return [process.execPath, fileURLToPath(import.meta.url), "--execute-targeted",
    Buffer.from(JSON.stringify(payload)).toString("base64url")];
}

export function runTargetedRuntimeCoverage({ repositoryRoot = root, scope, files, mode = "complete", pythonExecutable = resolvePythonExecutable({ root: repositoryRoot }) }) {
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
    if (result.status !== "PASS") throw new Error("TARGETED_COVERAGE_EXECUTION_FAILED");
    execution = { artifactPath, artifactSha256: result.artifactSha256, command: argv.join(" ") };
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
  return { status: "ATTESTED", proofPath: pointer };
}

export function validateTargetedRuntimeCoverage({ repositoryRoot, scope, candidateSha, files, pythonExecutable = resolvePythonExecutable({ root: repositoryRoot }) }) {
  if (scope === "python" && pythonExecutable !== resolvePythonExecutable({ root: repositoryRoot }))
    throw new Error("TARGETED_PYTHON_EXECUTABLE_MISMATCH");
  const targets = normalizeTargetFiles(files, scope);
  const identity = cleanCandidate(repositoryRoot);
  if (!identity || identity.sha !== candidateSha) throw new Error("TARGETED_CANDIDATE_NOT_CLEAN");
  const pointer = path.join(repositoryRoot, "artifacts/validation/targeted-coverage/verified", candidateSha, scope,
    hash(JSON.stringify(targets)) + ".json");
  const proof = JSON.parse(fs.readFileSync(pointer, "utf8"));
  if (proof.schema !== "TARGETED_RUNTIME_COVERAGE_V1" || proof.scope !== scope || proof.candidateSha !== candidateSha
    || proof.treeSha !== identity.tree || JSON.stringify(proof.targets) !== JSON.stringify(targets)
    || proof.configurationSha256 !== configuration(repositoryRoot, candidateSha, scope)
    || JSON.stringify(proof.selection) !== JSON.stringify(selectTargetedTests({ repositoryRoot, scope, files: targets, pythonExecutable })))
    throw new Error("TARGETED_COVERAGE_PROOF_MISMATCH");
  const reportRoot = resolvePathWithinRoot(repositoryRoot, proof.reportDirectory, { label: "targeted coverage report" });
  const argv = executionArguments({ repositoryRoot, scope, targets, selection: proof.selection, reportRoot, pythonExecutable });
  if (!proof.execution || proof.execution.command !== argv.join(" ")
    || !verifyExecutionEvidence(repositoryRoot, proof.execution, candidateSha))
    throw new Error("TARGETED_COVERAGE_EXECUTION_UNVERIFIED");
  const expected = reportPaths(scope);
  if (!Array.isArray(proof.reports) || proof.reports.length !== expected.length
    || expected.some((file) => !proof.reports.some((report) => report.file === file
      && report.sha256 === hash(fs.readFileSync(path.join(reportRoot, file))))))
    throw new Error("TARGETED_COVERAGE_REPORT_MISMATCH");
  const stdout = fs.readFileSync(resolvePathWithinRoot(repositoryRoot, proof.execution.artifactPath + ".stdout",
    { label: "targeted execution output" }), "utf8");
  if (!stdout.includes("TARGETED_REPORTS_SHA256:" + hash(JSON.stringify(proof.reports))))
    throw new Error("TARGETED_COVERAGE_EXECUTION_REPORT_MISMATCH");
  return { status: "PASS", root: reportRoot };
}

export function targetedCoverageArguments(argv) {
  const argument = argv.find((arg) => arg.startsWith("--files="));
  return argument ? argument.slice("--files=".length).split(",").filter(Boolean) : null;
}

export function runCoverageEntryPoint({ argv, scope, repositoryRoot, runDefault, prepareBudget,
  pythonExecutable = resolvePythonExecutable({ root: repositoryRoot }), runTargeted = runTargetedRuntimeCoverage, log = console.log, reportError = console.error }) {
  const files = targetedCoverageArguments(argv);
  const fast = argv.includes("--fast");
  if (fast && (!files || scope !== "node")) {
    reportError("INVALID_TARGETED_COVERAGE_MODE");
    return 1;
  }
  if (!files) {
    prepareBudget({ root: repositoryRoot });
    return runDefault({ measure: argv.includes("--measure") || argv.includes("--informative") });
  }
  try {
    normalizeTargetFiles(files, scope);
    prepareBudget({ root: repositoryRoot });
    log(JSON.stringify(runTargeted({ repositoryRoot, scope, files, pythonExecutable, ...(fast ? { mode: "fast" } : {}) })));
    return 0;
  } catch (error) {
    reportError(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  && process.argv[2] === "--execute-targeted") {
  const options = JSON.parse(Buffer.from(process.argv[3], "base64url").toString("utf8"));
  const reports = executeTargeted(options);
  process.stdout.write("TARGETED_REPORTS_SHA256:" + hash(JSON.stringify(reports)) + "\n");
}
