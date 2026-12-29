#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

import semver from "semver";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { clearCaches } from "@typescript-eslint/typescript-estree";

import { gitExecutable } from "../ci/git-executable.mjs";
import { listFunctionMetadata } from "./complexity-policy.mjs";
import { normalizeQualityScope, qualityScopeRoots } from "./quality-scope.mjs";
import { isTypedWorkerMemoryFailure, typeSafetyBatchPolicy } from "./type-safety-batch-policy.mjs";
import { partitionTypeSafetySources } from "./type-safety-source-inventory.mjs";
import { createTypeSafetyReport } from "./type-safety-report.mjs";
import { findingStatus, functionForLine, suppressionFindings } from "./type-safety-suppressions.mjs";
import { documentedFireAndForget } from "./type-safety-diagnostics.mjs";
import { buildTypedFinding } from "./type-safety-findings.mjs";
import { WEB_INSTRUMENTATION_FILES } from "./quality-workspace-paths.mjs";

const require = createRequire(import.meta.url);
const TYPESCRIPT_ESLINT_PACKAGE = require("typescript-eslint/package.json");
const TYPESCRIPT_ESLINT_VERSION = TYPESCRIPT_ESLINT_PACKAGE.version;
const TYPESCRIPT_PEER_RANGE = TYPESCRIPT_ESLINT_PACKAGE.peerDependencies?.typescript ?? null;
const ESLINT_VERSION = ESLint.version;

export const SOURCE_ROOTS = Object.freeze(["apps/web/src", ...WEB_INSTRUMENTATION_FILES, "apps/mobile"]);

function typeSafetyRoots(scope) {
  return scope === "all" ? SOURCE_ROOTS : scope === "web"
    ? [...qualityScopeRoots(scope), ...WEB_INSTRUMENTATION_FILES] : qualityScopeRoots(scope);
}
const SOURCE_EXTENSIONS = /\.(?:ts|tsx|mts|cts)$/;
const EXCLUDED_PATH = /(?:^|\/)(?:node_modules|vendor|\.next|\.expo|coverage|dist|build|out|\.turbo)(?:\/|$)/;

const RULES = Object.freeze({
  "@typescript-eslint/no-floating-promises": Object.freeze({
    family: "ASYNC_SAFETY",
    severity: "warning",
    options: ["warn", { ignoreVoid: false, ignoreIIFE: true }],
    coverage: "typed parser; explicit void is reported unless it has a local fire-and-forget justification",
  }),
  "@typescript-eslint/no-misused-promises": Object.freeze({
    family: "ASYNC_SAFETY",
    severity: "warning",
    options: ["warn", {
      checksConditionals: true,
      checksSpreads: true,
      checksVoidReturn: { arguments: true, attributes: true, properties: true, returns: true, variables: true },
    }],
    coverage: "typed parser; callback, condition, spread and void-return positions",
  }),
  "@typescript-eslint/no-unsafe-assignment": Object.freeze({
    family: "TYPE_SAFETY",
    severity: "warning",
    options: "warn",
    coverage: "typed parser; any/unknown-derived assignment",
  }),
  "@typescript-eslint/no-unsafe-member-access": Object.freeze({
    family: "TYPE_SAFETY",
    severity: "warning",
    options: "warn",
    coverage: "typed parser; member access through any",
  }),
  "@typescript-eslint/no-unsafe-call": Object.freeze({
    family: "TYPE_SAFETY",
    severity: "warning",
    options: "warn",
    coverage: "typed parser; calls through any",
  }),
  "@typescript-eslint/no-unsafe-return": Object.freeze({
    family: "TYPE_SAFETY",
    severity: "warning",
    options: "warn",
    coverage: "typed parser; unsafe values crossing function returns",
  }),
  "@typescript-eslint/no-explicit-any": Object.freeze({
    family: "TYPE_SAFETY",
    severity: "warning",
    options: "warn",
    coverage: "mobile only; Web already emits this exact warning in apps/web/eslint.config.mjs",
  }),
});

const TYPED_RULE_IDS = Object.freeze(Object.keys(RULES).filter((ruleId) => ruleId !== "@typescript-eslint/no-explicit-any"));
const SUPPRESSION_RULES = new Set([...TYPED_RULE_IDS, "@typescript-eslint/no-explicit-any"]);

function normalizePath(value) {
  return String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}

function workspaceForPath(filePath) {
  const normalized = normalizePath(filePath);
  if (normalized.startsWith("apps/web/")) return "web";
  if (normalized.startsWith("apps/mobile/")) return "mobile";
  return "unknown";
}

