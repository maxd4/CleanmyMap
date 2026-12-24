import { createHash } from "node:crypto";
import path from "node:path";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_SUSPENDED,
  COVERAGE_METRICS,
  COVERAGE_PER_FILE_TOLERANCE_PP,
  COVERAGE_RISK_FAMILIES,
  COVERAGE_UNCLASSIFIED_RISK_DOMAIN,
  NODE_PYTHON_RISK_FAMILIES,
  classifyCoverageFile,
  getApplicableCoverageMetrics,
  isInstrumentableCoveragePath,
} from "./coverage-policy.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import { PYTHON_AST_MINIMUM_VERSION, resolvePythonRuntime } from "../ci/python-executable.mjs";

const FULL_SHA_RE = /^[0-9a-f]{40}$/i;

export const DUPLICATION_IMPROVEMENT_TARGETS = Object.freeze({
  runtime: Object.freeze({ maxPercentage: 1.0, goal: "REDUCE_BELOW_1_PERCENT" }),
  tests: Object.freeze({ maxPercentage: 3.0, goal: "REDUCE_BELOW_3_PERCENT" }),
  "fixtures/data": Object.freeze({ maxNewClones: 0, goal: "ZERO_UNJUSTIFIED_REGRESSION" }),
});

function toPosix(filePath) {
  return String(filePath ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}

function thresholdReached(covered, total, threshold) {
  return covered * 100 >= threshold * total;
}

export function inferRuntimeScope(filePath) {
  const normalized = toPosix(filePath);
  if (normalized.startsWith("apps/web/src/")) return "web";
  if (normalized.startsWith("apps/mobile/")) return "mobile";
  if (normalized.startsWith("scripts/") || normalized.startsWith("apps/web/scripts/")) return "node";
  if (normalized.startsWith("maintenance/python/")) return "python";
  return null;
}

export function isInstrumentableRuntimeFile(filePath) {
  const scope = inferRuntimeScope(filePath);
  if (!scope) return false;
  try {
    return isInstrumentableCoveragePath(filePath, { scope });
  } catch {
    return false;
  }
}

const SELF_APPROVER_NAMES = new Set(["agent", "ai", "codex", "gemini", "chatgpt", "self", "auto", "bot"]);
const APPROVAL_REF_RE = /^(?:[0-9a-f]{40}|(?:PR|ISSUE|ADR|RFC|REV)-\d+|https?:\/\/\S+)$/i;
const PLACEHOLDER_APPROVAL_REF_RE = /\b(?:example\.(?:com|org|net)|localhost|127\.0\.0\.1|fake|dummy|placeholder)\b/i;

export function validateReceptionException(exception, { approvedRegistry = null } = {}) {
  if (!exception || typeof exception !== "object") {
    return { valid: false, error: "EXCEPTION_MUST_BE_OBJECT" };
  }
  const file = typeof exception.file === "string" ? toPosix(exception.file).trim() : "";
  const reason = typeof exception.reason === "string" ? exception.reason.trim() : "";
  const ownerApprovedBy = typeof exception.ownerApprovedBy === "string" ? exception.ownerApprovedBy.trim() : "";
  const approvalRef = typeof exception.approvalRef === "string" ? exception.approvalRef.trim() : "";
  if (!file) return { valid: false, error: "EXCEPTION_FILE_REQUIRED" };
  if (!reason) return { valid: false, error: "EXCEPTION_REASON_REQUIRED" };
  if (!ownerApprovedBy || SELF_APPROVER_NAMES.has(ownerApprovedBy.toLowerCase())) {
    return { valid: false, error: "EXCEPTION_OWNER_APPROVAL_REQUIRED" };
  }
  if (!approvalRef || !APPROVAL_REF_RE.test(approvalRef) || PLACEHOLDER_APPROVAL_REF_RE.test(approvalRef)) {
    return { valid: false, error: "EXCEPTION_APPROVAL_REF_INVALID" };
  }
  if (!Array.isArray(approvedRegistry)) {
    return { valid: false, error: "EXCEPTION_EXTERNAL_REGISTRY_REQUIRED" };
  }
  const matched = approvedRegistry.find((entry) => (
    toPosix(entry?.file ?? "") === file
    && String(entry?.ownerApprovedBy ?? "").trim() === ownerApprovedBy
    && String(entry?.approvalRef ?? "").trim() === approvalRef
  ));
  if (!matched) {
    return { valid: false, error: "EXCEPTION_NOT_IN_APPROVED_REGISTRY" };
  }
  if (exception.metric !== undefined && exception.metric !== null && !COVERAGE_METRICS.includes(exception.metric)) {
    return { valid: false, error: `EXCEPTION_INVALID_METRIC:${exception.metric}` };
  }
  const requestedMetric = exception.metric ?? null;
  const approvedMetric = matched.metric ?? null;
  if (approvedMetric !== null && requestedMetric !== approvedMetric) {
    return { valid: false, error: "EXCEPTION_METRIC_SCOPE_MISMATCH" };
  }
  return {
    valid: true,
    normalized: {
      file,
      metric: exception.metric ?? null,
      reason,
      ownerApprovedBy,
      approvalRef,
    },
  };
}

function evaluateMetricRecord(record, { allowZeroDenominator = false } = {}) {
  if (!record || typeof record !== "object") {
    return { valid: false, code: "MISSING_METRIC", reason: "Metric record is missing." };
  }
  const { covered, total } = record;
  if (!Number.isInteger(covered) || !Number.isInteger(total) || covered < 0 || total < 0 || covered > total) {
    return { valid: false, code: "INVALID_METRIC_NUMERATORS", reason: "covered and total must be non-negative integers with covered <= total." };
  }
  if (total === 0) {
    if (!allowZeroDenominator) {
      return { valid: false, code: "INVALID_ZERO_DENOMINATOR", reason: "0/0 metric denominator is not valid for this metric." };
    }
    return { valid: true, covered: 0, total: 0, pct: null };
  }
  return { valid: true, covered, total, pct: Number(((covered / total) * 100).toFixed(2)) };
}

function resolveMinimumThresholds(scope, domain) {
  if (scope === "mobile") {
    return COVERAGE_ENFORCEMENT_POLICY.scopes.mobile.minimum;
  }
  if (scope === "node" || scope === "python") {
    return NODE_PYTHON_RISK_FAMILIES[domain]?.minimum ?? NODE_PYTHON_RISK_FAMILIES["other-node-python"].minimum;
  }
  if (domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN) {
    return COVERAGE_RISK_FAMILIES["new-code-non-critical"].minimum;
  }
  return COVERAGE_RISK_FAMILIES[domain]?.minimum ?? COVERAGE_RISK_FAMILIES["new-code-non-critical"].minimum;
}

function changedFilesFromGit({ repositoryRoot = process.cwd(), baseRef, currentRef = "HEAD" } = {}) {
  if (!baseRef) throw new Error("baseRef is required to derive expected files from Git.");
  const diffOutput = execFileSync(
    gitExecutable(),
    ["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", baseRef, currentRef],
    { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  return [...new Set(diffOutput.split(/\r?\n/).map((line) => toPosix(line).trim()).filter(Boolean))];
}

export function getExpectedRuntimeFilesFromGit(options = {}) {
  return changedFilesFromGit(options)
    .filter((file) => isInstrumentableRuntimeFile(file))
    .sort((a, b) => a.localeCompare(b, "en"));
}

export function getExpectedTestFilesFromGit(options = {}) {
  return changedFilesFromGit(options)
    .filter((file) => /\.(?:test|spec)\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(file) || /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(file))
    .sort((a, b) => a.localeCompare(b, "en"));
}

const TEST_CALLEE_NAMES = new Set(["it", "test"]);
const SUITE_CALLEE_NAMES = new Set(["describe", "suite"]);

function getTestCallInfo(callee) {
  if (ts.isIdentifier(callee)) {
    if (TEST_CALLEE_NAMES.has(callee.text)) return { kind: "test", modifier: callee.text };
    if (SUITE_CALLEE_NAMES.has(callee.text)) return { kind: "suite", modifier: callee.text };
  }
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
    const root = callee.expression.text;
    const prop = callee.name.text;
    if (TEST_CALLEE_NAMES.has(root)) return { kind: "test", modifier: `${root}.${prop}` };
    if (SUITE_CALLEE_NAMES.has(root)) return { kind: "suite", modifier: `${root}.${prop}` };
  }
  return null;
}

function extractStringLiteral(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function extractPythonTestBodies(content, filePath = "test.py") {
  const pyScript = [
    "import ast, hashlib, json, sys",
    "src = sys.stdin.read()",
    "tree = ast.parse(src)",
    "out = []",
    "for node in ast.walk(tree):",
    "  if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith('test_'):",
    "    clone = ast.FunctionDef(name='__test__', args=node.args, body=node.body, decorator_list=node.decorator_list, returns=node.returns) if isinstance(node, ast.FunctionDef) else ast.AsyncFunctionDef(name='__test__', args=node.args, body=node.body, decorator_list=node.decorator_list, returns=node.returns)",
    "    ast.fix_missing_locations(clone)",
    "    body = ast.unparse(clone)",
    "    h = hashlib.sha256(body.encode('utf-8')).hexdigest()[:16]",
    "    out.append({'title': node.name, 'hash': h, 'body': body})",
    "print(json.dumps(out))",
  ].join("\n");
  try {
    const python = resolvePythonRuntime({ minimumVersion: PYTHON_AST_MINIMUM_VERSION });
    const stdout = execFileSync(python.executable, ["-c", pyScript], {
      input: String(content ?? ""),
      encoding: "utf8",
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    return JSON.parse(stdout);
  } catch (error) {
    throw new Error(`PYTHON_TEST_AST_ANALYSIS_FAILED (${filePath}): ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function extractNormalizedTestBodies(content, filePath = "test.ts") {
  if (filePath.endsWith(".py")) {
    return extractPythonTestBodies(content, filePath);
  }
  const ext = path.posix.extname(toPosix(filePath)).toLowerCase();
  const scriptKind = ext === ".tsx"
    ? ts.ScriptKind.TSX
    : ext === ".jsx"
      ? ts.ScriptKind.JSX
      : ext === ".js" || ext === ".mjs" || ext === ".cjs"
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, String(content ?? ""), ts.ScriptTarget.Latest, true, scriptKind);
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  const blocks = [];
  const describeStack = [];
  const importedOwners = new Map();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const importClause = statement.importClause;
    if (!importClause) continue;
    const specifier = statement.moduleSpecifier.text;
    const owner = specifier.startsWith(".")
      ? path.posix.normalize(path.posix.join(path.posix.dirname(toPosix(filePath)), specifier)).replace(/\.(?:[cm]?[jt]sx?)$/i, "")
      : specifier;
    if (importClause.name) importedOwners.set(importClause.name.text, owner);
    if (importClause.namedBindings && ts.isNamespaceImport(importClause.namedBindings)) {
      importedOwners.set(importClause.namedBindings.name.text, owner);
    } else if (importClause.namedBindings && ts.isNamedImports(importClause.namedBindings)) {
      for (const element of importClause.namedBindings.elements) importedOwners.set(element.name.text, owner);
    }
  }

  function getReferencedImportOwners(callbackNode) {
    const referenced = new Set();
    const collect = (node) => {
      if (ts.isIdentifier(node) && importedOwners.has(node.text)) referenced.add(node.text);
      ts.forEachChild(node, collect);
    };
    collect(callbackNode);
    return [...referenced].sort().map((localName) => [localName, importedOwners.get(localName)]);
  }

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const info = getTestCallInfo(node.expression);
      if (info?.kind === "suite") {
        const suiteTitle = extractStringLiteral(node.arguments[0]) ?? "<suite>";
        describeStack.push(suiteTitle);
        ts.forEachChild(node, visit);
        describeStack.pop();
        return;
      }
      if (info?.kind === "test" && node.arguments.length >= 2) {
        const title = extractStringLiteral(node.arguments[0]) ?? "<untitled>";
        const callbackNode = node.arguments.find((arg, idx) => (
          idx >= 1 && (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg))
        ));
        if (callbackNode) {
          const printed = printer.printNode(ts.EmitHint.Unspecified, callbackNode, sourceFile).trim();
          const normalizedPayload = JSON.stringify({
            callee: info.modifier,
            context: describeStack,
            importedOwners: getReferencedImportOwners(callbackNode),
            body: printed,
          });
          const hash = createHash("sha256").update(normalizedPayload).digest("hex").slice(0, 16);
          blocks.push({ title, hash, body: printed, context: [...describeStack] });
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return blocks;
}

function readGitFilesBatch(repositoryRoot, ref, filePaths, { requiredFiles = null } = {}) {
  const contents = new Map();
  if (!ref || filePaths.length === 0) return contents;
  const specs = filePaths.map((file) => `${ref}:${file}`).join("\n") + "\n";
  const raw = execFileSync(gitExecutable(), ["cat-file", "--batch"], {
    cwd: repositoryRoot,
    input: specs,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let offset = 0;
  for (const file of filePaths) {
    const newlineIdx = raw.indexOf(10, offset);
    if (newlineIdx === -1) break;
    const header = raw.subarray(offset, newlineIdx).toString("utf8").trim();
    offset = newlineIdx + 1;
    if (header.endsWith(" missing")) {
      if (requiredFiles?.has(file)) {
        throw new Error(`GIT_CANDIDATE_FILE_MISSING: ${ref}:${file}`);
      }
      continue;
    }
    const parts = header.split(" ");
    const size = Number.parseInt(parts[2], 10);
    if (!Number.isInteger(size) || size < 0) {
      throw new Error(`GIT_CAT_FILE_MALFORMED_HEADER: ${header}`);
    }
    const body = raw.subarray(offset, offset + size).toString("utf8");
    contents.set(file, body);
    offset += size + 1; // skip trailing LF
  }
  return contents;
}

function listRelevantHistoricalTestFiles(repositoryRoot, candidateRef, targetTestFiles) {
  if (!candidateRef || targetTestFiles.length === 0) return [];
  const targetSet = new Set(targetTestFiles);
  const targetDirs = new Set(targetTestFiles.map((f) => path.posix.dirname(f)));
  const targetPrefixes = new Set(targetTestFiles.map((f) => f.split("/").slice(0, 2).join("/")));
  const treeOutput = execFileSync(gitExecutable(), ["ls-tree", "-r", "--name-only", candidateRef], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return treeOutput
    .split(/\r?\n/)
    .map((line) => toPosix(line).trim())
    .filter((file) => (
      file
      && !targetSet.has(file)
      && (/\.(?:test|spec)\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(file)
        || /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(file))
      && (targetDirs.has(path.posix.dirname(file))
        || targetPrefixes.has(file.split("/").slice(0, 2).join("/")))
    ));
}

export function detectIdenticalNewTests({
  repositoryRoot = process.cwd(),
  candidateRef = "HEAD",
  baseRef = null,
  testFiles = [],
  historicalTestFiles = null,
  readFile = null,
  readBaseFile = null,
  includeHistorical = false,
} = {}) {
  const normalizedTargets = [...new Set((testFiles ?? []).map(toPosix).filter(Boolean))];
  if (normalizedTargets.length === 0) return [];

  const targetSet = new Set(normalizedTargets);
  const resolvedHistorical = Array.isArray(historicalTestFiles)
    ? [...new Set(historicalTestFiles.map(toPosix).filter((f) => f && !targetSet.has(f)))]
    : (readFile ? [] : listRelevantHistoricalTestFiles(repositoryRoot, candidateRef, normalizedTargets));

  const allCandidateFiles = [...normalizedTargets, ...resolvedHistorical];
  const candidateCache = readFile ? null : readGitFilesBatch(repositoryRoot, candidateRef, allCandidateFiles, { requiredFiles: targetSet });
  const baseCache = (!readBaseFile && baseRef) ? readGitFilesBatch(repositoryRoot, baseRef, allCandidateFiles) : null;

  const getCandidateContent = (filePath) => {
    if (readFile) {
      return readFile(filePath);
    }
    return candidateCache?.get(filePath) ?? null;
  };
  const getBaseContent = (filePath) => {
    if (!baseRef && !readBaseFile) return null;
    if (readBaseFile) {
      return readBaseFile(filePath);
    }
    return baseCache?.get(filePath) ?? null;
  };

  // Count hashes already present at baseRef to distinguish pre-existing duplicates from new duplicates
  const baseCountsByHash = new Map();
  const baseFileHashCounts = new Map();
  if (baseRef || readBaseFile) {
    for (const filePath of allCandidateFiles) {
      const baseContent = getBaseContent(filePath);
      if (!baseContent) continue;
      for (const block of extractNormalizedTestBodies(baseContent, filePath)) {
        baseCountsByHash.set(block.hash, (baseCountsByHash.get(block.hash) ?? 0) + 1);
        const key = `${filePath}\0${block.hash}`;
        baseFileHashCounts.set(key, (baseFileHashCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const seenByHash = new Map();
  for (const histPath of resolvedHistorical) {
    const content = getCandidateContent(histPath);
    if (!content) continue;
    for (const block of extractNormalizedTestBodies(content, histPath)) {
      if (!seenByHash.has(block.hash)) {
        seenByHash.set(block.hash, { file: histPath, title: block.title, historical: true });
      }
    }
  }

  const duplicates = [];
  const candidateCountsInTargets = new Map();
  for (const filePath of normalizedTargets) {
    const content = getCandidateContent(filePath);
    if (content === null || content === undefined) {
      throw new Error(`IDENTICAL_TESTS_TARGET_UNREADABLE: ${filePath}`);
    }
    for (const block of extractNormalizedTestBodies(content, filePath)) {
      const nextCount = (candidateCountsInTargets.get(`${filePath}\0${block.hash}`) ?? 0) + 1;
      candidateCountsInTargets.set(`${filePath}\0${block.hash}`, nextCount);
      const baseCountInSameFile = baseFileHashCounts.get(`${filePath}\0${block.hash}`) ?? 0;
      const wasPreExistingInFile = (baseRef || readBaseFile) && nextCount <= baseCountInSameFile && (baseCountsByHash.get(block.hash) ?? 0) >= 2;
      const existing = seenByHash.get(block.hash);
      if (existing && (!wasPreExistingInFile || includeHistorical)) {
        duplicates.push({
          hash: block.hash,
          fileA: existing.file,
          titleA: existing.title,
          fileB: filePath,
          titleB: block.title,
          ...(includeHistorical ? { qualification: { baselineStatus: baseRef || readBaseFile
            ? wasPreExistingInFile ? "HISTORICAL" : "NEW" : "UNKNOWN" },
            baselineStatus: baseRef || readBaseFile ? wasPreExistingInFile ? "HISTORICAL" : "NEW" : "UNKNOWN" } : {}),
        });
      } else if (!existing) {
        seenByHash.set(block.hash, { file: filePath, title: block.title, historical: false });
      }
    }
  }
  return duplicates;
}

export function evaluateIdenticalNewTests(options = {}) {
  try {
    const duplicates = detectIdenticalNewTests(options);
    return { status: "MEASURED", duplicates, error: null };
  } catch (error) {
    return {
      status: "NOT_MEASURED",
      duplicates: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function hasExecutionEvidence(record, { expectedCandidateSha = null, verifyArtifact = null } = {}) {
  if (!record || typeof record !== "object" || record.status !== "PASS" || record.exitCode !== 0) return false;
  if (!FULL_SHA_RE.test(String(expectedCandidateSha ?? "")) || !FULL_SHA_RE.test(String(record.proofSha ?? ""))
    || record.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) return false;
  if (typeof record.command !== "string" || !record.command.trim() || typeof record.artifactPath !== "string"
    || !record.artifactPath.trim() || !/^[0-9a-f]{64}$/i.test(String(record.artifactSha256 ?? ""))) return false;
  return typeof verifyArtifact === "function" && Boolean(verifyArtifact(record, expectedCandidateSha));
}

export function evaluateReception({
  candidateSha = null,
  expectedCandidateSha = null,
  baseRef = null,
  expectedFiles = null,
  files = [],
  scenarios = [],
  criticalScenariosPending = [],
  isCriticalFix = false,
  discriminatingProof = null,
  integrationProofs = [],
  exceptions = [],
  approvedRegistry = null,
  duplication = undefined,
  duplicationRequired = undefined,
  policyOverrides = null,
  verifyExecutionArtifact = null,
  verifyBehavioralScope = null,
  verifyIntegrationArtifact = null,
  verifyDiscriminatingArtifact = null,
  verifyPerimeter = null,
  verifyCoverageArtifact = null,
  verifyDuplicationArtifact = null,
  verifyOwnerApproval = null,
} = {}) {
  const perimeter = typeof verifyPerimeter === "function"
    ? verifyPerimeter({ baseRef, candidateSha, expectedCandidateSha }) : null;
  const validPerimeter = Boolean(perimeter?.verified === true
    && FULL_SHA_RE.test(String(baseRef ?? "")) && baseRef !== candidateSha
    && perimeter.baseSha === baseRef && perimeter.candidateSha === candidateSha
    && Array.isArray(perimeter.changedFiles) && perimeter.changedFiles.length > 0
    && Array.isArray(perimeter.expectedFiles));
  const attributedFiles = validPerimeter ? [...new Set(perimeter.expectedFiles.map(toPosix))] : [];
  const documentationOnly = validPerimeter && perimeter.changedFiles.every(
    (file) => /\.(?:md|mdx|rst)$/i.test(file) && !isInstrumentableRuntimeFile(file),
  );
  const perimeterFailures = [];
  if (!validPerimeter) perimeterFailures.push("ATTRIBUTED_PERIMETER_UNVERIFIED");
  if (validPerimeter && perimeter.changedFiles.some((file) =>
    /\.(?:[cm]?[jt]sx?|py|sql|ps1|sh)$/i.test(file)
    && !/(?:\.(?:test|spec)\.|(?:^|\/)test_|_test\.py$|\.d\.ts$)/i.test(file)
    && !attributedFiles.includes(toPosix(file)))) {
    perimeterFailures.push("RUNTIME_WITHOUT_VERIFIED_COVERAGE_SCOPE");
  }
  if (validPerimeter && !documentationOnly && attributedFiles.length === 0)
    perimeterFailures.push("NO_MEASURABLE_RUNTIME_PERIMETER");
  if (validPerimeter && Array.isArray(expectedFiles)
    && (expectedFiles.length !== attributedFiles.length || expectedFiles.some((f) => !attributedFiles.includes(toPosix(f)))))
    perimeterFailures.push("ATTRIBUTED_PERIMETER_MISMATCH");
  const staleProofs = [];
  if (!candidateSha || !FULL_SHA_RE.test(candidateSha) || !FULL_SHA_RE.test(String(expectedCandidateSha ?? ""))) {
    staleProofs.push({ code: "CANDIDATE_SHA_MISSING_OR_INVALID", candidateSha: candidateSha ?? null, expectedCandidateSha: expectedCandidateSha ?? null });
  } else if (expectedCandidateSha && FULL_SHA_RE.test(expectedCandidateSha) && candidateSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    staleProofs.push({ code: "CANDIDATE_SHA_MISMATCH", candidateSha, expectedCandidateSha });
  }

  const authorizedExceptions = [];
  const unauthorizedExceptions = [];
  for (const exception of exceptions ?? []) {
    const validation = typeof verifyOwnerApproval === "function" && verifyOwnerApproval(exception, candidateSha) === true
      ? validateReceptionException(exception, { approvedRegistry })
      : { valid: false, error: "EXCEPTION_OWNER_AUTHORIZATION_UNVERIFIED" };
    if (validation.valid) {
      authorizedExceptions.push(validation.normalized);
    } else {
      unauthorizedExceptions.push({ exception, error: validation.error });
    }
  }

  const fileMap = new Map();
  const fileResults = [];
  const filesUnderTarget = [];
  const missingMetrics = [];

  for (const entry of files ?? []) {
    const normalizedPath = toPosix(entry?.path);
    if (!normalizedPath) continue;
    if (fileMap.has(normalizedPath)) staleProofs.push({ code: "DUPLICATE_FILE_PROOF", file: normalizedPath });
    fileMap.set(normalizedPath, entry);

    if (entry.proofSha && expectedCandidateSha && entry.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
      staleProofs.push({ code: "FILE_PROOF_STALE", file: normalizedPath, proofSha: entry.proofSha, expectedCandidateSha });
    }
    if (entry.proofStatus === "STALE") {
      staleProofs.push({ code: "FILE_PROOF_MARKED_STALE", file: normalizedPath });
    }

    const scope = inferRuntimeScope(normalizedPath);
    if (!attributedFiles.includes(normalizedPath) || (entry.scope && entry.scope !== scope)) {
      staleProofs.push({ code: "FILE_SCOPE_OR_PERIMETER_MISMATCH", file: normalizedPath });
    }
    const verifiedCoverage = typeof verifyCoverageArtifact === "function"
      ? verifyCoverageArtifact(normalizedPath, scope, candidateSha) : null;
    if (!verifiedCoverage || entry.proofSha !== candidateSha || entry.proofStatus !== "MEASURED"
      || COVERAGE_METRICS.some((metric) => {
        const actual = entry.after?.[metric] ?? null;
        const trusted = verifiedCoverage?.metrics?.[metric] ?? null;
        return actual?.covered !== trusted?.covered || actual?.total !== trusted?.total;
      })) {
      staleProofs.push({ code: "COVERAGE_ARTIFACT_UNVERIFIED", file: normalizedPath });
    }
    if (!scope) continue;

    const classification = scope === "mobile"
      ? { scope: "mobile", domain: "mobile-global", normalizedPath }
      : classifyCoverageFile(normalizedPath, { scope });
    const minimum = resolveMinimumThresholds(scope, classification.domain);
    const applicableMetrics = getApplicableCoverageMetrics(scope);

    const metricsReport = {};
    const fileFailures = [];
    const fileTolerated = [];
    const fileExceptions = [];

    const linesTotal = entry.after?.lines?.total;
    const hasPositiveLines = Number.isInteger(linesTotal) && linesTotal > 0;

    for (const metric of COVERAGE_METRICS) {
      if (!applicableMetrics.includes(metric)) {
        metricsReport[metric] = {
          before: { status: "NOT_MEASURED", reason: scope === "python" ? "COBERTURA_METRIC_NOT_PUBLISHED" : "METRIC_NOT_APPLICABLE" },
          after: { status: "NOT_MEASURED", reason: scope === "python" ? "COBERTURA_METRIC_NOT_PUBLISHED" : "METRIC_NOT_APPLICABLE" },
          status: "NOT_APPLICABLE",
        };
        continue;
      }

      const allowZeroDenominator = (metric === "branches" || metric === "functions") && hasPositiveLines
        && verifiedCoverage?.notApplicableMetrics?.includes(metric) === true;
      const afterEval = evaluateMetricRecord(entry.after?.[metric], { allowZeroDenominator });
      const beforeEval = entry.before?.[metric] ? evaluateMetricRecord(entry.before[metric], { allowZeroDenominator }) : null;
      const nominalTarget = minimum[metric];
      const criticalDomain = ["security", "security-authz-integrity", "ci-migrations-publication"].includes(classification.domain);
      const acceptedFloor = criticalDomain ? nominalTarget : Math.max(0, nominalTarget - COVERAGE_PER_FILE_TOLERANCE_PP);

      if (!afterEval.valid) {
        missingMetrics.push({ file: normalizedPath, metric, code: afterEval.code, reason: afterEval.reason });
        fileFailures.push({ metric, code: afterEval.code });
        metricsReport[metric] = {
          before: beforeEval?.valid ? { covered: beforeEval.covered, total: beforeEval.total, pct: beforeEval.pct } : { status: "NOT_MEASURED" },
          after: { status: "NOT_MEASURED", reason: afterEval.reason },
          nominalTarget,
          acceptedFloor,
          status: "NOT_MEASURED",
        };
        continue;
      }

      if (afterEval.total === 0) {
        metricsReport[metric] = { after: { covered: 0, total: 0, pct: null }, status: "NOT_APPLICABLE", nominalTarget: minimum[metric] };
        continue;
      }
      const progressed = beforeEval?.valid ? afterEval.pct > beforeEval.pct : null;
      let metricStatus = "PASS";

      if (!thresholdReached(afterEval.covered, afterEval.total, acceptedFloor)) {
        const waivedBy = authorizedExceptions.find(
          (ex) => ex.file === normalizedPath && (ex.metric === null || ex.metric === metric),
        );
        if (waivedBy) {
          metricStatus = "AUTHORIZED_EXCEPTION";
          fileExceptions.push({ metric, ...waivedBy });
        } else {
          metricStatus = "UNDER_TARGET";
          const deficit = {
            file: normalizedPath,
            scope,
            domain: classification.domain,
            metric,
            covered: afterEval.covered,
            total: afterEval.total,
            pct: afterEval.pct,
            nominalTarget,
            acceptedFloor,
            progressed,
            code: "UNDER_TARGET",
          };
          filesUnderTarget.push(deficit);
          fileFailures.push(deficit);
        }
      } else if (!thresholdReached(afterEval.covered, afterEval.total, nominalTarget)) {
        metricStatus = "PASS_WITH_TOLERANCE";
        fileTolerated.push({ metric, pct: afterEval.pct, nominalTarget, acceptedFloor });
      }

      metricsReport[metric] = {
        before: beforeEval?.valid ? { covered: beforeEval.covered, total: beforeEval.total, pct: beforeEval.pct } : { status: "NOT_MEASURED" },
        after: { covered: afterEval.covered, total: afterEval.total, pct: afterEval.pct },
        nominalTarget,
        acceptedFloor,
        progressed,
        status: metricStatus,
      };
    }

    const fileStatus = fileFailures.length > 0
      ? "FAIL"
      : fileExceptions.length > 0
        ? "AUTHORIZED_EXCEPTION"
        : fileTolerated.length > 0
          ? "PASS_WITH_TOLERANCE"
          : "PASS";

    fileResults.push({
      path: normalizedPath,
      scope,
      domain: classification.domain,
      status: fileStatus,
      metrics: metricsReport,
      toleratedMetrics: fileTolerated,
      authorizedExceptions: fileExceptions,
      failures: fileFailures,
    });
  }

  const omittedFiles = [];
  if (validPerimeter) {
    const instrumentableExpected = [...new Set(attributedFiles.map((f) => toPosix(f)).filter((f) => isInstrumentableRuntimeFile(f)))]
      .sort((a, b) => a.localeCompare(b, "en"));
    for (const expectedFile of instrumentableExpected) {
      if (!fileMap.has(expectedFile)) {
        omittedFiles.push(expectedFile);
      }
    }
  }

  const unvalidatedCriticalScenarios = [...(criticalScenariosPending ?? [])];
  const hasRuntimeFiles = fileResults.length > 0 || omittedFiles.length > 0;
  const scenarioList = Array.isArray(scenarios) ? scenarios : [];
  const evidenceOpts = { expectedCandidateSha: expectedCandidateSha ?? candidateSha, verifyArtifact: verifyExecutionArtifact };
  const executedScenarios = scenarioList.filter((s) => hasExecutionEvidence(s, evidenceOpts));
  const nonExecutedScenarios = scenarioList.filter((s) => !hasExecutionEvidence(s, evidenceOpts));
  if (hasRuntimeFiles && executedScenarios.length === 0) {
    unvalidatedCriticalScenarios.push("NO_BEHAVIORAL_SCENARIOS_EXECUTED");
  }
  for (const pendingScenario of nonExecutedScenarios) {
    const label = typeof pendingScenario === "string"
      ? pendingScenario
      : (pendingScenario?.id ?? pendingScenario?.name ?? "unknown");
    const status = typeof pendingScenario === "object" && pendingScenario?.status
      ? pendingScenario.status
      : "UNVERIFIED_EXECUTION_PROOF";
    unvalidatedCriticalScenarios.push(`SCENARIO_NOT_EXECUTED:${label}:${status}`);
  }
  const hasValidDiscriminatingProof = Boolean(
    discriminatingProof?.verified === true
    && hasExecutionEvidence(discriminatingProof, evidenceOpts)
    && typeof verifyDiscriminatingArtifact === "function"
    && verifyDiscriminatingArtifact(discriminatingProof, baseRef, candidateSha) === true,
  );
  const criticalByOwner = fileResults.some((file) =>
    ["security", "security-authz-integrity", "ci-migrations-publication", "api-persistence", "business-api-persistence"].includes(file.domain));
  for (const proof of Array.isArray(integrationProofs) ? integrationProofs : []) {
    if (!hasExecutionEvidence(proof, evidenceOpts) || typeof verifyIntegrationArtifact !== "function"
      || !verifyIntegrationArtifact(proof, expectedCandidateSha)) unvalidatedCriticalScenarios.push("INTEGRATION_PROOF_UNVERIFIED");
  }
  if (criticalByOwner && (!Array.isArray(integrationProofs) || integrationProofs.length === 0)) {
    unvalidatedCriticalScenarios.push("MISSING_REQUIRED_INTEGRATION_PROOF");
  }
  if ((isCriticalFix || criticalByOwner) && !hasValidDiscriminatingProof) {
    unvalidatedCriticalScenarios.push("MISSING_DISCRIMINATING_PROOF");
  }
  if (hasRuntimeFiles && (typeof verifyBehavioralScope !== "function" || !verifyBehavioralScope())) {
    unvalidatedCriticalScenarios.push("BEHAVIORAL_SCOPE_UNVERIFIED");
  }

  const effectiveDuplicationRequired = duplicationRequired !== undefined
    ? Boolean(duplicationRequired)
    : hasRuntimeFiles;

  const blockingReasons = [...perimeterFailures];
  if (hasRuntimeFiles && (typeof verifyDuplicationArtifact !== "function" || !verifyDuplicationArtifact(duplication, candidateSha))) {
    blockingReasons.push("DUPLICATION_ARTIFACT_UNVERIFIED");
  }
  if (staleProofs.length > 0) blockingReasons.push("STALE_PROOF");
  if (omittedFiles.length > 0) blockingReasons.push("OMITTED_FILES");
  if (filesUnderTarget.length > 0) blockingReasons.push("FILES_UNDER_TARGET");
  if (missingMetrics.length > 0) blockingReasons.push("MISSING_METRICS");
  if (unvalidatedCriticalScenarios.length > 0) blockingReasons.push("UNVALIDATED_CRITICAL_SCENARIOS");
  if (unauthorizedExceptions.length > 0) blockingReasons.push("UNAUTHORIZED_EXCEPTIONS");

  const duplicationFindings = [];
  const hasDuplicationPayload = duplication !== undefined && duplication !== null;
  if (policyOverrides && typeof policyOverrides === "object" && Object.keys(policyOverrides).length > 0) {
    blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
    duplicationFindings.push({ code: "MANIPULATED_METRICS_OR_POLICY", reason: "Artificial threshold, exclusion, or baseline overrides are forbidden." });
  }
  if (effectiveDuplicationRequired && !hasDuplicationPayload) {
    blockingReasons.push("DUPLICATION_NOT_MEASURED");
    duplicationFindings.push({ code: "DUPLICATION_NOT_MEASURED", reason: "Attested duplication report is required for reception." });
  } else if (hasDuplicationPayload) {
    if (typeof duplication !== "object" || Array.isArray(duplication) || Object.keys(duplication).length === 0) {
      blockingReasons.push("DUPLICATION_NOT_MEASURED");
      duplicationFindings.push({ code: "DUPLICATION_NOT_MEASURED", reason: "Duplication proof object is empty or malformed." });
    } else {
      if (!duplication.proofSha || !FULL_SHA_RE.test(duplication.proofSha)) {
        staleProofs.push({ code: "DUPLICATION_PROOF_MISSING_SHA", proofSha: duplication.proofSha ?? null, expectedCandidateSha });
        duplicationFindings.push({ code: "DUPLICATION_PROOF_MISSING_SHA" });
      } else if (expectedCandidateSha && duplication.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
        staleProofs.push({ code: "DUPLICATION_PROOF_STALE", proofSha: duplication.proofSha, expectedCandidateSha });
        duplicationFindings.push({ code: "DUPLICATION_PROOF_STALE" });
      }
      if (!["MEASURED", "REUSED_PROOF"].includes(duplication.proofStatus)) {
        if (duplication.proofStatus === "STALE") {
          staleProofs.push({ code: "DUPLICATION_PROOF_STALE", proofSha: duplication.proofSha ?? null, expectedCandidateSha });
          duplicationFindings.push({ code: "DUPLICATION_PROOF_STALE" });
        } else {
          blockingReasons.push("DUPLICATION_NOT_MEASURED");
          duplicationFindings.push({ code: "DUPLICATION_NOT_MEASURED", status: duplication.proofStatus ?? "MISSING" });
        }
      }
      for (const scopeMetrics of Object.values(duplication.scopes ?? {})) {
        if (!scopeMetrics || typeof scopeMetrics !== "object") continue;
        const { lines, tokens, duplicatedLines, duplicatedTokens, newClones } = scopeMetrics;
        if (
          (lines !== undefined && (!Number.isInteger(lines) || lines < 0))
          || (tokens !== undefined && (!Number.isInteger(tokens) || tokens < 0))
          || (duplicatedLines !== undefined && (!Number.isInteger(duplicatedLines) || duplicatedLines < 0 || (Number.isInteger(lines) && duplicatedLines > lines)))
          || (duplicatedTokens !== undefined && (!Number.isInteger(duplicatedTokens) || duplicatedTokens < 0 || (Number.isInteger(tokens) && duplicatedTokens > tokens)))
          || (newClones !== undefined && (!Number.isInteger(newClones) || newClones < 0))
        ) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
          duplicationFindings.push({ code: "MANIPULATED_DUPLICATION_METRICS" });
          break;
        }
      }
      if (duplication.newCloneFingerprints === undefined || duplication.newCloneFingerprints === null) {
        blockingReasons.push("DUPLICATION_NOT_MEASURED");
        duplicationFindings.push({ code: "MISSING_NEW_CLONE_FINGERPRINTS_COUNTER" });
      } else {
        const newCloneCount = Array.isArray(duplication.newCloneFingerprints)
          ? duplication.newCloneFingerprints.length
          : Number(duplication.newCloneFingerprints);
        if (!Number.isInteger(newCloneCount) || newCloneCount < 0) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
          duplicationFindings.push({ code: "INVALID_NEW_CLONE_COUNT" });
        } else if (newCloneCount > 0) {
          blockingReasons.push("NEW_CLONE_FINGERPRINTS");
          duplicationFindings.push({ code: "NEW_CLONE_FINGERPRINTS", count: newCloneCount });
        }
      }
      if (duplication.identicalNewTests === undefined || duplication.identicalNewTests === null) {
        blockingReasons.push("DUPLICATION_NOT_MEASURED");
        duplicationFindings.push({ code: "MISSING_IDENTICAL_TESTS_COUNTER" });
      } else {
        const identicalTestsCount = Array.isArray(duplication.identicalNewTests)
          ? duplication.identicalNewTests.length
          : Number(duplication.identicalNewTests);
        if (!Number.isInteger(identicalTestsCount) || identicalTestsCount < 0) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
        } else if (identicalTestsCount > 0) {
          blockingReasons.push("IDENTICAL_NEW_TESTS");
          duplicationFindings.push({ code: "IDENTICAL_NEW_TESTS", count: identicalTestsCount });
        }
      }
      if (duplication.unjustifiedModifiedFileClones === undefined || duplication.unjustifiedModifiedFileClones === null) {
        blockingReasons.push("DUPLICATION_NOT_MEASURED");
        duplicationFindings.push({ code: "MISSING_MODIFIED_FILE_CLONES_COUNTER" });
      } else {
        const modifiedDupCount = Array.isArray(duplication.unjustifiedModifiedFileClones)
          ? duplication.unjustifiedModifiedFileClones.length
          : Number(duplication.unjustifiedModifiedFileClones);
        if (!Number.isInteger(modifiedDupCount) || modifiedDupCount < 0) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
        } else if (modifiedDupCount > 0) {
          blockingReasons.push("UNJUSTIFIED_MODIFIED_FILE_DUPLICATION");
          duplicationFindings.push({ code: "UNJUSTIFIED_MODIFIED_FILE_DUPLICATION", count: modifiedDupCount });
        }
      }
    }
  }

  if (staleProofs.length > 0 && !blockingReasons.includes("STALE_PROOF")) {
    blockingReasons.push("STALE_PROOF");
  }

  const uniqueBlockingReasons = [...new Set(blockingReasons)];
  const isReceived = uniqueBlockingReasons.length === 0;

  return {
    verdict: isReceived ? "TERMINÉ" : "PARTIEL",
    receptionStatus: isReceived ? "RECEPTIONNE" : "PARTIEL",
    candidateSha: candidateSha ?? null,
    expectedCandidateSha: expectedCandidateSha ?? null,
    baseRef: baseRef ?? null,
    blockingReasons: uniqueBlockingReasons,
    files: fileResults,
    filesUnderTarget,
    omittedFiles,
    missingMetrics,
    staleProofs,
    unvalidatedCriticalScenarios,
    authorizedExceptions,
    unauthorizedExceptions,
    duplication: {
      status: !hasDuplicationPayload ? (effectiveDuplicationRequired ? "NOT_MEASURED" : "NOT_PROVIDED") : duplicationFindings.length > 0 ? "FAIL" : "PASS",
      findings: duplicationFindings,
      improvementTargets: DUPLICATION_IMPROVEMENT_TARGETS,
      historicalOutOfScopeIgnored: true,
    },
    scenariosExecuted: Array.isArray(scenarios) ? scenarios : [],
    discriminatingProof: discriminatingProof ?? null,
    integrationProofs: Array.isArray(integrationProofs) ? integrationProofs : [],
    publicationPolicy: {
      coverageEnforcementSuspended: COVERAGE_ENFORCEMENT_SUSPENDED,
      gitPublicationBlockedByCoverage: false,
      note: "Git publication (commit / npm run publish:main) remains unblocked by numeric coverage thresholds during COVERAGE_ENFORCEMENT_SUSPENDED=true; reception requires all targets and proofs.",
    },
  };
}
