import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { reserveArtifactFamily } from "../ci/candidate-lifecycle.mjs";

import {
  PUBLIC_E2E_ARTIFACT_ROOT,
  validatePublicE2EArtifact,
} from "./check-public-e2e-artifact.mjs";
import { buildSafeE2ESummary, readFailedCompactPlaywrightDiagnostic, writePublicE2EEvidence } from "./stage-public-e2e-artifact.mjs";

const syntheticJwt = ["eyJ" + "a".repeat(11), "b".repeat(11), "c".repeat(11)].join(".");
const syntheticClerkKey = ["pk_test_", "a".repeat(24)].join("");

function staging(artifactRootPath = PUBLIC_E2E_ARTIFACT_ROOT) {
  const artifactRoot = resolve(artifactRootPath);
  const artifactRootExisted = existsSync(artifactRoot);
  mkdirSync(artifactRoot, { recursive: true });
  const root = mkdtempSync(join(artifactRoot, "test-"));
  mkdirSync(join(root, "evidence"), { recursive: true });
  return {
    root,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
      if (!artifactRootExisted) {
        try {
          rmdirSync(artifactRoot);
        } catch (error) {
          if (!new Set(["ENOTEMPTY", "EEXIST", "ENOENT"]).has(error?.code)) throw error;
        }
      }
    },
  };
}

function withStaging(callback, artifactRootPath = PUBLIC_E2E_ARTIFACT_ROOT) {
  const fixture = staging(artifactRootPath);
  try {
    return callback(fixture.root);
  } finally {
    fixture.cleanup();
  }
}

function withIsolatedArtifactRoot(callback) {
  const container = mkdtempSync(join(tmpdir(), "cleanmymap-public-e2e-root-"));
  const artifactRoot = join(container, "artifacts", "ci", "public-evidence");
  try {
    return callback(artifactRoot);
  } finally {
    rmSync(container, { recursive: true, force: true });
  }
}

test("staging CLI writes bounded evidence and rejects missing SQL sources", (t) => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-stage-cli-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("./stage-public-e2e-artifact.mjs", import.meta.url));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("E2E_") && !key.startsWith("SPOGOMI_")));
  env.GITHUB_RUN_ID = "fixture";
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: "utf8" });
  const summary = run();
  assert.equal(summary.status, 0, summary.stderr);
  const output = join(root, "artifacts", "ci", "public-evidence", "fixture");
  assert.equal(JSON.parse(readFileSync(join(output, "summary.json"), "utf8")).selection.scope, "not-run");
  const missing = run("--sql-source=missing.json");
  assert.notEqual(missing.status, 0);
  const source = join(root, "sql.json");
  writeFileSync(source, '{"passed":true}\n');
  const sql = run(`--sql-source=${source}`);
  assert.equal(sql.status, 0, sql.stderr);
  assert.equal(readFileSync(join(output, "evidence", "supabase-sql.json"), "utf8"), '{"passed":true}\n');
  assert.notEqual(run("--invalid").status, 0);
});