export function isScannable(filePath) {
  const normalized = normalizePath(filePath);
  return SOURCE_EXTENSIONS.test(normalized) && !EXCLUDED_PATH.test(normalized);
}

function gitLines(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function sourceFileEntries(root, sourceRoots) {
  const tracked = gitLines(root, ["ls-files", "--", ...sourceRoots]);
  const untracked = gitLines(root, ["ls-files", "--others", "--exclude-standard", "--", ...sourceRoots]);
  const statuses = new Map();
  for (const line of gitLines(root, ["status", "--short", "--untracked-files=all", "--", ...sourceRoots])) {
    const file = normalizePath(line.slice(3).trim());
    if (file) statuses.set(file, line.slice(0, 2).trim() || "?");
  }
  const trackedSet = new Set(tracked.map(normalizePath));
  return [...new Set([...tracked, ...untracked].map(normalizePath))]
    .filter(isScannable)
    .map((file) => ({
      path: file,
      absolutePath: path.join(root, file),
      workspace: workspaceForPath(file),
      tracked: trackedSet.has(file),
      gitStatus: statuses.get(file) ?? "",
    }));
}

function readSourceText(file, root) {
  return typeof file.source === "string" ? file.source : fs.readFileSync(file.absolutePath ?? path.join(root, file.path), "utf8");
}

function resolveTypescriptVersion(workspaceRoot) {
  try {
    const packagePath = require.resolve("typescript/package.json", { paths: [workspaceRoot] });
    return { version: require(packagePath).version, packagePath };
  } catch (error) {
    return { version: null, packagePath: null, error: error.message };
  }
}

function projectDefinitions(root) {
  return [
    {
      workspace: "web",
      workspaceRoot: path.join(root, "apps/web"),
      tsconfigPath: path.join(root, "apps/web/tsconfig.json"),
      ruleIds: TYPED_RULE_IDS.filter((ruleId) => ruleId !== "@typescript-eslint/no-explicit-any"),
    },
    {
      workspace: "mobile",
      workspaceRoot: path.join(root, "apps/mobile"),
      tsconfigPath: path.join(root, "apps/mobile/tsconfig.json"),
      ruleIds: Object.keys(RULES),
    },
  ];
}

function ruleConfiguration(project) {
  return Object.fromEntries(project.ruleIds.map((ruleId) => [ruleId, RULES[ruleId].options]));
}

function compatibilityFor(project) {
  const typescript = resolveTypescriptVersion(project.workspaceRoot);
  const supported = Boolean(typescript.version && TYPESCRIPT_PEER_RANGE && semver.satisfies(typescript.version, TYPESCRIPT_PEER_RANGE, { includePrerelease: true }));
  return {
    workspace: project.workspace,
    tsconfig: normalizePath(path.relative(process.cwd(), project.tsconfigPath)),
    typescriptVersion: typescript.version,
    typescriptPackage: typescript.packagePath ? normalizePath(path.relative(process.cwd(), typescript.packagePath)) : null,
    typescriptEslintVersion: TYPESCRIPT_ESLINT_VERSION,
    peerRange: TYPESCRIPT_PEER_RANGE,
    supported,
    reason: supported ? "peer range compatible" : typescript.version ? `TypeScript ${typescript.version} hors de ${TYPESCRIPT_PEER_RANGE}` : typescript.error,
  };
}

const WEB_BATCH_SIZE = 256;

function instrumentParser(instrumentation) {
  if (!instrumentation) return tseslint.parser;
  return {
    ...tseslint.parser,
    parseForESLint(...args) {
      const started = performance.now();
      const parsed = tseslint.parser.parseForESLint(...args);
      const elapsed = performance.now() - started;
      const program = parsed.services?.program;
      if (program && !instrumentation.programs.has(program)) {
        instrumentation.programs.add(program);
        instrumentation.initializations += 1;
        instrumentation.firstParseMs += elapsed;
      }
      instrumentation.parseMs += elapsed;
      return parsed;
    },
  };
}

function createProjectEslint({ root, project, instrumentation, eslintFactory }) {
  return eslintFactory({
    cwd: project.eslintCwd ?? root,
    overrideConfigFile: true,
    overrideConfig: [
      ...(project.ignorePatterns?.length ? [{ ignores: project.ignorePatterns }] : []),
      {
        files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
        languageOptions: {
          parser: instrumentParser(instrumentation),
          parserOptions: { project: [project.tsconfigPath], tsconfigRootDir: project.workspaceRoot },
        },
        plugins: { "@typescript-eslint": tseslint.plugin },
        rules: ruleConfiguration(project),
      },
    ],
  });
}

async function lintProjectBatch({ root, project, workspaceFiles, instrumentation, clearOnExit = true, eslintFactory = (options) => new ESLint(options) }) {
  const findings = [];
  const diagnostics = [];
  const exceptions = [];
  const entry = {
    filesMeasured: 0, measuredFilePaths: [], filesFailed: 0, failedFilePaths: [],
    filesIgnored: 0, ignoredFilePaths: [], notMeasuredFileReasons: {},
  };
  const eslint = createProjectEslint({ root, project, instrumentation, eslintFactory });
  try {
    for (const file of workspaceFiles) {
      const source = readSourceText(file, root);
      const sourceFile = { ...file, source };
      const results = await eslint.lintText(source, { filePath: file.absolutePath ?? path.join(root, file.path) });
      const ignored = results.some((result) => result.ignored);
      const notAnalyzed = results.length === 0;
      const fatalMessages = results.flatMap((result) => result.messages ?? []).filter((message) => message.fatal);
      if (ignored || notAnalyzed) {
        const reason = ignored ? "ESLINT_IGNORED" : "ESLINT_NOT_ANALYZED";
        entry.filesIgnored += 1;
        entry.ignoredFilePaths.push(file.path);
        entry.notMeasuredFileReasons[file.path] = reason;
        diagnostics.push({ code: reason, file: file.path, line: null, column: null, message: `Le fichier ${file.path} n'a pas été analysé par ESLint.`, severity: "warning", provenance: "eslint" });
      } else if (fatalMessages.length > 0) {
        entry.filesFailed += 1;
        entry.failedFilePaths.push(file.path);
        entry.notMeasuredFileReasons[file.path] = "PARSER_FAILED";
        for (const message of fatalMessages) {
          diagnostics.push({ code: "PARSER_FAILED", file: file.path, line: message.line ?? null, column: message.column ?? null, message: message.message, severity: "error", provenance: "typescript-eslint-parser" });
        }
      } else {
        entry.filesMeasured += 1;
        entry.measuredFilePaths.push(file.path);
      }
      let functions = null;
      for (const result of results) {
        for (const message of result.messages ?? []) {
          if (!message.fatal && RULES[message.ruleId]) {
            functions ??= listFunctionMetadata(file.path, source);
            const finding = buildTypedFinding(file, message, functions, RULES, findingStatus, functionForLine);
            if (message.ruleId === "@typescript-eslint/no-floating-promises") {
              if (documentedFireAndForget(sourceFile, message)) {
                exceptions.push({ ...finding, category: "documented-fire-and-forget", message: `Exception documentée: ${message.message}`, documentedException: true });
                continue;
              }
            }
            findings.push(finding);
          }
        }
      }
    }
  } finally {
    // Release parser caches between projects and after workers; typed programs can span multiple GB.
    if (clearOnExit) clearCaches();
  }
  return { entry, findings, diagnostics, exceptions };
}

export function isolatedTypedBatches({ root, project, workspaceFiles, policy }) {
  const child = spawnSync(process.execPath, [...(policy.heapLimitMiB ? [`--max-old-space-size=${policy.heapLimitMiB}`] : []), fileURLToPath(import.meta.url), "--typed-lint-worker"], {
    input: JSON.stringify({ root, project, workspaceFiles, policy }),
    encoding: "utf8", maxBuffer: 128 * 1024 * 1024, windowsHide: true, timeout: 300_000,
  });
  if (child.error || child.status !== 0) {
    const error = new Error("Typed lint worker failed (" + (child.status ?? child.signal ?? "spawn") + "): " + (child.error?.message ?? child.stderr?.slice(-4000) ?? ""));
    error.memoryFailure = isTypedWorkerMemoryFailure(child);
    throw error;
  }
  return JSON.parse(child.stdout);
}

async function runTypedWorker({ root, project, workspaceFiles, policy }) {
  const instrumentation = { programs: new WeakSet(), initializations: 0, firstParseMs: 0, parseMs: 0 };
  const batches = [];
  let processed = 0;
  try {
    while (processed < workspaceFiles.length && batches.length < policy.batchesPerWorker) {
      const files = workspaceFiles.slice(processed, processed + policy.batchSize);
      const started = performance.now();
      const previous = { initializations: instrumentation.initializations, firstParseMs: instrumentation.firstParseMs, parseMs: instrumentation.parseMs };
      const result = await lintProjectBatch({ root, project, workspaceFiles: files, instrumentation, clearOnExit: false });
      processed += files.length;
      const rssBytes = process.memoryUsage().rss;
      const peakRssBytes = process.resourceUsage().maxRSS * 1024;
      batches.push({ result, metrics: { files: files.length, durationMs: Math.round(performance.now() - started),
        programInitializations: instrumentation.initializations - previous.initializations,
        firstParseMs: Math.round(instrumentation.firstParseMs - previous.firstParseMs),
        parseMs: Math.round(instrumentation.parseMs - previous.parseMs), rssBytes, peakRssBytes } });
      if (peakRssBytes >= policy.rssBudgetBytes) break;
    }
  } finally { clearCaches(); }
  return { processed, batches };
}

async function executeTypeSafetyBatch({ root, project, workspaceFiles, offset, batchSize, policy, isolate, eslintFactory,
  typedWorkerRunner, execution }) {
  if (isolate) {
    const workerPolicy = { ...policy, batchSize };
    const selected = workspaceFiles.slice(offset, offset + batchSize * policy.batchesPerWorker);
    let worker;
    try { worker = typedWorkerRunner({ root, project, workspaceFiles: selected, policy: workerPolicy }); }
    catch (error) {
      if (!error.memoryFailure || batchSize <= 1) throw error;
      return { retry: true, previousSize: batchSize, batchSize: Math.max(1, Math.floor(batchSize / 2)) };
    }
    if (!Number.isSafeInteger(worker.processed) || worker.processed < 1 || worker.processed > selected.length) throw new Error("Invalid typed worker progress");
    execution.workers.push({ workspace: project.workspace, pid: worker.pid, processed: worker.processed, batches: worker.batches.map((batch) => batch.metrics) });
    return { batches: worker.batches, nextOffset: offset + worker.processed };
  }
  const instrumentation = { programs: new WeakSet(), initializations: 0, firstParseMs: 0, parseMs: 0 };
  const started = performance.now();
  const result = await lintProjectBatch({ root, project, workspaceFiles: workspaceFiles.slice(offset, offset + batchSize), eslintFactory, instrumentation });
  execution.workers.push({ workspace: project.workspace, pid: process.pid, processed: batchSize, inProcess: true,
    batches: [{ files: batchSize, durationMs: Math.round(performance.now() - started), programInitializations: instrumentation.initializations,
      firstParseMs: Math.round(instrumentation.firstParseMs), parseMs: Math.round(instrumentation.parseMs),
      rssBytes: process.memoryUsage().rss, peakRssBytes: process.resourceUsage().maxRSS * 1024 }] });
  return { batches: [{ result }], nextOffset: offset + batchSize };
}

async function measureTypeSafetyProjects({ root, projects, activeScope, filesByWorkspace, missingFilesByWorkspace, policy,
  executionMode, eslintFactory, typedWorkerRunner }) {
  const coverage = [];
  const findings = [];
  const diagnostics = [];
  const exceptions = [];
  const execution = { mode: executionMode, policy, workers: [], retries: [] };
  for (const project of projects.filter((candidate) => activeScope === "all" || candidate.workspace === activeScope)) {
    const workspaceFiles = filesByWorkspace.get(project.workspace) ?? [];
    const missingFiles = missingFilesByWorkspace.get(project.workspace) ?? [];
    if (workspaceFiles.length === 0 && missingFiles.length === 0) continue;
    const compatibility = compatibilityFor(project);
    const entry = {
      ...compatibility,
      filesInScope: workspaceFiles.length + missingFiles.length,
      scopedFilePaths: [...workspaceFiles.map((file) => file.path), ...missingFiles].sort(),
      filesMeasured: 0,
      measuredFilePaths: [],
      filesFailed: 0,
      failedFilePaths: [],
      filesIgnored: missingFiles.length,
      ignoredFilePaths: [...missingFiles].sort(),
      notMeasuredFileReasons: Object.fromEntries(missingFiles.map((file) => [file, "WORKTREE_SOURCE_MISSING"])),
      effectiveCoverage: compatibility.supported ? "TYPED" : "UNSUPPORTED_CONFIGURATION",
    };
    coverage.push(entry);
    if (!compatibility.supported) {
      diagnostics.push({ code: "UNSUPPORTED_TYPESCRIPT_VERSION", file: compatibility.tsconfig, line: null, column: null,
        message: `${project.workspace}: TypeScript ${compatibility.typescriptVersion ?? "absent"} n'est pas compatible avec typescript-eslint ${TYPESCRIPT_ESLINT_VERSION} (${TYPESCRIPT_PEER_RANGE}).`,
        severity: "error", provenance: "package-peer-contract" });
      continue;
    }
    const isolate = !eslintFactory && (executionMode === "bounded" || project.workspace === "web");
    let batchSize = isolate ? policy.batchSize : workspaceFiles.length;
    for (let offset = 0; offset < workspaceFiles.length;) {
      const batch = await executeTypeSafetyBatch({ root, project, workspaceFiles, offset, batchSize, policy, isolate,
        eslintFactory, typedWorkerRunner, execution });
      if (batch.retry) {
        batchSize = batch.batchSize;
        execution.retries.push({ workspace: project.workspace, offset, previousSize: batch.previousSize, batchSize, reason: "WORKER_MEMORY_FAILURE" });
        continue;
      }
      for (const { result } of batch.batches) {
        for (const key of ["filesMeasured", "filesFailed", "filesIgnored"]) entry[key] += result.entry[key];
        for (const key of ["measuredFilePaths", "failedFilePaths", "ignoredFilePaths"]) entry[key].push(...result.entry[key]);
        Object.assign(entry.notMeasuredFileReasons, result.entry.notMeasuredFileReasons);
        findings.push(...result.findings);
        diagnostics.push(...result.diagnostics);
        exceptions.push(...result.exceptions);
      }
      offset = batch.nextOffset;
    }
  }
  return { coverage, findings, diagnostics, exceptions, execution };
}

export async function analyzeTypeSafetySources({
  root = process.cwd(), files, projects = projectDefinitions(root), eslintFactory, webBatchSize = WEB_BATCH_SIZE,
  scope = "all", executionMode = "bounded", availableBytes, typedWorkerRunner = isolatedTypedBatches,
} = {}) {
  if (!["bounded", "legacy"].includes(executionMode)) throw new RangeError("Unknown typed lint execution mode");
  const policy = typeSafetyBatchPolicy({ availableBytes, batchSize: webBatchSize, batchesPerWorker: executionMode === "legacy" ? 1 : 16 });
  if (executionMode === "legacy") {
    policy.batchSize = webBatchSize;
    policy.heapLimitMiB = null;
  }
  const activeScope = normalizeQualityScope(scope);
  const activeRoots = typeSafetyRoots(activeScope);
  const startedAt = performance.now();
  const { measuredFiles, missingFilesByWorkspace } = partitionTypeSafetySources(files ?? sourceFileEntries(root, activeRoots), root, activeScope);
  const findings = [];
  const diagnostics = [];
  const exceptions = [];
  const filesByWorkspace = new Map();
  for (const file of measuredFiles) {
    const values = filesByWorkspace.get(file.workspace) ?? [];
    values.push(file);
    filesByWorkspace.set(file.workspace, values);
    const suppressions = suppressionFindings({ ...file, source: readSourceText(file, root) }, {
      rules: RULES,
      suppressionRules: SUPPRESSION_RULES,
    });
    findings.push(...suppressions.findings);
    exceptions.push(...suppressions.exceptions);
  }

  const measured = await measureTypeSafetyProjects({ root, projects, activeScope, filesByWorkspace, missingFilesByWorkspace,
    policy, executionMode, eslintFactory, typedWorkerRunner });
  const { coverage } = measured;
  findings.push(...measured.findings);
  diagnostics.push(...measured.diagnostics);
  exceptions.push(...measured.exceptions);

  return createTypeSafetyReport({ activeScope, activeRoots, startedAt, rules: RULES,
    engine: { name: "typescript-eslint", version: TYPESCRIPT_ESLINT_VERSION, eslint: ESLINT_VERSION,
      node: process.version, typescriptPeerRange: TYPESCRIPT_PEER_RANGE },
    execution: measured.execution, measuredFiles, coverage, findings, exceptions, diagnostics });
}

export async function runTypeSafetyAudit({ root = process.cwd(), scope = "all" } = {}) {
  const activeScope = normalizeQualityScope(scope);
  const activeRoots = typeSafetyRoots(activeScope);
  return analyzeTypeSafetySources({ root, files: sourceFileEntries(root, activeRoots), scope: activeScope });
}

if (process.argv[2] === "--typed-lint-worker" && process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const result = await runTypedWorker(input);
  process.stdout.write(JSON.stringify({ ...result, pid: process.pid }));
} else if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const scope = process.argv.find((argument) => argument.startsWith("--scope="))?.slice("--scope=".length) ?? "all";
  const report = await runTypeSafetyAudit({ scope });
  console.log(`Type safety audit: ${report.summary.filesMeasured}/${report.summary.filesInScope} files typed, ${report.findings.length} findings, ${report.summary.elapsedMs} ms.`);
  if (report.status === "FAIL") process.exitCode = 1;
}
