import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  buildJscpdArguments,
  DUPLICATION_SCOPES,
  DUPLICATION_TOOL_VERSION,
} from "./duplication-policy.mjs";
import { classifyRepositoryFile } from "./quality-scope.mjs";

export const DUPLICATION_TRIAGE_CATEGORIES = Object.freeze([
  "ACTIONABLE_RUNTIME",
  "TEST_FIXTURE_LOW_VALUE",
  "DECLARATIVE_OR_SCHEMA",
  "SQL_OR_GENERATED",
  "HIGH_RISK_CONTRACT",
]);

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const jscpdRunnerPath = path.join(
  repositoryRoot,
  "node_modules",
  "jscpd",
  "run-jscpd.js",
);

function normalizedLocation(location) {
  const rawPath = [location?.name, location?.path, location?.file, location?.uri]
    .find((value) => typeof value === "string" && value.length > 0);
  const normalizedPath = String(rawPath ?? "")
    .replace(/^\\\\\?\\/, "")
    .replaceAll("\\", "/");
  const root = repositoryRoot.replaceAll("\\", "/").replace(/\/$/, "");
  const pathWithoutRoot = normalizedPath.toLowerCase().startsWith(`${root.toLowerCase()}/`)
    ? normalizedPath.slice(root.length + 1)
    : normalizedPath;
  const startLine = location?.start ?? location?.startLine ?? location?.startLoc?.line;
  const endLine = location?.end ?? location?.endLine ?? location?.endLoc?.line;
  if (!pathWithoutRoot || !Number.isInteger(startLine) || !Number.isInteger(endLine)) {
    throw new Error("jscpd clone is missing a source path or line range.");
  }
  return { path: pathWithoutRoot, startLine, endLine };
}

function isHighRiskPath(filePath) {
  const sensitiveSegments = new Set([
    "auth",
    "authentication",
    "authorization",
    "authz",
    "security",
    "supabase",
    "migration",
    "migrations",
  ]);
  const segments = filePath.toLowerCase().split("/");
  const fileName = path.posix.basename(filePath).toLowerCase();
  return segments.some((segment) => sensitiveSegments.has(segment))
    || /(?:^|[.-])(?:auth|authentication|authorization|authz|security)(?:[.-]|$)/
      .test(fileName);
}

function isTestPath(filePath) {
  const segments = filePath.toLowerCase().split("/");
  if (segments.some((segment) => [
    "__tests__",
    "tests",
    "test-support",
    "test-fixtures",
    "fixtures",
    "e2e",
  ].includes(segment))) return true;
  const fileName = path.posix.basename(filePath);
  const testSuffix = /\.(?:test|spec)\.[^/]+$/i.test(fileName);
  const pythonTestName = /^test_[^/]+\.py$/i.test(fileName)
    || /^[^/]+_test\.py$/i.test(fileName);
  return testSuffix || pythonTestName;
}