test("safe public summary records exact E2E selection and numeric measurements", () => {
  const summary = buildSafeE2ESummary({
    E2E_OUTCOME: "success",
    E2E_SELECTION_REASON: "targeted-diff",
    E2E_PLAYWRIGHT_PROJECTS: "local public",
    E2E_PLAYWRIGHT_TEST_FILES: "e2e/public-first-campaign.spec.ts",
    E2E_PLAYWRIGHT_TEST_FILE_COUNT: "1",
    E2E_PLAYWRIGHT_SCENARIO_COUNT: "5",
    E2E_SELECTION_DISCOVERY_DURATION_MS: "8",
    E2E_RUNNER_BOOTSTRAP_DURATION_MS: "1250",
    E2E_PLAYWRIGHT_PROCESS_DURATION_MS: "4500",
    E2E_EXECUTED_SCENARIO_COUNT: "5",
    E2E_SCENARIO_DURATION_TOTAL_MS: "3100",
    E2E_SUPABASE_START_DURATION_MS: "20000",
    E2E_SUPABASE_RESET_DURATION_MS: "35000",
    E2E_BROWSER_INSTALL_DURATION_MS: "45000",
    E2E_BROWSER_SYSTEM_DEPENDENCIES_DURATION_MS: "0",
  }, { count: 5, totalDurationMs: 3100 });

  assert.deepEqual(summary.selection, {
    projects: ["local public"],
    testFiles: ["e2e/public-first-campaign.spec.ts"],
    scope: "exact-files",
    scenarioFilterCount: 5,
  });
  assert.deepEqual(summary.performance, {
    selectionDiscoveryMs: 8,
    runnerBootstrapMs: 1250,
    playwrightProcessMs: 4500,
    executedScenarioCount: 5,
    scenarioDurationTotalMs: 3100,
    supabaseStartMs: 20000,
    supabaseResetMs: 35000,
    browserInstallMs: 45000,
    browserSystemDependenciesMs: 0,
  });
  assert.equal(summary.rawPlaywrightArtifactsPublished, false);
  withStaging((root) => {
    writeFileSync(join(root, "summary.json"), `${JSON.stringify(summary)}\n`);
    assert.deepEqual(validatePublicE2EArtifact(root), []);
  });
});

test("stages only the exact failed run's bounded compact diagnostic", () => {
  withIsolatedArtifactRoot((artifactRoot) => {
    const repositoryRoot = resolve(artifactRoot, "..", "..", "..");
    const candidateSha = "a".repeat(40);
    const executionId = "gh-42-a1-123e4567-e89b-12d3-a456-426614174000";
    const diagnostic = {
      kind: "playwright-compact-diagnostic",
      execution: { candidateSha, id: executionId },
      outcome: "failure",
      stats: { unexpected: 1 },
      failures: [],
    };
    const diagnosticDirectory = join(repositoryRoot, "artifacts", "ci", "playwright-diagnostics", candidateSha);
    mkdirSync(diagnosticDirectory, { recursive: true });
    const diagnosticFile = join(diagnosticDirectory, `${executionId}.json`);
    writeFileSync(diagnosticFile, JSON.stringify(diagnostic));
    writeFileSync(`${diagnosticFile}.behavior.json`, JSON.stringify({ kind: "playwright-behavioral-proof", execution: { id: executionId } }));
    const env = { E2E_OUTCOME: "failure", GITHUB_SHA: candidateSha, GITHUB_RUN_ID: "42", GITHUB_RUN_ATTEMPT: "1" };

    const compactContents = readFailedCompactPlaywrightDiagnostic({ repositoryRoot, env });
    assert.equal(compactContents, `${JSON.stringify(diagnostic)}\n`);
    rmSync(diagnosticFile);
    assert.equal(readFailedCompactPlaywrightDiagnostic({ repositoryRoot, env }), null, "a behavioral companion is not a compact diagnostic");
    writeFileSync(diagnosticFile, JSON.stringify(diagnostic));
    writeFileSync(join(diagnosticDirectory, `${executionId}-other.json`), JSON.stringify(diagnostic));
    assert.equal(readFailedCompactPlaywrightDiagnostic({ repositoryRoot, env }), null, "ambiguous compact diagnostics remain rejected");
    rmSync(join(diagnosticDirectory, `${executionId}-other.json`));
    writePublicE2EEvidence({ repositoryRoot, runId: "42", relativeFile: "evidence/playwright-diagnostic.json", contents: compactContents, maximumBytes: 4096 });
    assert.deepEqual(validatePublicE2EArtifact(join(repositoryRoot, PUBLIC_E2E_ARTIFACT_ROOT, "42"), { allowedRoot: join(repositoryRoot, PUBLIC_E2E_ARTIFACT_ROOT) }), []);
    assert.equal(readFailedCompactPlaywrightDiagnostic({ repositoryRoot, env: { ...env, E2E_OUTCOME: "success" } }), null);
    assert.equal(readFailedCompactPlaywrightDiagnostic({ repositoryRoot, env: { ...env, GITHUB_SHA: "b".repeat(40) } }), null);
  });
});

