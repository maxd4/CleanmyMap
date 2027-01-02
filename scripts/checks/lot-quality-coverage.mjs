import process from "node:process";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isInstrumentableCoveragePath } from "./coverage-policy.mjs";
import { escapeCoverageGlobPath } from "../ci/targeted-web-coverage-command.mjs";

const COVERAGE_TIMEOUT_MS = 600_000;
const COVERAGE_BATCH_SIZE = 4;

function runtimeEntries(files) {
  const entries = [];
  for (const file of files) {
    for (const scope of ["web", "mobile"]) {
      const prefix = `apps/${scope}/`;
      if (!file.startsWith(prefix)) continue;
      const relativePath = file.slice(prefix.length);
      if (/^vitest\.config\.(?:[cm]?ts|[cm]?js)$/i.test(path.posix.basename(relativePath))) continue;
      if (isInstrumentableCoveragePath(relativePath, { scope })) entries.push({ file, scope, relativePath });
    }
  }
  return entries;
}

function defaultVitestRunner({ args, cwd, timeout = COVERAGE_TIMEOUT_MS }) {
  return spawnSync(process.execPath, args, { cwd, encoding: "utf8", shell: false, windowsHide: true,
    timeout, maxBuffer: 8 * 1024 * 1024 });
}

function percent(metric) {
  if (!metric || !Number.isInteger(metric.covered) || !Number.isInteger(metric.total) || metric.total < 1
    || metric.covered < 0 || metric.covered > metric.total) return null;
  return { covered: metric.covered, total: metric.total, pct: metric.covered * 100 / metric.total };
}

function failedFinding(file, value, reason) {
  return { family: "coverage-floor-50", file, line: null, value, threshold: "lines/statements >= 50%",
    reason: `${reason}; ajouter ou corriger un test directement lié` };
}

