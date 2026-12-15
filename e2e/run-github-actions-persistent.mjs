import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { readFileNoFollow } from "../scripts/ci/safe-paths.mjs";
import { assertE2eCampaignAllowed } from "../scripts/ci/e2e-campaign-policy.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALL_CI_E2E_PROJECTS,
  FULL_COMPATIBILITY_PROJECTS,
  matchCiProjectsForFile,
} from "../scripts/ci/e2e-project-catalog.mjs";

export const CLERK_DEV_BACKEND_ENV = "CMM_E2E_CLERK_DEV_BACKEND_TOKEN";
export const CLERK_DEV_PUBLISHABLE_ENV = "CMM_E2E_CLERK_DEV_PUBLISHABLE_KEY";
export const PERSISTENT_E2E_APP_ORIGIN = "http://localhost:3000";

export function createPersistentWebEnvironment(env = process.env) {
  return {
    ...env,
    NEXT_PUBLIC_APP_URL: PERSISTENT_E2E_APP_ORIGIN,
    PLAYWRIGHT_BASE_URL: PERSISTENT_E2E_APP_ORIGIN,
    DEV_HOST: "localhost",
    DEV_STRICT_PORT: "1",
  };
}

const root = process.cwd();
const supabaseDirectory = path.join(root, "apps", "web");
const webEnvFile = path.join(root, "apps", "web", ".env.local");

export function assertClerkDevelopmentSecrets(env = process.env) {
  const backendToken = env[CLERK_DEV_BACKEND_ENV]?.trim();
  const publishableKey = env[CLERK_DEV_PUBLISHABLE_ENV]?.trim();
  const missing = [
    !backendToken && CLERK_DEV_BACKEND_ENV,
    !publishableKey && CLERK_DEV_PUBLISHABLE_ENV,
  ].filter(Boolean);

  if (missing.length > 0) {
    throw new Error(
      `Missing required Clerk Development credentials: ${missing.join(", ")}.`,
    );
  }

  if (!backendToken.startsWith("sk_test_") || !publishableKey.startsWith("pk_test_")) {
    throw new Error("Only Clerk Development credentials are accepted by the persistent E2E lane.");
  }

  if (/\r|\n/.test(backendToken) || /\r|\n/.test(publishableKey)) {
    throw new Error("Clerk Development credentials must be single-line values.");
  }
}