test("public evidence writes under a reserved run path and refuses a competing writer", () => {
  const container = mkdtempSync(join(tmpdir(), "cleanmymap-public-e2e-write-"));
  let reservation;
  try {
    const root = resolve(container);
    const outputRoot = join(root, "artifacts", "ci", "public-evidence", "run-42");
    // The writer's lifecycle reservation is exercised by reserving the same run first.
    reservation = reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "public-evidence", runId: "run-42", outputPath: outputRoot, maximumBytes: 16 * 1024 });
    assert.throws(() => writePublicE2EEvidence({ repositoryRoot: root, runId: "run-42", relativeFile: "summary.json", contents: "{}\n" }), /ARTIFACT_OUTPUT_ALREADY_RESERVED/);
    reservation.release();
    reservation = null;
    const summary = `${"s".repeat(5 * 1024)}\n`;
    const output = writePublicE2EEvidence({ repositoryRoot: root, runId: "run-42", relativeFile: "summary.json", contents: summary });
    assert.equal(output, join(outputRoot, "summary.json"));
    assert.equal(readFileSync(output, "utf8"), summary);
    const diagnosticContents = `${"d".repeat(5 * 1024)}\n`;
    const diagnostic = writePublicE2EEvidence({ repositoryRoot: root, runId: "run-42", relativeFile: "evidence/diagnostic.json", contents: diagnosticContents });
    assert.equal(readFileSync(diagnostic, "utf8"), diagnosticContents);
  } finally {
    reservation?.release();
    rmSync(container, { recursive: true, force: true });
  }
});

test("public summary rejects unsupported selection paths, projects, and false counts", () => {
  const base = {
    E2E_PLAYWRIGHT_PROJECTS: "local public",
    E2E_PLAYWRIGHT_TEST_FILES: "e2e/public-first-campaign.spec.ts",
    E2E_PLAYWRIGHT_TEST_FILE_COUNT: "1",
  };
  assert.throws(() => buildSafeE2ESummary({ ...base, E2E_PLAYWRIGHT_TEST_FILES: "../private.json" }), /unsupported test file/);
  assert.throws(() => buildSafeE2ESummary({ ...base, E2E_PLAYWRIGHT_PROJECTS: "untrusted project" }), /unsupported project/);
  assert.throws(() => buildSafeE2ESummary({ ...base, E2E_PLAYWRIGHT_TEST_FILE_COUNT: "2" }), /does not match/);
});

test("cleans an artifact parent created by the test without touching the checkout root", () => {
  withIsolatedArtifactRoot((artifactRoot) => {
    assert.equal(existsSync(artifactRoot), false);
    withStaging(() => {}, artifactRoot);
    assert.equal(existsSync(artifactRoot), false);
  });
});

test("preserves an artifact parent that existed before staging", () => {
  withIsolatedArtifactRoot((artifactRoot) => {
    mkdirSync(artifactRoot, { recursive: true });
    withStaging(() => {}, artifactRoot);
    assert.equal(existsSync(artifactRoot), true);
  });
});

test("preserves a foreign artifact when the parent cannot be removed", () => {
  withIsolatedArtifactRoot((artifactRoot) => {
    mkdirSync(artifactRoot, { recursive: true });
    const foreignArtifact = join(artifactRoot, "foreign-report.json");
    writeFileSync(foreignArtifact, '{"owner":"another-test"}\n');

    withStaging(() => {}, artifactRoot);

    assert.equal(existsSync(artifactRoot), true);
    assert.equal(existsSync(foreignArtifact), true);
    assert.equal(readFileSync(foreignArtifact, "utf8"), '{"owner":"another-test"}\n');
  });
});

test("accepts synthetic evidence JSON and an explicitly allowed screenshot", () => {
  withStaging((root) => {
    writeFileSync(join(root, "evidence", "summary.json"), '{"status":"passed"}\n');
    mkdirSync(join(root, "screenshots"));
    writeFileSync(join(root, "screenshots", "clean.png"), Buffer.from([137, 80, 78, 71]));

    assert.deepEqual(validatePublicE2EArtifact(root), []);
  });
});

