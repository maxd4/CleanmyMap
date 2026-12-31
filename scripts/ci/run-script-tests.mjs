#!/usr/bin/env node

import fs, { readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { COVERAGE_ENFORCEMENT_POLICY } from "../checks/coverage-policy.mjs";
import { gitExecutable, trustedCommandEnvironment } from "./git-executable.mjs";
import { temporaryRepositoryEnvironment } from "./test-repository-environment.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);

export const SCRIPT_TEST_ROOTS = Object.freeze(["scripts", "apps/web/scripts"]);

export const EXCLUSIVE_SCRIPT_TEST_FILES = new Set([
  "scripts/checks/coverage-evidence.test.mjs",
  "scripts/checks/guard-artifacts.test.mjs",
  "scripts/ci/coverage-publication.test.mjs",
  "scripts/ci/pre-push-guard.test.mjs",
  "scripts/reports/generate-coverage-reference.test.mjs",
  "scripts/ci/run-validation-mode.test.mjs",
]);

const SCRIPT_TEST_EXTENSIONS = Object.freeze([".mjs", ".js", ".cjs", ".mts", ".ts", ".cts", ".tsx", ".json"]);

function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

export function discoverScriptTestFiles(root = REPO_ROOT) {
  const discovered = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "coverage") continue;
        walk(fullPath);
        continue;
      }
      if (/\.(?:test)\.(?:mjs|js)$/.test(entry.name)) {
        discovered.push(normalizePath(path.relative(root, fullPath)));
      }
    }
  }
  for (const relativeRoot of SCRIPT_TEST_ROOTS) {
    const absRoot = path.join(root, relativeRoot);
    walk(absRoot);
  }
  return discovered.sort((a, b) => a.localeCompare(b, "en"));
}

export function partitionScriptTestFiles(allFiles) {
  const parallelFiles = [];
  const exclusiveFiles = [];
  for (const file of allFiles) {
    if (EXCLUSIVE_SCRIPT_TEST_FILES.has(file)) {
      exclusiveFiles.push(file);
    } else {
      parallelFiles.push(file);
    }
  }
  return { parallelFiles, exclusiveFiles };
}

