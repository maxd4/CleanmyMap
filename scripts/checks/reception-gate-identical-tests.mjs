import { createHash } from "node:crypto";
import path from "node:path";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { gitExecutable } from "../ci/git-executable.mjs";
import { PYTHON_AST_MINIMUM_VERSION, resolvePythonRuntime } from "../ci/python-executable.mjs";
import { toPosix } from "./reception-gate-shared.mjs";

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
    "    clone_type = ast.FunctionDef if isinstance(node, ast.FunctionDef) else ast.AsyncFunctionDef",
    "    clone = clone_type(name='__test__', args=node.args, body=node.body, decorator_list=node.decorator_list, returns=node.returns)",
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

function getTestScriptKind(filePath) {
  const ext = path.posix.extname(toPosix(filePath)).toLowerCase();
  return ext === ".tsx"
    ? ts.ScriptKind.TSX
    : ext === ".jsx"
      ? ts.ScriptKind.JSX
      : ext === ".js" || ext === ".mjs" || ext === ".cjs"
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
}

function collectImportedOwners(sourceFile, filePath) {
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
    const bindings = importClause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) importedOwners.set(bindings.name.text, owner);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) importedOwners.set(element.name.text, owner);
    }
  }
  return importedOwners;
}

function getReferencedImportOwners(callbackNode, importedOwners) {
  const referenced = new Set();
  const collect = (node) => {
    if (ts.isIdentifier(node) && importedOwners.has(node.text)) referenced.add(node.text);
    ts.forEachChild(node, collect);
  };
  collect(callbackNode);
  return [...referenced].sort().map((localName) => [localName, importedOwners.get(localName)]);
}

function appendNormalizedTestBlock({ node, info, sourceFile, printer, describeStack, importedOwners, blocks }) {
  if (info?.kind !== "test" || node.arguments.length < 2) return false;
  const callbackNode = node.arguments.find((arg, idx) => (
    idx >= 1 && (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg))
  ));
  if (!callbackNode) return false;
  const title = extractStringLiteral(node.arguments[0]) ?? "<untitled>";
  const printed = printer.printNode(ts.EmitHint.Unspecified, callbackNode, sourceFile).trim();
  const normalizedPayload = JSON.stringify({
    callee: info.modifier,
    context: describeStack,
    importedOwners: getReferencedImportOwners(callbackNode, importedOwners),
    body: printed,
  });
  const hash = createHash("sha256").update(normalizedPayload).digest("hex").slice(0, 16);
  blocks.push({ title, hash, body: printed, context: [...describeStack] });
  return true;
}

export function extractNormalizedTestBodies(content, filePath = "test.ts") {
  if (filePath.endsWith(".py")) return extractPythonTestBodies(content, filePath);
  const sourceFile = ts.createSourceFile(filePath, String(content ?? ""), ts.ScriptTarget.Latest, true, getTestScriptKind(filePath));
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  const blocks = [];
  const describeStack = [];
  const importedOwners = collectImportedOwners(sourceFile, filePath);
  const visit = (node) => visitTestNode(node, {
    sourceFile, printer, describeStack, importedOwners, blocks, visit,
  });
  visit(sourceFile);
  return blocks;
}