function executable(name) {
  return process.platform === "win32" ? `${name}.cmd` : name;
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable(command), args, {
      cwd: options.cwd ?? root,
      env: options.env ?? process.env,
      stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
      shell: false,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    if (child.stdout) child.stdout.on("data", (chunk) => { stdout += chunk; });
    if (child.stderr) child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function parseJsonOutput(output) {
  const start = output.indexOf("{");
  if (start < 0) return null;
  try {
    return JSON.parse(output.slice(start));
  } catch {
    return null;
  }
}

function assertLocalSupabaseStatus(status) {
  if (!status?.API_URL || !status.ANON_KEY || !status.SERVICE_ROLE_KEY) {
    throw new Error("Ephemeral Supabase status is missing required local credentials.");
  }

  let hostname;
  try {
    hostname = new URL(status.API_URL).hostname;
  } catch {
    throw new Error("Ephemeral Supabase status returned an invalid API URL.");
  }

  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error("Refusing persistent E2E against a non-local Supabase URL.");
  }
}

async function readLocalSupabaseStatus() {
  const result = await runCommand(
    path.join(root, "node_modules", ".bin", "supabase"),
    ["status", "--workdir", supabaseDirectory, "--output", "json"],
    { cwd: root },
  );
  if (result.code !== 0) {
    throw new Error("Ephemeral Supabase status is unavailable on the CI runner.");
  }
  const status = parseJsonOutput(result.stdout);
  assertLocalSupabaseStatus(status);
  return status;
}

async function writeWebEnvironment() {
  await mkdir(path.dirname(webEnvFile), { recursive: true });
  const backendToken = process.env[CLERK_DEV_BACKEND_ENV].trim();
  const publishableKey = process.env[CLERK_DEV_PUBLISHABLE_ENV].trim();
  const content = [
    `NEXT_PUBLIC_APP_URL=${PERSISTENT_E2E_APP_ORIGIN}`,
    "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
    `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${publishableKey}`,
    `CLERK_SECRET_KEY=${backendToken}`,
    "CLERK_DOMAIN=",
    "CLERK_IS_SATELLITE=0",
    "CLERK_SATELLITE_AUTO_SYNC=1",
    "NEXT_PUBLIC_CLERK_PROXY_URL=",
    "CMM_DISABLE_DEV_AUTH_BYPASS=1",
  ].join("\n") + "\n";
  await writeFile(webEnvFile, content, { encoding: "utf8", flag: "wx" });
}

const ALLOWED_CI_PROJECTS = new Set([
  ...ALL_CI_E2E_PROJECTS,
  ...FULL_COMPATIBILITY_PROJECTS,
]);

export function resolvePersistentProjects(raw = process.env.PLAYWRIGHT_PROJECTS) {
  const requested = String(raw ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (requested.length === 0) return [...ALL_CI_E2E_PROJECTS];
  const invalid = requested.filter((name) => !ALLOWED_CI_PROJECTS.has(name));
  if (invalid.length > 0) {
    throw new Error(`Unsupported Playwright project(s): ${invalid.join(", ")}`);
  }
  return requested;
}

const PLAYWRIGHT_FILE_PATTERN = /^e2e\/[a-z0-9-]+\.(?:spec|test)\.ts$/i;

export function resolvePersistentTestFiles(raw = process.env.PLAYWRIGHT_TEST_FILES, projects = resolvePersistentProjects()) {
  const requested = String(raw ?? "")
    .split(",")
    .map((value) => value.trim().replaceAll("\\", "/"))
    .filter(Boolean);
  const unique = [...new Set(requested)].sort();
  if (unique.length !== requested.length) throw new Error("Duplicate Playwright test file selection is not allowed.");
  for (const file of unique) {
    if (!PLAYWRIGHT_FILE_PATTERN.test(file) || !matchCiProjectsForFile(file).some((project) => projects.includes(project))) {
      throw new Error(`Unsupported or unmapped Playwright test file selection: ${file}`);
    }
    if (!existsSync(path.resolve(root, file))) throw new Error(`Selected Playwright test file is missing: ${file}`);
  }
  return unique;
}

export function resolvePersistentGrep(raw = process.env.PLAYWRIGHT_GREP) {
  const grep = String(raw ?? "").trim();
  if (!grep) return "";
  if (grep.length > 4096 || /[\r\n\0]/.test(grep)) throw new Error("Playwright scenario selection is invalid.");
  try { new RegExp(grep); }
  catch { throw new Error("Playwright scenario selection is invalid."); }
  return grep;
}

export function buildPersistentPlaywrightArgs({ projects, testFiles = [], grep = "" }) {
  return [
    "test",
    ...testFiles,
    ...projects.map((project) => `--project=${project}`),
    ...(grep ? ["--grep", grep] : []),
  ];
}

async function writeGithubOutputs(values, env = process.env) {
  if (!env.GITHUB_OUTPUT) return;
  const lines = Object.entries(values)
    .filter(([, value]) => Number.isFinite(Number(value)) && !/[\r\n]/.test(String(value)))
    .map(([key, value]) => `${key}=${value}`);
  if (lines.length > 0) await appendFile(env.GITHUB_OUTPUT, `${lines.join("\n")}\n`, "utf8");
}

function resolveUnmappedE2eFiles(raw = process.env.UNMAPPED_E2E_FILES) {
  return String(raw ?? "")
    .split(",")
    .map((value) => value.trim().replaceAll("\\", "/"))
    .filter(Boolean);
}

export function collectExecutedSpecFilesFromReport(report) {
  const executed = new Set();
  function hasExecutedResult(spec) {
    if (!Array.isArray(spec?.tests)) return false;
    return spec.tests.some(
      (test) =>
        Array.isArray(test?.results) &&
        test.results.some(
          (result) =>
            result &&
            typeof result === "object" &&
            typeof result.status === "string" &&
            result.status !== "skipped",
        ),
    );
  }
  function walkSuite(suite) {
    if (!suite || typeof suite !== "object") return;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        if (
          typeof spec?.file === "string" &&
          spec.file.trim() &&
          hasExecutedResult(spec)
        ) {
          executed.add(spec.file.trim().replaceAll("\\", "/"));
        }
      }
    }
    if (Array.isArray(suite.suites)) {
      for (const child of suite.suites) walkSuite(child);
    }
  }
  if (Array.isArray(report?.suites)) {
    for (const suite of report.suites) walkSuite(suite);
  }
  return executed;
}