function resolveLocalImport(importer, specifier, root) {
  // ESM URL queries and fragments identify a module instance, not a file.
  if (specifier.startsWith(".")) specifier = specifier.split(/[?#]/, 1)[0];
  if (!specifier.startsWith(".")) {
    if (specifier.startsWith("@/")) {
      const aliasBase = path.resolve(root, "apps/web/src", specifier.slice(2));
      const candidates = [aliasBase, ...SCRIPT_TEST_EXTENSIONS.map((extension) => `${aliasBase}${extension}`), ...SCRIPT_TEST_EXTENSIONS.map((extension) => path.join(aliasBase, `index${extension}`))];
      const resolved = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (!resolved) throw new Error(`Cannot resolve Web path alias '${specifier}' from ${importer}.`);
      const relative = path.relative(root, resolved).replaceAll("\\", "/");
      if (relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) {
        throw new Error(`Web path alias escapes repository from ${importer}: ${specifier}.`);
      }
      return relative;
    }
    if (specifier.startsWith("node:") || (/^[A-Za-z0-9@][A-Za-z0-9@._/-]*$/.test(specifier) && !specifier.startsWith("@/") && !specifier.startsWith("~/"))) return null;
    throw new Error(`Unclassified import '${specifier}' in ${importer}.`);
  }
  const basePath = path.resolve(root, path.dirname(importer), specifier);
  const candidates = [basePath, ...SCRIPT_TEST_EXTENSIONS.map((extension) => `${basePath}${extension}`), ...SCRIPT_TEST_EXTENSIONS.map((extension) => path.join(basePath, `index${extension}`))];
  const resolved = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  if (!resolved) throw new Error(`Cannot resolve local import '${specifier}' from ${importer}.`);
  const relative = path.relative(root, resolved).replaceAll("\\", "/");
  if (relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) {
    throw new Error(`Local import escapes repository from ${importer}: ${specifier}.`);
  }
  return relative;
}

function staticLocalDependencies(file, root, { ignoreDynamic = false } = {}) {
  const ts = require("typescript");
  if (file.endsWith(".json")) return [];
  const sourceText = fs.readFileSync(path.join(root, ...file.split("/")), "utf8");
  const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  if (source.parseDiagnostics.length) throw new Error(`Cannot parse dependency source ${file}.`);
  const dependencies = new Set();
  const externalRequireAliases = new Set();
  const findExternalRequireAliases = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer)
      && ts.isPropertyAccessExpression(node.initializer.expression) && ts.isIdentifier(node.initializer.expression.expression)
      && node.initializer.expression.expression.text === "require" && node.initializer.expression.name.text === "resolve"
      && ts.isStringLiteral(node.initializer.arguments[0]) && !node.initializer.arguments[0].text.startsWith(".")) {
      externalRequireAliases.add(node.name.text);
    }
    ts.forEachChild(node, findExternalRequireAliases);
  };
  findExternalRequireAliases(source);
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const resolved = resolveLocalImport(file, node.moduleSpecifier.text, root);
      if (resolved) dependencies.add(resolved);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && ts.isStringLiteral(node.moduleReference.expression)) {
      const resolved = resolveLocalImport(file, node.moduleReference.expression.text, root);
      if (resolved) dependencies.add(resolved);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      const argument = node.arguments[0];
      if (ts.isIdentifier(node.expression) && argument && ts.isIdentifier(argument) && externalRequireAliases.has(argument.text)) return ts.forEachChild(node, visit);
      if (!argument || !ts.isStringLiteral(argument)) {
        if (ignoreDynamic) return ts.forEachChild(node, visit);
        throw new Error(`Dynamic import cannot be classified in ${file}.`);
      }
      const resolved = resolveLocalImport(file, argument.text, root);
      if (resolved) dependencies.add(resolved);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...dependencies];
}

// Used only to prioritize local diagnostics. The complete dependency graph
// remains authoritative for coverage evidence.
export function directScriptTestDependencies(file, root) {
  return staticLocalDependencies(file, root, { ignoreDynamic: true });
}

function staticResourceDependencies(file, root) {
  const ts = require("typescript");
  if (file.endsWith(".json")) return [];
  const sourceText = fs.readFileSync(path.join(root, ...file.split("/")), "utf8");
  const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (source.parseDiagnostics.length) throw new Error(`Cannot parse dependency source ${file}.`);
  const resources = new Set();
  const initializers = new Map();
  const collectInitializers = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) initializers.set(node.name.text, node.initializer);
    ts.forEachChild(node, collectInitializers);
  };
  collectInitializers(source);
  const resourceExtensions = /\.(?:md|mdx|json|ya?ml|toml|sql|csv|txt|svg|html?|ps1)$/i;
  const executableExtensions = /\.(?:[cm]?[jt]sx?|ps1)$/i;
  const addPath = (value, relativeToImporter, extensions = resourceExtensions) => {
    if (typeof value !== "string" || !extensions.test(value)) return;
    const candidates = value.startsWith(".")
      ? [path.resolve(root, path.dirname(file), value)]
      : [path.resolve(root, value), ...(relativeToImporter ? [path.resolve(root, path.dirname(file), value)] : [])];
    for (const candidate of candidates) {
      const relative = normalizePath(path.relative(root, candidate));
      if (relative !== ".." && !relative.startsWith("../") && !path.isAbsolute(relative)) resources.add(relative);
    }
  };
  const literalPathParts = (expression, seen = new Set()) => {
    if (!expression) return [];
    if (ts.isStringLiteralLike(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return [expression.text];
    if (ts.isIdentifier(expression) && initializers.has(expression.text) && !seen.has(expression.text)) {
      return literalPathParts(initializers.get(expression.text), new Set(seen).add(expression.text));
    }
    if (ts.isNewExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === "URL") {
      const first = expression.arguments?.[0];
      return first ? literalPathParts(first, seen) : [];
    }
    if (ts.isCallExpression(expression) && ts.isPropertyAccessExpression(expression.expression)
      && ts.isIdentifier(expression.expression.expression) && expression.expression.expression.text === "path"
      && ["join", "resolve"].includes(expression.expression.name.text)) {
      const parts = expression.arguments.flatMap((argument) => literalPathParts(argument, seen));
      return parts.length ? [path.join(...parts)] : [];
    }
    return [];
  };
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const calledName = ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.name)
        ? node.expression.name.text
        : ts.isIdentifier(node.expression) ? node.expression.text : null;
      if (["readFile", "readFileSync", "createReadStream"].includes(calledName)) {
        for (const value of literalPathParts(node.arguments[0])) addPath(value, true);
      }
      if (calledName === "readRepoFile") {
        const resource = node.arguments[0];
        if (resource && (ts.isStringLiteralLike(resource) || ts.isNoSubstitutionTemplateLiteral(resource))) addPath(resource.text, false);
      }
      if (["spawn", "spawnSync", "execFile", "execFileSync", "fork"].includes(calledName)) {
        const inspectCommandArgument = (argument) => {
          const visitArgument = (child) => {
            if (ts.isStringLiteralLike(child) || ts.isNoSubstitutionTemplateLiteral(child)) {
              const value = child.text.startsWith("--script=") ? child.text.slice("--script=".length) : child.text;
              if (executableExtensions.test(value)) addPath(value, false, executableExtensions);
            }
            ts.forEachChild(child, visitArgument);
          };
          visitArgument(argument);
        };
        for (const argument of node.arguments) inspectCommandArgument(argument);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...resources];
}