function summaryEntry(summary, file) {
  const wanted = path.resolve(file);
  return Object.entries(summary ?? {}).find(([key]) => key !== "total" && path.resolve(key) === wanted)?.[1] ?? null;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function summarizeVitestFailures(report, root) {
  const failures = [];
  for (const suite of report?.testResults ?? []) {
    const failedTests = (suite.assertionResults ?? []).filter((test) => test.status === "failed");
    for (const test of failedTests) {
      const message = (test.failureMessages ?? []).join("\n");
      const line = message.match(/\.(?:[cm]?[jt]sx?):(\d+):\d+/)?.[1];
      const file = path.relative(root, suite.name).replaceAll("\\", "/");
      const summary = message.split(/\r?\n/, 1)[0]?.trim() || "assertion failed";
      failures.push(`${file}${line ? `:${line}` : ""} — ${test.fullName}: ${summary.slice(0, 180)}`);
    }
    if (failedTests.length === 0 && (suite.status === "failed" || suite.message)) {
      const file = path.relative(root, suite.name).replaceAll("\\", "/");
      const summary = String(suite.message ?? "suite failed").split(/\r?\n/, 1)[0]?.trim();
      failures.push(`${file} — ${summary.slice(0, 180)}`);
    }
  }
  const shown = failures.slice(0, 5);
  if (failures.length > shown.length) shown.push(`and ${failures.length - shown.length} more failure(s)`);
  return shown.join("; ");
}

function failedVitestDetail(result, report, root, timeout) {
  if (result?.error) {
    return String(result.error.message) + "; timeout=" + timeout + "ms; stdout="
      + Buffer.byteLength(result.stdout ?? "") + "B; stderr=" + Buffer.byteLength(result.stderr ?? "") + "B";
  }
  const testFailures = summarizeVitestFailures(report, root);
  if (testFailures) return testFailures;
  const output = [result?.stderr, result?.stdout].filter(Boolean).join("\n").trim();
  return output.slice(0, 400) || "Vitest failed without stdout or stderr";
}

function buildCommand({ root, scope, entries, reportsDirectory, reportFile, workspaceRoot }) {
  const runtimeFiles = entries.map((entry) => entry.relativePath);
  const args = [path.join(root, "node_modules", "vitest", "vitest.mjs")];
  if (scope === "mobile") args.push("--config", "vitest.config.ts", "--configLoader", "runner");
  args.push("related", ...runtimeFiles, "--run", "--passWithNoTests", "--maxWorkers=2",
    "--coverage", "--coverage.provider=v8", "--coverage.reporter=json-summary",
    `--coverage.reportsDirectory=${reportsDirectory}`, `--reporter=json`, `--outputFile=${reportFile}`);
  for (const entry of entries) args.push(`--coverage.include=${escapeCoverageGlobPath(entry.relativePath, workspaceRoot)}`);
  return args;
}

export function evaluateCoverageFloor({ root = process.cwd(), files = [], coverageSummary = {}, testsFound = true } = {}) {
  const entries = runtimeEntries(files);
  if (!entries.length) return { status: "NOT_APPLICABLE", findings: [], measuredFiles: [], entries: [], measurements: [] };
  if (!testsFound) {
    return { status: "NOT_MEASURED", findings: entries.map(({ file }) => failedFinding(file, "NOT_MEASURED", "aucun test Vitest directement lié n’a été découvert")), measuredFiles: [], entries, measurements: [] };
  }
  const findings = [];
  const measuredFiles = [];
  const measurements = [];
  for (const entry of entries) {
    const record = summaryEntry(coverageSummary, path.resolve(root, `apps/${entry.scope}`, entry.relativePath));
    if (!record) {
      findings.push(failedFinding(entry.file, "NOT_MEASURED", "V8 n’a pas émis de métrique pour le fichier"));
      continue;
    }
    measuredFiles.push(entry.file);
    measurements.push({ file: entry.file, metrics: Object.fromEntries(["statements", "branches", "functions", "lines"]
      .map((metricName) => [metricName, percent(record[metricName])])) });
    for (const metricName of ["lines", "statements"]) {
      const metric = percent(record[metricName]);
      if (!metric) {
        findings.push(failedFinding(entry.file, "NOT_MEASURED", `métrique ${metricName} absente ou sans dénominateur`));
      } else if (metric.covered * 2 < metric.total) {
        findings.push(failedFinding(entry.file, `${metric.pct.toFixed(2)}% ${metricName} (${metric.covered}/${metric.total})`, "couverture sous le plancher du lot"));
      }
    }
  }
  return { status: findings.length ? "FAIL" : "PASS", findings, measuredFiles, entries, measurements };
}

export async function runCoverageFloor({ root = process.cwd(), files = [], vitestRunner = defaultVitestRunner } = {}) {
  const entries = runtimeEntries(files).filter(({ file }) => fs.existsSync(path.resolve(root, file)));
  if (!entries.length) return evaluateCoverageFloor({ files });
  const findings = [];
  const measuredFiles = [];
  const measurements = [];
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-lot-coverage-"));
  try {
    for (const scope of ["web", "mobile"]) {
      const selected = entries.filter((entry) => entry.scope === scope);
      if (!selected.length) continue;
      const workspaceRoot = path.join(root, "apps", scope);
      for (let offset = 0; offset < selected.length; offset += COVERAGE_BATCH_SIZE) {
        const batch = selected.slice(offset, offset + COVERAGE_BATCH_SIZE);
        const batchDirectory = path.join(temporary, scope, `batch-${Math.floor(offset / COVERAGE_BATCH_SIZE) + 1}`);
        const reportsDirectory = path.join(batchDirectory, "coverage");
        const reportFile = path.join(batchDirectory, "vitest.json");
        fs.mkdirSync(reportsDirectory, { recursive: true });
        const args = buildCommand({ root, scope, entries: batch, workspaceRoot,
          reportsDirectory: path.relative(workspaceRoot, reportsDirectory).replaceAll("\\", "/"),
          reportFile: path.relative(workspaceRoot, reportFile).replaceAll("\\", "/") });
        const result = await vitestRunner({ args, cwd: workspaceRoot, scope, files: batch.map((entry) => entry.file),
          timeout: COVERAGE_TIMEOUT_MS });
        const report = readJson(reportFile);
        if (result?.error || (result?.status ?? 1) !== 0) {
          const detail = failedVitestDetail(result, report, root, COVERAGE_TIMEOUT_MS);
          const reason = "tests V8 échoués (" + detail + ")";
          findings.push(...batch.map(({ file }) => failedFinding(file, "NOT_MEASURED", reason)));
          continue;
        }
        if (!report || !Array.isArray(report.testResults) || report.testResults.length === 0) {
          findings.push(...batch.map(({ file }) => failedFinding(file, "NOT_MEASURED", "aucun test directement lié n’a été exécuté")));
          continue;
        }
        const evaluated = evaluateCoverageFloor({ root, files: batch.map((entry) => entry.file),
          coverageSummary: readJson(path.join(reportsDirectory, "coverage-summary.json")), testsFound: true });
        findings.push(...evaluated.findings);
        measuredFiles.push(...evaluated.measuredFiles);
        measurements.push(...evaluated.measurements);
      }
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  return { status: findings.length ? "FAIL" : "PASS", findings, measuredFiles, entries, measurements };
}
