#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { measureArtifactRunBytes, reserveArtifactFamily } from "../ci/candidate-lifecycle.mjs";
import { readFileNoFollowSync } from "../ci/safe-paths.mjs";
import {
  ALL_CI_E2E_PROJECTS,
  FULL_COMPATIBILITY_PROJECTS,
  matchCiProjectsForFile,
} from "../ci/e2e-project-catalog.mjs";

const ALL_PUBLIC_PROJECTS = new Set([...ALL_CI_E2E_PROJECTS, ...FULL_COMPATIBILITY_PROJECTS]);
const PUBLIC_EVIDENCE_ROOT = "artifacts/ci/public-evidence";
const PUBLIC_EVIDENCE_MAX_BYTES = 8 * 1024 ** 2;

export function publicEvidenceRunId(environment = process.env) {
  const runId = String(environment.GITHUB_RUN_ID ?? "local");
  if (!/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(runId)) throw new Error("PUBLIC_EVIDENCE_RUN_ID_INVALID");
  return runId;
}

export function writePublicE2EEvidence({ repositoryRoot = process.cwd(), runId = publicEvidenceRunId(), relativeFile, contents, maximumBytes = PUBLIC_EVIDENCE_MAX_BYTES }) {
  if (!/^(?:summary\.json|evidence\/[a-z0-9][a-z0-9._-]*\.json)$/i.test(relativeFile)) throw new Error("PUBLIC_EVIDENCE_PATH_INVALID");
  const outputRoot = join(PUBLIC_EVIDENCE_ROOT, runId);
  const outputPath = join(repositoryRoot, outputRoot, ...relativeFile.split("/"));
  const bytes = Buffer.byteLength(contents);
  if (bytes > maximumBytes) throw new Error(`PUBLIC_EVIDENCE_SIZE_LIMIT_EXCEEDED:${bytes}:${maximumBytes}`);
  // check() measures the whole run directory, so reserve its existing contents
  // plus this file. Same-run reservations serialize writers across processes.
  const runRoot = join(repositoryRoot, outputRoot);
  const existing = existsSync(runRoot) ? measureArtifactRunBytes(runRoot, { limitBytes: PUBLIC_EVIDENCE_MAX_BYTES }) : { bytes: 0, error: null, exceeded: false };
  if (existing.error || existing.exceeded) throw new Error(`PUBLIC_EVIDENCE_EXISTING_RUN_INVALID:${existing.error ?? existing.bytes}`);
  const runReservationBytes = existing.bytes + bytes + 4096;
  if (runReservationBytes > PUBLIC_EVIDENCE_MAX_BYTES) throw new Error(`PUBLIC_EVIDENCE_RUN_SIZE_LIMIT_EXCEEDED:${runReservationBytes}:${PUBLIC_EVIDENCE_MAX_BYTES}`);
  const reservation = reserveArtifactFamily({ repositoryRoot, family: "ci", type: "public-evidence", runId,
    outputPath: runRoot, maximumBytes: runReservationBytes });
  const temporary = `${outputPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(temporary, contents, { encoding: "utf8", flag: "wx" });
    renameSync(temporary, outputPath);
    reservation.check();
    return outputPath;
  } finally {
    rmSync(temporary, { force: true });
    reservation.release();
  }
}

function readCount(value) {
  if (value === undefined || value === "") return null;
  if (!/^\d+$/.test(String(value))) throw new Error("Public E2E metrics must be non-negative integers.");
  return Number(value);
}

export function buildSafeE2ESummary(env = process.env, timingSummary = null) {
  const projects = String(env.E2E_PLAYWRIGHT_PROJECTS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  const testFiles = String(env.E2E_PLAYWRIGHT_TEST_FILES ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (projects.some((project) => !ALL_PUBLIC_PROJECTS.has(project))) throw new Error("Public E2E selection contains an unsupported project.");
  if (testFiles.some((file) => !/^e2e\/[a-z0-9-]+\.(?:spec|test)\.ts$/i.test(file) || matchCiProjectsForFile(file).length === 0)) {
    throw new Error("Public E2E selection contains an unsupported test file.");
  }
  const declaredFileCount = readCount(env.E2E_PLAYWRIGHT_TEST_FILE_COUNT);
  if (declaredFileCount !== null && declaredFileCount !== testFiles.length) {
    throw new Error("Public E2E selection file count does not match its file list.");
  }
  const performance = Object.fromEntries([
    ["selectionDiscoveryMs", readCount(env.E2E_SELECTION_DISCOVERY_DURATION_MS)],
    ["runnerBootstrapMs", readCount(env.E2E_RUNNER_BOOTSTRAP_DURATION_MS)],
    ["playwrightProcessMs", readCount(env.E2E_PLAYWRIGHT_PROCESS_DURATION_MS)],
    ["executedScenarioCount", readCount(env.E2E_EXECUTED_SCENARIO_COUNT)],
    ["scenarioDurationTotalMs", readCount(env.E2E_SCENARIO_DURATION_TOTAL_MS)],
    ["supabaseStartMs", readCount(env.E2E_SUPABASE_START_DURATION_MS)],
    ["supabaseResetMs", readCount(env.E2E_SUPABASE_RESET_DURATION_MS)],
    ["browserInstallMs", readCount(env.E2E_BROWSER_INSTALL_DURATION_MS)],
    ["browserSystemDependenciesMs", readCount(env.E2E_BROWSER_SYSTEM_DEPENDENCIES_DURATION_MS)],
  ].filter(([, value]) => value !== null));

  return {
    schemaVersion: 1,
    kind: "cleanmymap-public-e2e-evidence",
    workflow: "e2e-supabase-ephemeral",
    outcome: env.E2E_OUTCOME ?? "unknown",
    ...(env.SPOGOMI_OUTCOME ? { spogomiOutcome: env.SPOGOMI_OUTCOME } : {}),
    ...(env.E2E_SELECTION_REASON ? { selectionReason: env.E2E_SELECTION_REASON } : {}),
    selection: {
      projects,
      testFiles,
      scope: projects.length === 0 ? "not-run" : testFiles.length > 0 ? "exact-files" : "project-campaign",
      ...(readCount(env.E2E_PLAYWRIGHT_SCENARIO_COUNT) !== null
        ? { scenarioFilterCount: readCount(env.E2E_PLAYWRIGHT_SCENARIO_COUNT) }
        : {}),
    },
    ...(timingSummary ? { timingSummary } : {}),
    ...(Object.keys(performance).length > 0 ? { performance } : {}),
    rawPlaywrightArtifactsPublished: false,
  };
}

export function readFailedCompactPlaywrightDiagnostic({ repositoryRoot = process.cwd(), env = process.env } = {}) {
  if (env.E2E_OUTCOME !== "failure") return null;
  const candidateSha = String(env.GITHUB_SHA ?? "");
  const runId = String(env.GITHUB_RUN_ID ?? "");
  const attempt = String(env.GITHUB_RUN_ATTEMPT ?? "1");
  if (!/^[a-f0-9]{40}$/i.test(candidateSha) || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(runId) || !/^\d{1,4}$/.test(attempt)) return null;

  const root = resolve(repositoryRoot);
  const diagnosticDirectory = resolve(root, "artifacts", "ci", "playwright-diagnostics", candidateSha);
  let realRoot;
  let realDirectory;
  try {
    realRoot = realpathSync(root);
    const directoryStat = lstatSync(diagnosticDirectory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) return null;
    realDirectory = realpathSync(diagnosticDirectory);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  if (!realDirectory.startsWith(`${realRoot}${sep}`)) return null;

  const expectedPrefix = `gh-${runId}-a${attempt}-`;
  const files = readdirSync(realDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith(expectedPrefix)
      && entry.name.endsWith(".json") && !entry.name.endsWith(".behavior.json")
      && entry.name.length > expectedPrefix.length + ".json".length);
  if (files.length !== 1) return null;
  const sourcePath = join(realDirectory, files[0].name);
  let contents;
  try { contents = readFileNoFollowSync(sourcePath, { maxBytes: 4096, label: "compact diagnostic" }).bytes.toString("utf8"); }
  catch { return null; }
  let diagnostic;
  try { diagnostic = JSON.parse(contents); } catch { return null; }
  if (diagnostic?.kind !== "playwright-compact-diagnostic" ||
      diagnostic.execution?.candidateSha !== candidateSha ||
      diagnostic.execution?.id !== files[0].name.slice(0, -5)) return null;
  return contents.endsWith("\n") ? contents : `${contents}\n`;
}

function main(args = process.argv.slice(2)) {
  const repositoryRoot = process.cwd();
  const runId = publicEvidenceRunId();
  const sqlEvidenceFlag = args.find((value) => value.startsWith("--sql-source="));
  if (sqlEvidenceFlag) {
    const sourcePath = resolve(sqlEvidenceFlag.slice("--sql-source=".length));
    const contents = readFileSync(sourcePath, "utf8");
    const destination = writePublicE2EEvidence({ repositoryRoot, runId, relativeFile: "evidence/supabase-sql.json", contents });
    console.log(`[public-e2e-artifact] staged ${destination}`);
    return;
  }
  if (args.length > 0) throw new Error("Usage: node scripts/checks/stage-public-e2e-artifact.mjs [--sql-source=<path>]");

  let timingSummary = null;
  const timingPath = resolve("artifacts/ci/e2e-timing-summary.json");
  if (existsSync(timingPath)) {
    try {
      const parsed = JSON.parse(readFileSync(timingPath, "utf8"));
      timingSummary = {
        count: parsed.count ?? 0,
        totalDurationMs: parsed.totalDurationMs ?? 0,
      };
    } catch {
      timingSummary = null;
    }
  }
  const safeSummary = buildSafeE2ESummary(process.env, timingSummary);
  const compactDiagnostic = readFailedCompactPlaywrightDiagnostic({ repositoryRoot, env: process.env });
  safeSummary.compactDiagnosticIncluded = Boolean(compactDiagnostic);
  const destination = writePublicE2EEvidence({ repositoryRoot, runId, relativeFile: "summary.json", contents: `${JSON.stringify(safeSummary, null, 2)}\n`, maximumBytes: 256 * 1024 });
  console.log(`[public-e2e-artifact] staged ${destination}`);
  if (compactDiagnostic) {
    const diagnosticDestination = writePublicE2EEvidence({ repositoryRoot, runId, relativeFile: "evidence/playwright-diagnostic.json", contents: compactDiagnostic, maximumBytes: 4096 });
    console.log(`[public-e2e-artifact] staged bounded redacted Playwright diagnostic ${diagnosticDestination}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