export async function assertUnmappedSpecsDiscovered(projects, env) {
  const unmapped = resolveUnmappedE2eFiles(env.UNMAPPED_E2E_FILES);
  if (unmapped.length === 0) return;

  const listResult = await runCommand(
    "npx",
    [
      "playwright",
      "test",
      "--list",
      ...projects.map((project) => `--project=${project}`),
    ],
    {
      cwd: root,
      env: { ...env, PLAYWRIGHT_SKIP_WEBSERVER: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (listResult.code !== 0) {
    throw new Error(
      `Failed to list Playwright tests for uncatalogued spec check: ${listResult.stderr || listResult.stdout}`,
    );
  }
  const normalizedOutput = listResult.stdout.replaceAll("\\", "/");
  const missing = unmapped.filter((filePath) => {
    const relativeToE2e = filePath.replace(/^e2e\//, "");
    return !normalizedOutput.includes(relativeToE2e);
  });
  if (missing.length > 0) {
    throw new Error(
      `Uncatalogued E2E file(s) not discovered by Playwright --list (${projects.join(", ")}): ${missing.join(", ")}. Register them in scripts/ci/e2e-project-catalog.mjs and playwright.config.ts.`,
    );
  }
}

export async function assertUnmappedSpecsExecutedInReport(
  unmappedFiles,
  resultsPath = path.join(root, "artifacts", "playwright", "results.json"),
) {
  const unmapped = resolveUnmappedE2eFiles(
    Array.isArray(unmappedFiles) ? unmappedFiles.join(",") : unmappedFiles,
  );
  if (unmapped.length === 0) return;
  const raw = await readFile(resultsPath, "utf8");
  const report = JSON.parse(raw);
  const executed = collectExecutedSpecFilesFromReport(report);
  const missing = unmapped.filter((filePath) => {
    const relativeToE2e = filePath.replace(/^e2e\//, "");
    return !executed.has(filePath) && !executed.has(relativeToE2e);
  });
  if (missing.length > 0) {
    throw new Error(
      `Uncatalogued E2E file(s) discovered via --list but not executed in Playwright results.json: ${missing.join(", ")}.`,
    );
  }
}

async function runPersistentE2E() {
  assertE2eCampaignAllowed();
  assertClerkDevelopmentSecrets();
  const projects = resolvePersistentProjects();
  const testFiles = resolvePersistentTestFiles(process.env.PLAYWRIGHT_TEST_FILES, projects);
  const grep = resolvePersistentGrep(process.env.PLAYWRIGHT_GREP);
  if (grep && testFiles.length === 0) throw new Error("Playwright scenario filtering requires an exact test file selection.");
  console.log(`PLAYWRIGHT_SELECTION_MODE=${testFiles.length > 0 ? "exact-files" : "project-campaign"}`);
  console.log(`PLAYWRIGHT_SELECTED_PROJECT_COUNT=${projects.length}`);
  console.log(`PLAYWRIGHT_SELECTED_SPEC_FILE_COUNT=${testFiles.length}`);
  console.log(`PLAYWRIGHT_SELECTED_SCENARIO_FILTER=${grep ? "catalogued" : "none"}`);
  const bootstrapStartedAt = performance.now();
  const discoveryStartedAt = performance.now();
  await assertUnmappedSpecsDiscovered(projects, process.env);
  const discoveryDurationMs = Math.round(performance.now() - discoveryStartedAt);
  console.log(`PLAYWRIGHT_SELECTION_DISCOVERY_DURATION_MS=${discoveryDurationMs}`);
  await writeWebEnvironment();
  try {
    const local = await readLocalSupabaseStatus();
    const env = {
      ...createPersistentWebEnvironment(process.env),
      NEXT_PUBLIC_SUPABASE_URL: local.API_URL,
      SUPABASE_URL: local.API_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: local.ANON_KEY,
      SUPABASE_ANON_KEY: local.ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY,
      CMM_SUPABASE_TEST_ENVIRONMENT: "ephemeral",
      CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION: "I_UNDERSTAND_EPHEMERAL_ONLY",
      CMM_DISABLE_DEV_AUTH_BYPASS: "1",
    };
    const bootstrapDurationMs = Math.round(performance.now() - bootstrapStartedAt);
    console.log(`E2E_RUNNER_BOOTSTRAP_DURATION_MS=${bootstrapDurationMs}`);
    const playwrightStartedAt = performance.now();
    const timingSummaryStartedAt = Date.now();
    const result = await runCommand(
      process.platform === "win32"
        ? path.join(root, "node_modules", ".bin", "playwright")
        : path.join(root, "node_modules", ".bin", "playwright"),
      buildPersistentPlaywrightArgs({ projects, testFiles, grep }),
      { cwd: root, env, stdio: "inherit" },
    );
    const playwrightDurationMs = Math.round(performance.now() - playwrightStartedAt);
    console.log(`PLAYWRIGHT_PROCESS_DURATION_MS=${playwrightDurationMs}`);
    await runCommand(
      "node",
      [
        "scripts/ci/ci-timing-report.mjs",
        "--playwright-json=artifacts/playwright/results.json",
        "--output=artifacts/ci/e2e-timing-summary.json",
        "--append-step-summary",
      ],
      { cwd: root, env, stdio: "inherit" },
    ).catch(() => undefined);
    let timingSummary = {};
    try {
      const timingSummaryPath = path.join(root, "artifacts", "ci", "e2e-timing-summary.json");
      const { stat: summaryStat, bytes } = await readFileNoFollow(timingSummaryPath, { maxBytes: 256 * 1024, label: "Playwright timing summary" });
      if (summaryStat.mtimeMs >= timingSummaryStartedAt) {
        timingSummary = JSON.parse(bytes.toString("utf8"));
      }
    } catch { /* The public evidence step records absent timing as unavailable. */ }
    await writeGithubOutputs({
      selection_discovery_duration_ms: discoveryDurationMs,
      runner_bootstrap_duration_ms: bootstrapDurationMs,
      playwright_process_duration_ms: playwrightDurationMs,
      selected_project_count: projects.length,
      selected_spec_file_count: testFiles.length,
      selected_scenario_count: Number(process.env.PLAYWRIGHT_SELECTED_SCENARIO_COUNT ?? 0),
      ...(Number.isInteger(timingSummary.attemptedCount) && timingSummary.attemptedCount >= 0
        ? { executed_scenario_count: timingSummary.attemptedCount } : {}),
      ...(timingSummary.measuredCount === timingSummary.attemptedCount
        && Number.isInteger(timingSummary.measuredCount) && timingSummary.measuredCount > 0
        && Number.isFinite(timingSummary.totalDurationMs) && timingSummary.totalDurationMs >= 0
        ? { scenario_duration_total_ms: timingSummary.totalDurationMs } : {}),
    });
    await assertUnmappedSpecsExecutedInReport(process.env.UNMAPPED_E2E_FILES);
    return result.code ?? 1;
  } finally {
    await rm(webEnvFile, { force: true });
  }
}

async function main() {
  try {
    if (process.argv.includes("require-clerk")) {
      assertClerkDevelopmentSecrets();
      process.stdout.write("Clerk Development credentials verified.\n");
    } else {
      process.exitCode = await runPersistentE2E();
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Persistent E2E lane failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