export function selectDevelopmentScriptTests({ allFiles, changedFiles, root = REPO_ROOT, includeIncomplete = false }) {
  const allChangedFiles = [...new Set(changedFiles.map(normalizePath))];
  const normalizedChangedFiles = allChangedFiles;
  if (!normalizedChangedFiles.length) {
    return {
      files: [...allFiles],
      reason: "no changed-file proof; full suite fallback",
    };
  }
  if (normalizedChangedFiles.some((file) => /(?:^|\/)(?:package(?:-lock)?|tsconfig(?:\.[^/]*)?)\.json$/i.test(file))) {
    return { files: [...allFiles], reason: "configuration change requires full suite" };
  }
  if (normalizedChangedFiles.some((file) => !/\.(?:[cm]?[jt]sx?)$/i.test(file) && !/\.(?:md|mdx|json|ya?ml|toml|sql|csv|txt|svg|html?|ps1)$/i.test(file))) {
    return { files: [...allFiles], reason: "non-source change requires full suite" };
  }
  try {
    const changed = new Set(normalizedChangedFiles);
    const dependencyCache = new Map();
    const affected = new Set();
    const incomplete = new Set();
    for (const changedFile of normalizedChangedFiles) {
      if (changedFile.startsWith("scripts/checks/fixtures/architecture-import-boundary/")) {
        const consumer = "scripts/checks/architecture-import-boundary.test.mjs";
        if (allFiles.includes(consumer)) affected.add(consumer);
      }
    }
    for (const testFile of allFiles) {
      try {
        const visited = new Set();
        const pending = [testFile];
        while (pending.length) {
          const file = pending.pop();
          if (visited.has(file)) continue;
          visited.add(file);
          if (changed.has(file)) {
            affected.add(testFile);
            break;
          }
          if (!/\.(?:[cm]?[jt]sx?)$/i.test(file)) continue;
          // Resource literals may describe files created by a test fixture.
          // Keep them as change candidates, but only traverse existing sources.
          if (!fs.existsSync(path.join(root, ...file.split("/")))) continue;
          if (!dependencyCache.has(file)) dependencyCache.set(file, [...staticLocalDependencies(file, root), ...staticResourceDependencies(file, root)]);
          pending.push(...dependencyCache.get(file));
        }
      } catch (error) {
        if (!includeIncomplete) throw error;
        incomplete.add(testFile);
      }
    }
    if (affected.size === 0) return { files: [...allFiles], reason: "no affected test proven; full suite fallback" };
    return { files: [...new Set([...affected, ...incomplete])].sort((a, b) => a.localeCompare(b, "en")),
      reason: "transitive imports and statically consumed resources" + (incomplete.size ? "; incomplete tests included conservatively" : "") };
  } catch (error) {
    return { files: [...allFiles], reason: `dependency graph incomplete; full suite fallback: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function changedFilesForCandidate(root, sourceEnvironment) {
  const baseSha = String(sourceEnvironment.CMM_NODE_TEST_BASE_SHA ?? "").trim();
  const candidateSha = String(sourceEnvironment.CMM_DYNAMIC_CANDIDATE_SHA ?? sourceEnvironment.CANDIDATE_SHA ?? sourceEnvironment.GITHUB_SHA ?? "").trim();
  if (!/^[0-9a-f]{40}$/i.test(baseSha) || !/^[0-9a-f]{40}$/i.test(candidateSha)) {
    throw new Error("Candidate base/candidate SHA is unavailable or invalid.");
  }
  const environment = { ...sourceEnvironment };
  delete environment.GIT_DIR;
  delete environment.GIT_WORK_TREE;
  delete environment.GIT_INDEX_FILE;
  const output = execFileSync(gitExecutable(), ["diff", "--name-only", "--diff-filter=ACDMRTUXB", `${baseSha}..${candidateSha}`, "--"], {
    cwd: sourceEnvironment.CMM_CANONICAL_REPO_ROOT || root,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: trustedCommandEnvironment(environment),
  });
  return output.split(/\r?\n/).map(normalizePath).filter(Boolean);
}

export function environmentForBatch(_family, source = process.env) {
  return temporaryRepositoryEnvironment(source);
}

function decodeXmlAttribute(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

export function parseJUnitTimingSummary(xml, root = REPO_ROOT) {
  const suites = new Map();
  let tests = 0;
  let failed = 0;
  let skipped = 0;
  const testcasePattern = /<testcase\b([^>]*?)\/>|<testcase\b([^>]*)>([\s\S]*?)<\/testcase>/g;
  for (const match of String(xml ?? "").matchAll(testcasePattern)) {
    const attributes = Object.fromEntries(
      [...(match[1] ?? match[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)]
        .map((attribute) => [attribute[1], decodeXmlAttribute(attribute[2])]),
    );
    const junitFile = attributes.file ?? "(unknown suite)";
    const suitePath = path.win32.isAbsolute(junitFile)
      ? path.win32.relative(root, junitFile).replaceAll("\\", "/")
      : path.isAbsolute(junitFile)
        ? path.relative(root, junitFile).split(path.sep).join("/")
        : junitFile.replaceAll("\\", "/");
    const testcaseBody = match[3] ?? "";
    const durationSeconds = Number.isFinite(Number(attributes.time)) ? Number(attributes.time) : 0;
    const isSkipped = /<skipped(?:\s|\/|>)/.test(testcaseBody);
    const isFailed = /<(?:failure|error)(?:\s|\/|>)/.test(testcaseBody);
    const suite = suites.get(suitePath) ?? { path: suitePath, tests: 0, failed: 0, skipped: 0, testCaseSeconds: 0 };
    suite.tests += 1;
    suite.failed += Number(isFailed);
    suite.skipped += Number(isSkipped);
    suite.testCaseSeconds += durationSeconds;
    suites.set(suitePath, suite);
    tests += 1;
    failed += Number(isFailed);
    skipped += Number(isSkipped);
  }
  return {
    tests,
    failed,
    skipped,
    suites: [...suites.values()].sort((left, right) =>
      right.testCaseSeconds - left.testCaseSeconds || left.path.localeCompare(right.path, "en")),
  };
}

function runNodeTestBatch(files, concurrency, family, { root, environment, log }) {
  if (files.length === 0) return { status: 0, wallSeconds: 0 };
  const args = [
    "--experimental-strip-types",
    "--test",
    `--test-concurrency=${concurrency}`,
    "--test-reporter=dot",
    "--test-reporter-destination=stdout",
    "--test-reporter=junit",
    "--test-reporter-destination=stderr",
    "--test-timeout=300000",
    ...files,
  ];
  const startedAt = performance.now();
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "inherit", "pipe"],
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env: environmentForBatch(family, environment),
  });
  if (result.error) {
    throw result.error;
  }
  const wallSeconds = (performance.now() - startedAt) / 1000;
  const timing = parseJUnitTimingSummary(result.stderr);
  log(
    `[test:scripts] batch=${family} files=${files.length} tests=${timing.tests} failed=${timing.failed} skipped=${timing.skipped} test_case_seconds=${timing.suites.reduce((total, suite) => total + suite.testCaseSeconds, 0).toFixed(3)} wall_seconds=${wallSeconds.toFixed(3)} status=${result.status === 0 ? "PASS" : "FAIL"}`,
  );
  if (timing.tests === 0) {
    log(`[test:scripts] suite_timing=UNAVAILABLE batch=${family}`);
  } else {
    for (const suite of timing.suites.slice(0, 5)) {
      log(
        `[test:scripts] slow_suite=${suite.path} test_case_seconds=${suite.testCaseSeconds.toFixed(3)} tests=${suite.tests} failed=${suite.failed} skipped=${suite.skipped}`,
      );
    }
  }
  return { status: result.status ?? 1, wallSeconds };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

export function runScriptTests({ root = REPO_ROOT, environment = process.env, log = console.log } = {}) {
  const startedAt = performance.now();
  const discoveryStartedAt = performance.now();
  const allFiles = discoverScriptTestFiles(root);
  const discoverySeconds = (performance.now() - discoveryStartedAt) / 1000;
  const selectionStartedAt = performance.now();
  const mode = String(environment.CMM_NODE_TEST_MODE ?? "FULL").toUpperCase();
  let selectedFiles = allFiles;
  if (mode === "DEVELOPMENT" && COVERAGE_ENFORCEMENT_POLICY.suspension.active) {
    try {
      const selected = selectDevelopmentScriptTests({
        allFiles,
        changedFiles: changedFilesForCandidate(root, environment),
        root,
      });
      selectedFiles = selected.files;
      log(`[test:scripts] development_selection=${selected.reason} selected=${selectedFiles.length}/${allFiles.length}`);
    } catch (error) {
      log(`[test:scripts] development_selection=full-suite fallback: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else if (mode !== "FULL" && mode !== "DEVELOPMENT") {
    log(`[test:scripts] unknown mode '${mode}'; full-suite fallback`);
  }
  const { parallelFiles, exclusiveFiles } = partitionScriptTestFiles(selectedFiles);
  const selectionSeconds = (performance.now() - selectionStartedAt) / 1000;
  log(`[test:scripts] discovery_seconds=${discoverySeconds.toFixed(3)} selection_seconds=${selectionSeconds.toFixed(3)}`);
  log(
    `[test:scripts] parallel=${parallelFiles.length} (concurrency=6) exclusive=${exclusiveFiles.length} (concurrency=1) total=${allFiles.length}`,
  );
  const parallel = runNodeTestBatch(parallelFiles, 6, "parallel", { root, environment, log });
  const exclusive = runNodeTestBatch(exclusiveFiles, 1, "exclusive", { root, environment, log });
  const totalWallSeconds = (performance.now() - startedAt) / 1000;
  log(`[test:scripts] runner_overhead_seconds=${Math.max(0, totalWallSeconds - parallel.wallSeconds - exclusive.wallSeconds).toFixed(3)}`);
  log(
    `[test:scripts] total_wall_seconds=${totalWallSeconds.toFixed(3)} child_processes=${Number(parallelFiles.length > 0) + Number(exclusiveFiles.length > 0)} status=${parallel.status !== 0 || exclusive.status !== 0 ? "FAIL" : "PASS"}`,
  );
  return parallel.status !== 0 ? parallel.status : exclusive.status;
}

if (isDirectExecution) process.exitCode = runScriptTests();