function visitTestNode(node, context) {
  if (!ts.isCallExpression(node)) return ts.forEachChild(node, context.visit);
  const info = getTestCallInfo(node.expression);
  if (info?.kind === "suite") {
    context.describeStack.push(extractStringLiteral(node.arguments[0]) ?? "<suite>");
    ts.forEachChild(node, context.visit);
    context.describeStack.pop();
    return;
  }
  if (appendNormalizedTestBlock({ node, info, ...context })) return;
  ts.forEachChild(node, context.visit);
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

function buildTestContentReaders({ repositoryRoot, candidateRef, baseRef, targets, historical, readFile, readBaseFile, targetSet }) {
  const files = [...targets, ...historical];
  const candidateCache = readFile ? null : readGitFilesBatch(repositoryRoot, candidateRef, files, { requiredFiles: targetSet });
  const baseCache = !readBaseFile && baseRef ? readGitFilesBatch(repositoryRoot, baseRef, files) : null;
  return {
    files,
    candidate: (file) => readFile ? readFile(file) : candidateCache?.get(file) ?? null,
    base: (file) => !baseRef && !readBaseFile ? null : readBaseFile ? readBaseFile(file) : baseCache?.get(file) ?? null,
  };
}

function countBaseTestBodies(files, readBase, baseRef, readBaseFile) {
  const allCounts = new Map();
  const fileCounts = new Map();
  if (!baseRef && !readBaseFile) return { allCounts, fileCounts };
  for (const file of files) {
    const content = readBase(file);
    if (!content) continue;
    for (const block of extractNormalizedTestBodies(content, file)) {
      allCounts.set(block.hash, (allCounts.get(block.hash) ?? 0) + 1);
      const key = file + "\0" + block.hash;
      fileCounts.set(key, (fileCounts.get(key) ?? 0) + 1);
    }
  }
  return { allCounts, fileCounts };
}

function rememberHistoricalBodies(paths, readCandidate) {
  const seen = new Map();
  for (const file of paths) {
    const content = readCandidate(file);
    if (!content) continue;
    for (const block of extractNormalizedTestBodies(content, file)) {
      if (!seen.has(block.hash)) seen.set(block.hash, { file, title: block.title, historical: true });
    }
  }
  return seen;
}

function collectTargetDuplicates({ targets, readCandidate, seen, baseRef, readBaseFile, includeHistorical, baseCounts, baseFileCounts }) {
  const duplicates = [];
  const candidateCounts = new Map();
  for (const file of targets) {
    const content = readCandidate(file);
    if (content === null || content === undefined) throw new Error("IDENTICAL_TESTS_TARGET_UNREADABLE: " + file);
    collectFileTargetDuplicates({ file, content, candidateCounts, seen, duplicates, baseRef, readBaseFile, includeHistorical, baseCounts, baseFileCounts });
  }
  return duplicates;
}

function collectFileTargetDuplicates({ file, content, candidateCounts, seen, duplicates, baseRef, readBaseFile, includeHistorical, baseCounts, baseFileCounts }) {
  for (const block of extractNormalizedTestBodies(content, file)) {
    const key = `${file}\0${block.hash}`;
    const nextCount = (candidateCounts.get(key) ?? 0) + 1;
    candidateCounts.set(key, nextCount);
    const wasPreExisting = Boolean(baseRef || readBaseFile)
      && nextCount <= (baseFileCounts.get(key) ?? 0) && (baseCounts.get(block.hash) ?? 0) >= 2;
    const existing = seen.get(block.hash);
    const baselineStatus = !baseRef && !readBaseFile ? "UNKNOWN" : wasPreExisting ? "HISTORICAL" : "NEW";
    if (existing && (!wasPreExisting || includeHistorical)) {
      duplicates.push({
        hash: block.hash, fileA: existing.file, titleA: existing.title,
        fileB: file, titleB: block.title,
        ...(includeHistorical ? { qualification: { baselineStatus }, baselineStatus } : {}),
      });
    } else if (!existing) seen.set(block.hash, { file, title: block.title, historical: false });
  }
}

export function detectIdenticalNewTests({
  repositoryRoot = process.cwd(), candidateRef = "HEAD", baseRef = null,
  testFiles = [], historicalTestFiles = null, readFile = null, readBaseFile = null,
  includeHistorical = false,
} = {}) {
  const targets = [...new Set((testFiles ?? []).map(toPosix).filter(Boolean))];
  if (targets.length === 0) return [];
  const targetSet = new Set(targets);
  const historical = Array.isArray(historicalTestFiles)
    ? [...new Set(historicalTestFiles.map(toPosix).filter((file) => file && !targetSet.has(file)))]
    : readFile ? [] : listRelevantHistoricalTestFiles(repositoryRoot, candidateRef, targets);
  const readers = buildTestContentReaders({ repositoryRoot, candidateRef, baseRef, targets, historical, readFile, readBaseFile, targetSet });
  const baseCounts = countBaseTestBodies(readers.files, readers.base, baseRef, readBaseFile);
  const seen = rememberHistoricalBodies(historical, readers.candidate);
  return collectTargetDuplicates({ targets, readCandidate: readers.candidate, seen, baseRef, readBaseFile, includeHistorical, baseCounts: baseCounts.allCounts, baseFileCounts: baseCounts.fileCounts });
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
