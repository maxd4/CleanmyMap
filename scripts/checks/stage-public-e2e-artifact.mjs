#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALL_CI_E2E_PROJECTS,
  FULL_COMPATIBILITY_PROJECTS,
  matchCiProjectsForFile,
} from "../ci/e2e-project-catalog.mjs";

const ALL_PUBLIC_PROJECTS = new Set([...ALL_CI_E2E_PROJECTS, ...FULL_COMPATIBILITY_PROJECTS]);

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

function main() {
  const outputPath = resolve("artifacts/ci-public-evidence");
  rmSync(outputPath, { recursive: true, force: true });
  mkdirSync(dirname(outputPath), { recursive: true });
  mkdirSync(outputPath, { recursive: true });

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
  writeFileSync(resolve(outputPath, "summary.json"), `${JSON.stringify(safeSummary, null, 2)}\n`, "utf8");
  console.log(`[public-e2e-artifact] staged ${resolve(outputPath, "summary.json")}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