function hasDeclarativeFragment(fragment) {
  if (typeof fragment !== "string" || fragment.trim().length === 0) return false;
  const lines = fragment.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const declarativeLine = /^(?:export\s+)?(?:const|type|interface|enum)\b|\bz\.(?:object|array|enum|union|record|literal)\s*\(/;
  const executableLine = /\b(?:function|if|for|while|switch|try|throw|return|await|fetch)\b|=>|\.(?:readFile|writeFile|query|insert|update|delete)\s*\(/;
  return lines.some((line) => declarativeLine.test(line))
    && !lines.some((line) => executableLine.test(line));
}

function cloneSize(clone) {
  const first = normalizedLocation(clone?.firstFile);
  const second = normalizedLocation(clone?.secondFile);
  const lines = Number.isInteger(clone?.lines)
    ? clone.lines
    : Math.max(first.endLine - first.startLine + 1, second.endLine - second.startLine + 1);
  const tokens = Number.isInteger(clone?.tokens) ? clone.tokens : 0;
  return { first, second, lines, tokens };
}

export function classifyJscpdClone(clone) {
  const { first, second, lines, tokens } = cloneSize(clone);
  const paths = [first.path, second.path];
  if (paths.some(isHighRiskPath)) {
    return { category: "HIGH_RISK_CONTRACT", paths, first, second, lines, tokens };
  }
  if (paths.some((filePath) => filePath.endsWith(".sql"))
    || paths.some((filePath) => ["generated", "migration"].includes(
      classifyRepositoryFile(filePath).nature,
    ))) {
    return { category: "SQL_OR_GENERATED", paths, first, second, lines, tokens };
  }
  if (paths.some(isTestPath)
    || paths.some((filePath) => ["test", "test-support", "fixture"].includes(
      classifyRepositoryFile(filePath).nature,
    ))) {
    return { category: "TEST_FIXTURE_LOW_VALUE", paths, first, second, lines, tokens };
  }
  if (first.path === second.path) {
    return { category: "TEST_FIXTURE_LOW_VALUE", paths, first, second, lines, tokens };
  }
  if (paths.every((filePath) => ["static-data", "type-declaration", "configuration"].includes(
    classifyRepositoryFile(filePath).nature,
  )) || hasDeclarativeFragment(clone.fragment)) {
    return { category: "DECLARATIVE_OR_SCHEMA", paths, first, second, lines, tokens };
  }
  return { category: "ACTIONABLE_RUNTIME", paths, first, second, lines, tokens };
}

export function buildDuplicationTriageReport(report, { top = 10 } = {}) {
  if (!Array.isArray(report?.duplicates)) {
    throw new Error("jscpd report malformed: duplicates is required for triage.");
  }
  if (!Number.isInteger(top) || top < 0) {
    throw new Error("Duplication triage top must be a non-negative integer.");
  }
  const clones = report.duplicates.map(classifyJscpdClone);
  const counts = Object.fromEntries(
    DUPLICATION_TRIAGE_CATEGORIES.map((category) => [category, 0]),
  );
  for (const clone of clones) counts[clone.category] += 1;
  const actionableTop = clones
    .filter((clone) => clone.category === "ACTIONABLE_RUNTIME")
    .sort((left, right) => right.tokens - left.tokens
      || right.lines - left.lines
      || (left.paths[0] < right.paths[0] ? -1 : Number(left.paths[0] > right.paths[0]))
      || (left.paths[1] < right.paths[1] ? -1 : Number(left.paths[1] > right.paths[1]))
      || left.first.startLine - right.first.startLine
      || left.second.startLine - right.second.startLine)
    .slice(0, top);
  return { total: clones.length, counts, actionableTop };
}

export function formatDuplicationTriageReport(report) {
  const lines = [`DUPLICATION_TRIAGE_TOTAL: ${report.total}`];
  for (const category of DUPLICATION_TRIAGE_CATEGORIES) {
    lines.push(`${category}: ${report.counts[category]}`);
  }
  lines.push("ACTIONABLE_RUNTIME_TOP:");
  for (const [index, clone] of report.actionableTop.entries()) {
    lines.push(
      `${index + 1}. ${clone.tokens} tokens / ${clone.lines} lines: `
      + `${clone.first.path}:${clone.first.startLine}-${clone.first.endLine} <> `
      + `${clone.second.path}:${clone.second.startLine}-${clone.second.endLine}`,
    );
  }
  return lines.join("\n");
}

export function runDuplicationTriage({ scope = "runtime", top = 10 } = {}) {
  if (!Object.hasOwn(DUPLICATION_SCOPES, scope)) {
    throw new Error(`Unknown jscpd triage scope: ${scope}`);
  }
  if (!fs.existsSync(jscpdRunnerPath)) {
    throw new Error(`jscpd executable missing at ${jscpdRunnerPath}.`);
  }
  verifyJscpdVersion();
  const baselineName = scope === "fixtures/data"
    ? "duplication-data-baseline.json"
    : `duplication-${scope}-baseline.json`;
  const baselinePath = path.join(repositoryRoot, "scripts", "checks", baselineName);
  const outputDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-duplication-triage-"));
  try {
    const execution = spawnSync(process.execPath, [
      jscpdRunnerPath,
      ...buildJscpdArguments(scope, baselinePath, outputDirectory, "json"),
    ], { cwd: repositoryRoot, encoding: "utf8", windowsHide: true });
    const reportPath = path.join(outputDirectory, "jscpd-report.json");
    if (execution.error) throw execution.error;
    if (execution.status !== 0) {
      throw new Error(`jscpd triage failed (exit ${execution.status ?? "unknown"}).`);
    }
    const rawReport = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    return buildDuplicationTriageReport(rawReport, { top });
  } finally {
    fs.rmSync(outputDirectory, { recursive: true, force: true });
  }
}

function verifyJscpdVersion() {
  const output = execFileSync(process.execPath, [jscpdRunnerPath, "--version"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    windowsHide: true,
  });
  const match = String(output).match(/^\s*jscpd\s+(\d+\.\d+\.\d+)\s*$/m);
  if (!match || match[1] !== DUPLICATION_TOOL_VERSION) {
    throw new Error(
      `jscpd triage requires ${DUPLICATION_TOOL_VERSION}; received ${match?.[1] ?? "unknown"}.`,
    );
  }
}