test("rejects a traversal root outside the public evidence directory", () => {
  const outsideRoot = join(PUBLIC_E2E_ARTIFACT_ROOT, "..", "outside");
  assert.match(validatePublicE2EArtifact(outsideRoot)[0], /outside/);
});

test("rejects a file symlink inside public evidence", () => {
  withStaging((root) => {
    const externalRoot = mkdtempSync(join(tmpdir(), "cleanmymap-public-e2e-external-"));
    const externalFile = join(externalRoot, "summary.json");
    const linkedFile = join(root, "evidence", "linked.json");
    writeFileSync(externalFile, '{"status":"passed"}\n');
    symlinkSync(externalFile, linkedFile, "file");

    try {
      assert.match(validatePublicE2EArtifact(root).join("\n"), /symbolic links are forbidden/);
    } finally {
      rmSync(externalRoot, { recursive: true, force: true });
    }
  });
});

test("rejects a staging directory reached through a parent symlink", () => {
  const artifactRoot = resolve(PUBLIC_E2E_ARTIFACT_ROOT);
  const artifactRootExisted = existsSync(artifactRoot);
  const externalRoot = mkdtempSync(join(tmpdir(), "cleanmymap-public-e2e-parent-"));
  const linkName = `parent-link-${randomUUID()}`;
  const linkedParent = join(artifactRoot, linkName);
  const linkedStaging = join(linkedParent, "staging");

  mkdirSync(artifactRoot, { recursive: true });
  mkdirSync(join(externalRoot, "staging"), { recursive: true });
  symlinkSync(externalRoot, linkedParent, "junction");

  let failure;
  try {
    assert.match(validatePublicE2EArtifact(linkedStaging).join("\n"), /symbolic link|resolves outside/);
  } catch (error) { failure = { error }; }
  try {
    rmSync(linkedParent, { recursive: true, force: true });
    rmSync(externalRoot, { recursive: true, force: true });
    if (!artifactRootExisted) {
      try {
        rmdirSync(artifactRoot);
      } catch (error) {
        if (!new Set(["ENOTEMPTY", "EEXIST", "ENOENT"]).has(error?.code)) throw error;
      }
    }
  } catch (error) {
    if (failure) throw new AggregateError([failure.error, error], "Artifact validation and cleanup failed");
    throw error;
  }
  if (failure) throw failure.error;
});

for (const [name, relativePath, content] of [
  ["rejects Clerk user state", "clerk/user.json", "{}"],
  ["rejects Clerk session fields", "evidence/summary.json", '{"clerk_session":"abc"}'],
  ["rejects traces", "trace.zip", "trace"],
  ["rejects env files", ".env.local", "CLERK_SECRET_KEY=not-public"],
  ["rejects cookie/session JSON", "evidence/session.json", '{"cookie":"secret"}'],
  ["rejects JWTs", "evidence/token.json", JSON.stringify({ token: syntheticJwt })],
  ["rejects Clerk keys", "evidence/key.json", JSON.stringify({ key: syntheticClerkKey })],
  ["rejects Authorization headers", "evidence/header.json", '{"header":"Authorization: Bearer token"}'],
  ["rejects non-allowlisted files", "evidence/notes.txt", "safe-looking text"],
]) {
  test(name, () => {
    withStaging((root) => {
      const absolutePath = join(root, ...relativePath.split("/"));
      mkdirSync(join(absolutePath, ".."), { recursive: true });
      writeFileSync(absolutePath, content);

      assert.notDeepEqual(validatePublicE2EArtifact(root), []);
    });
  });
}

test("accepts sanitized Playwright project labels containing clerk", () => {
  withStaging((root) => {
    const summaryPath = join(root, "summary.json");
    writeFileSync(
      summaryPath,
      JSON.stringify({
        failedProjects: ["gamification clerk acceptance", "dashboard clerk validation"],
      }),
    );
    assert.deepEqual(validatePublicE2EArtifact(root), []);
  });
});
