import { test } from "node:test";
import {
  VALIDATION_EVIDENCE_RELATIVE_ROOT, assert,
  createFixtureGitEnv, delay,
  execFileSync, fs,
  initializeGitFixture, makeRepository,
  os, parseArgs,
  path, readFixtureIdentity,
  removeFixture, removePathWithRetry,
  resolveValidationCommand, resolveWindowsSystemExecutable,
  runCheck, runValidationMode,
  runChecksWithScheduler,
  withAmbientGitIdentityUnset,
} from "./run-validation-mode.test-support.mjs";
import { summarizeValidationDiagnostic, classifyValidationFailureKind, printReport } from "./run-validation-mode-support.mjs";
import { writeFullValidationEvidence } from "./validation-evidence.mjs";

test("does not require or accept manual commit attribution", () => {
  assert.deepEqual(parseArgs([
    "--mode", "DEPLOY",
    "--candidate-file", "current-lot.ts",
    "--changed-file", "production-diff.ts",
  ]), {
    mode: "DEPLOY",
    candidateScope: "WORKTREE",
    changedFiles: ["production-diff.ts"],
    maxParallel: 2,
    baseRef: "",
    deploymentReferenceSha: "",
    deploymentProofPath: "",
    deploymentUrl: "",
    deploymentId: "",
    bootstrapUnverifiedProduction: false,
    validateWebInventory: false,
    autoPublish: false,
    candidateFiles: ["current-lot.ts"],
    candidatePatchFile: "",
    commitMessage: "",
  });
});

test("parses the explicit bootstrap option without a production SHA or proof file", () => {
  const parsed = parseArgs(["--mode=DEPLOY", "--bootstrap-unverified-production"]);
  assert.equal(parsed.bootstrapUnverifiedProduction, true);
  assert.equal(parsed.deploymentReferenceSha, "");
  assert.equal(parsed.deploymentProofPath, "");
});

test("parses the verified Web inventory deployment option", () => {
  assert.equal(parseArgs(["--mode=DEPLOY", "--validate-web-inventory"]).validateWebInventory, true);
});

test("parses the exact Vercel deployment ID and smoke URL", () => {
  const parsed = parseArgs([
    "--mode=DEPLOY",
    "--deployment-id=dpl_candidate",
    "--deployment-url=https://cleanmymap.fr",
  ]);
  assert.equal(parsed.deploymentId, "dpl_candidate");
  assert.equal(parsed.deploymentUrl, "https://cleanmymap.fr");
});

test("resolves npm through Node and npm-cli.js on Windows", () => {
  const command = resolveValidationCommand(
    { executable: "npm", args: ["run", "test"] },
    "win32",
    "C:\\Program Files\\nodejs\\node.exe",
    () => true,
  );

  assert.deepEqual(command, {
    executable: "C:\\Program Files\\nodejs\\node.exe",
    args: [
      "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js",
      "run",
      "test",
    ],
  });
});

test("resolves npx through Node and npx-cli.js on Windows", () => {
  const command = resolveValidationCommand(
    { executable: "npx", args: ["eslint", "apps/web"] },
    "win32",
    "C:\\Program Files\\nodejs\\node.exe",
    () => true,
  );

  assert.deepEqual(command, {
    executable: "C:\\Program Files\\nodejs\\node.exe",
    args: [
      "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js",
      "eslint",
      "apps/web",
    ],
  });
});

test("resolves npm through Node and npm-cli.js on POSIX", () => {
  assert.deepEqual(resolveValidationCommand(
    { executable: "npm", args: ["run", "test"] },
    "linux",
    "/usr/bin/node",
    () => true,
  ), {
    executable: "/usr/bin/node",
    args: ["/usr/bin/node_modules/npm/bin/npm-cli.js", "run", "test"],
  });
});

test("keeps executables other than npm and npx unchanged", () => {
  const original = { executable: "node", args: ["scripts/check.mjs"] };

  assert.equal(
    resolveValidationCommand(original, "win32", "C:\\Program Files\\nodejs\\node.exe"),
    original,
  );
});

test("rejects a DYNAMIC_CANDIDATE scope declared without a verified materialization", async () => {
  const saved = Object.fromEntries(["CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_CANONICAL_REPO_ROOT", "CMM_VALIDATION_SCOPE", "CMM_DYNAMIC_CANDIDATE_SHA"]
    .map((key) => [key, process.env[key]]));
  for (const key of Object.keys(saved)) delete process.env[key];
  try {
    await assert.rejects(
      runValidationMode({ mode: "DEVELOPMENT", candidateScope: "DYNAMIC_CANDIDATE", changedFiles: [] }, { repositoryRoot: process.cwd() }),
      /DYNAMIC_CANDIDATE_REQUIRES_VERIFIED_MATERIALIZATION/,
    );
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("FULL checks do not install a timeout when the global budget is unlimited", async () => {
  const result = await runCheck(
    {
      label: "unlimited test check",
      command: { executable: process.execPath, args: ["-e", "setTimeout(() => {}, 50)"] },
    },
    Infinity,
  );
  assert.equal(result.status, "PASS");
});

test("keeps arguments containing spaces as separate arguments", () => {
  const command = resolveValidationCommand(
    { executable: "npm", args: ["run", "check", "path with spaces/file.mjs"] },
    "win32",
    "C:\\Program Files\\nodejs\\node.exe",
    () => true,
  );

  assert.deepEqual(command.args, [
    "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js",
    "run",
    "check",
    "path with spaces/file.mjs",
  ]);
});

test("refuses npm when the deterministic CLI path is absent", () => {
  assert.throws(
    () => resolveValidationCommand({ executable: "npm", args: [] }, "linux", "/usr/bin/node", () => false),
    /PATH is intentionally not used/,
  );
});

test("resolves Windows system tools without consulting PATH", () => {
  assert.equal(
    resolveWindowsSystemExecutable("taskkill.exe", { platform: "win32", env: { SystemRoot: "C:/Windows" }, fileExists: () => true }),
    "C:\\Windows\\System32\\taskkill.exe",
  );
  assert.equal(resolveWindowsSystemExecutable("taskkill.exe", { platform: "linux", env: { SystemRoot: "C:\\Windows" } }), null);
  assert.equal(resolveWindowsSystemExecutable("taskkill.exe", { platform: "win32", env: { SystemRoot: "Windows" }, fileExists: () => true }), null);
  assert.equal(resolveWindowsSystemExecutable("taskkill.exe", { platform: "win32", env: { SystemRoot: "C:/Windows" }, fileExists: () => false }), null);
});

test("DEPLOY runs release controls against the candidate resolved from its proof", async () => {
  const root = makeRepository();
  try {
    initializeGitFixture(root);
    execFileSync("git", ["branch", "-M", "main"], { cwd: root, stdio: "ignore" });
    execFileSync("git", ["remote", "add", "origin", "https://github.com/maxd4/CleanmyMap.git"], { cwd: root, stdio: "ignore" });
    const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default function Page() { return null; }\n");
    execFileSync("git", ["add", "--", "."], { cwd: root, stdio: "ignore" });
    withAmbientGitIdentityUnset(() => initializeGitFixture(root));
    execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root, stdio: "ignore" });
    const proofPath = path.join(root, "vercel-proof.json");
    fs.writeFileSync(proofPath, JSON.stringify({
      version: 1,
      commitSha: baseSha,
      provider: "vercel",
      projectName: "web",
      rootDirectory: "apps/web",
      target: "production",
      projectId: "prj_test",
      deploymentId: "dpl_test",
      productionAlias: "cleanmymap.fr",
      verified: true,
      verificationMethod: "vercel-api-readonly",
    }));
    const checked = [];
    const result = await runValidationMode({
      mode: "DEPLOY",
      deploymentReferenceSha: baseSha,
      deploymentProofPath: proofPath,
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      interactive: false,
      log: () => {},
      vercelClient: async ({ proof: reference }) => ({ valid: true, inspection: {
        verified: true, projectId: reference.projectId, projectName: "web", rootDirectory: "apps/web",
        repository: "maxd4/CleanmyMap", deploymentId: reference.deploymentId,
        deploymentProjectId: reference.projectId, target: "production", readyState: "READY",
        gitSha: reference.sha, productionAlias: reference.productionAlias, alias: reference.productionAlias,
        aliasDeploymentId: reference.deploymentId, aliasProjectId: reference.projectId, aliasDeletedAt: null,
      } }),
      runCheck: async (check) => {
        checked.push(check);
        return { status: "PASS", exitCode: 0, elapsedSeconds: 0.01 };
      },
    });
    assert.equal(result, 0);
    assert.ok(checked.some((check) => check.id === "build"));
    assert.ok(checked.some((check) => check.id === "path-integrity"));
  } finally {
    removeFixture(root);
  }
});

test("initializes a Git fixture without ambient identity configuration", () => {
  const root = makeRepository();

  try {
    withAmbientGitIdentityUnset(() => {
      initializeGitFixture(root);
    });

    const fixtureEmail = ["cleanmymap", "fixture", "invalid"].join("@");
    assert.deepEqual(readFixtureIdentity(root), [
      "CleanMyMap fixture",
      fixtureEmail,
      "CleanMyMap fixture",
      fixtureEmail,
    ]);
  } finally {
    removeFixture(root);
  }
});

test("ignores an ambient global Git identity for the fixture commit", () => {
  const root = makeRepository();
  const globalConfigRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "cleanmymap-validation-global-config-"),
  );
  const globalConfigPath = path.join(globalConfigRoot, "config");
  const globalEmail = ["ambient", "global", "invalid"].join("@");
  fs.writeFileSync(
    globalConfigPath,
    `[user]\nname = Ambient global user\nemail = ${globalEmail}\n`,
  );

  try {
    withAmbientGitIdentityUnset(() => {
      process.env.GIT_CONFIG_GLOBAL = globalConfigPath;
      initializeGitFixture(root);
    });

    const fixtureEmail = ["cleanmymap", "fixture", "invalid"].join("@");
    assert.deepEqual(readFixtureIdentity(root), [
      "CleanMyMap fixture",
      fixtureEmail,
      "CleanMyMap fixture",
      fixtureEmail,
    ]);
  } finally {
    removeFixture(root);
    removeFixture(globalConfigRoot);
  }
});

test("retries transient Windows cleanup failures and rethrows persistent failures", () => {
  let attempts = 0;
  const delays = [];
  removePathWithRetry("fixture", {
    maxRetries: 2,
    retryDelayMs: 10,
    remove: () => {
      attempts += 1;
      if (attempts < 3) {
        const error = new Error("fixture is still in use");
        error.code = "EPERM";
        throw error;
      }
    },
    sleep: (milliseconds) => delays.push(milliseconds),
  });
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [10, 20]);

  assert.throws(
    () => removePathWithRetry("fixture", {
      maxRetries: 1,
      remove: () => {
        const error = new Error("fixture remains locked");
        error.code = "EPERM";
        throw error;
      },
      sleep: () => {},
    }),
    /fixture remains locked/,
  );
});

test("stores mode evidence below the canonical artifacts root", () => {
  assert.equal(
    VALIDATION_EVIDENCE_RELATIVE_ROOT,
    path.join("artifacts", "validation", "mode-evidence"),
  );
  assert.notEqual(
    VALIDATION_EVIDENCE_RELATIVE_ROOT,
    path.join(".artifacts", "validation", "mode-evidence"),
  );
});

test("FULL reuses DEVELOPMENT evidence only for the exact unchanged candidate", async () => {
  const root = makeRepository();
  initializeGitFixture(root);
  const options = {
    candidateScope: "WORKTREE",
    changedFiles: ["documentation/development/TESTING.md"],
  };
  const developmentCalls = [];
  const fullCalls = [];
  try {
    assert.equal(
      await runValidationMode({ ...options, mode: "DEVELOPMENT" }, {
        repositoryRoot: root,
        runCheck: async (check) => {
          developmentCalls.push(check.id);
          return { status: "PASS", exitCode: 0 };
        },
      }),
      0,
    );
    assert.equal(developmentCalls.includes("documentation-governance"), false);
    assert.equal(developmentCalls.includes("security-secrets"), false);

    const evidenceDirectory = path.join(root, VALIDATION_EVIDENCE_RELATIVE_ROOT);
    const evidenceFile = path.join(evidenceDirectory, fs.readdirSync(evidenceDirectory)[0]);
    const developmentEvidence = JSON.parse(fs.readFileSync(evidenceFile, "utf8"));
    const failedCheck = Object.values(developmentEvidence.entries).find((entry) => entry.checkId === "diff-check");
    assert.ok(failedCheck, "the successful DEVELOPMENT proof is stored per control");
    failedCheck.verdict = "FAIL";
    fs.writeFileSync(evidenceFile, `${JSON.stringify(developmentEvidence)}\n`, "utf8");

    assert.equal(
      await runValidationMode({ ...options, mode: "FULL" }, {
        repositoryRoot: root,
        runCheck: async (check) => {
          fullCalls.push(check.id);
          return { status: "PASS", exitCode: 0 };
        },
      }),
      0,
    );
    assert.ok(fullCalls.includes("diff-check"), "a failed cached control is resumed");
    assert.ok(fullCalls.includes("security-secrets"));
    assert.ok(fullCalls.includes("documentation-governance"));
    assert.ok(fullCalls.includes("root-file-hygiene"));
    assert.equal(
      fs.existsSync(path.join(root, VALIDATION_EVIDENCE_RELATIVE_ROOT)),
      false,
    );

    fs.appendFileSync(path.join(root, "documentation", "development", "TESTING.md"), "changed\n");
    const changedFullCalls = [];
    assert.equal(
      await runValidationMode({ ...options, mode: "FULL" }, {
        repositoryRoot: root,
        runCheck: async (check) => {
          changedFullCalls.push(check.id);
          return { status: "PASS", exitCode: 0 };
        },
      }),
      0,
    );
    assert.ok(changedFullCalls.includes("diff-check"));
    assert.ok(changedFullCalls.includes("documentation-governance"));
  } finally {
    removeFixture(root);
  }
});

test("FULL keeps one active execution and rejects a concurrent second FULL", async () => {
  const root = makeRepository();
  initializeGitFixture(root);
  let firstCheck = true;
  let startedResolve;
  const started = new Promise((resolve) => {
    startedResolve = resolve;
  });
  const firstRun = runValidationMode({
    mode: "FULL",
    candidateScope: "WORKTREE",
    changedFiles: ["documentation/development/TESTING.md"],
    maxParallel: 1,
  }, {
    repositoryRoot: root,
    interactive: false,
    runCheck: async () => {
      if (firstCheck) {
        firstCheck = false;
        startedResolve();
        await delay(100);
      }
      return { status: "PASS", exitCode: 0 };
    },
  });

  try {
    await started;
    await assert.rejects(
      () => runValidationMode({
        mode: "FULL",
        candidateScope: "WORKTREE",
        changedFiles: ["documentation/development/TESTING.md"],
        maxParallel: 1,
      }, { repositoryRoot: root, interactive: false, runCheck: async () => ({ status: "PASS" }) }),
      /Un seul FULL est autorisé par exécution/,
    );
  } finally {
    await firstRun;
    removeFixture(root);
  }
});

test("FULL fails without rerunning when HEAD advances during validation", async () => {
  const root = makeRepository();
  const lines = [];
  let advanced = false;
  let checksStarted = 0;
  try {
    initializeGitFixture(root);
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const result = await runValidationMode({
      mode: "FULL",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      log: (line) => lines.push(String(line)),
      interactive: false,
      runCheck: async () => {
        checksStarted += 1;
        if (!advanced) {
          advanced = true;
          fs.appendFileSync(path.join(root, "documentation", "development", "TESTING.md"), "main advanced\n");
          execFileSync("git", ["add", "--", "documentation/development/TESTING.md"], { cwd: root, stdio: "ignore" });
          execFileSync("git", [
            "-c", "user.name=CleanMyMap fixture",
            "-c", "user.email=fixture.invalid",
            "commit", "--no-verify", "-m", "parallel main advance",
          ], { cwd: root, stdio: "ignore" });
        }
        return { status: "PASS", exitCode: 0 };
      },
    });

    assert.equal(result, 1);
    assert.equal(checksStarted, 1, "pending controls stop as soon as the candidate fingerprint changes");
    const completionSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    assert.notEqual(completionSha, candidateSha);
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`),
      "utf8",
    ));
    assert.equal(evidence.candidateSha, candidateSha);
    assert.equal(evidence.completionSha, completionSha);
    assert.notEqual(evidence.completionFingerprint, evidence.candidateFingerprint);
    assert.equal(evidence.checkoutStable, false);
    assert.equal(evidence.attestationStatus, "NOT_ATTESTED_CHECKOUT_CHANGED");
    assert.equal(evidence.releaseReady, false);
    assert.equal(evidence.verdict, "FAIL");
    assert.ok(evidence.controls.some((control) => control.state === "BLOCKED"));
    assert.ok(evidence.controls.some((control) => control.state === "NOT_RUN"));
    assert.ok(evidence.failed.includes("candidate: CHECKOUT_CHANGED"));
    assert.equal(fs.existsSync(path.join(root, "artifacts", "validation", "full", `${completionSha}.json`)), false);
    assert.ok(lines.includes(`CANDIDATE_SHA: ${candidateSha}`));
    assert.ok(lines.includes(`HEAD_AT_COMPLETION: ${completionSha}`));
  } finally {
    removeFixture(root);
  }
});

test("DEVELOPMENT invalidates a control that overlaps a transient candidate drift", async () => {
  const root = makeRepository();
  const candidatePath = path.join(root, "documentation", "development", "TESTING.md");
  const lines = [];
  let driftedControlId = "";
  let changed = false;
  try {
    initializeGitFixture(root);
    const original = fs.readFileSync(candidatePath);
    const options = {
      mode: "DEVELOPMENT",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    };
    assert.equal(await runValidationMode(options, {
      repositoryRoot: root,
      log: (line) => lines.push(String(line)),
      interactive: false,
      runCheck: async (check) => {
        driftedControlId = check.id;
        fs.appendFileSync(candidatePath, "transient candidate drift\n");
        await delay(25);
        fs.writeFileSync(candidatePath, original);
        await delay(25);
        changed = true;
        return { status: "PASS", exitCode: 0 };
      },
    }), 1);
    assert.equal(changed, true);

    const evidenceDirectory = path.join(root, VALIDATION_EVIDENCE_RELATIVE_ROOT);
    const evidence = JSON.parse(fs.readFileSync(
      path.join(evidenceDirectory, fs.readdirSync(evidenceDirectory)[0]),
      "utf8",
    ));
    const controlEntry = Object.values(evidence.entries).find((entry) => entry.checkId === driftedControlId);
    assert.equal(controlEntry.verdict, "BLOCKED");
    assert.equal(controlEntry.failureKind, "ATTESTATION_INVALIDATED");
    assert.ok(Object.values(evidence.entries).some((entry) => entry.verdict === "NOT_RUN"));
    assert.ok(lines.some((line) => line.includes("CANDIDATE_CHANGED_DURING_CONTROL")));

    const fullCalls = [];
    assert.equal(await runValidationMode({ ...options, mode: "FULL" }, {
      repositoryRoot: root,
      interactive: false,
      runCheck: async (check) => {
        fullCalls.push(check.id);
        return { status: "PASS", exitCode: 0 };
      },
    }), 0);
    assert.ok(fullCalls.includes(driftedControlId), "FULL must rerun the control whose DEVELOPMENT result overlapped drift");
  } finally {
    removeFixture(root);
  }
});

test("scheduler carries every classified failure kind into result callbacks and evidence controls", async () => {
  const cases = [
    { id: "environment", result: { status: "FAIL", exitCode: 1, output: "HOST_ENVIRONMENT: tool unavailable" }, kind: "ENVIRONMENT_FAILURE" },
    { id: "access", result: { status: "BLOCKED", output: "CONTROL_STATUS: BLOCKED_ACCESS" }, kind: "ACCESS_BLOCKED" },
    { id: "execution", result: { status: "FAIL", exitCode: null, output: "spawn failed" }, kind: "EXECUTION_FAILURE" },
    { id: "control", result: { status: "FAIL", exitCode: 1, output: "assertion failed" }, kind: "CONTROL_FAILURE" },
    { id: "timeout", result: { status: "TIME_BUDGET_EXCEEDED", exitCode: null, output: "time budget exceeded" }, kind: "TIMEOUT" },
  ];
  const checks = cases.map(({ id }) => ({ id, dependencies: [] }));
  const callbackResults = new Map();
  const scheduled = await runChecksWithScheduler({
    checks,
    maxParallel: 1,
    getDecision: () => ({ decision: "run", remainingSeconds: 30 }),
    executeCheck: async (check) => cases.find((entry) => entry.id === check.id).result,
    onResult: (check, result, state) => callbackResults.set(check.id, { ...result, state }),
  });
  for (const entry of cases) {
    assert.equal(scheduled.results.get(entry.id).failureKind, entry.kind, entry.id);
    assert.equal(callbackResults.get(entry.id).failureKind, entry.kind, entry.id);
  }
  const root = makeRepository();
  try {
    initializeGitFixture(root);
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const fingerprint = "d".repeat(64);
    const controls = cases.map(({ id, kind }) => ({
      id,
      category: "fixture",
      candidateScope: "WORKTREE",
      configurationFingerprint: fingerprint,
      state: callbackResults.get(id).state,
      durationSeconds: 0,
      failureKind: callbackResults.get(id).failureKind ?? kind,
      diagnostic: summarizeValidationDiagnostic(callbackResults.get(id)),
    }));
    const reportLines = [];
    printReport({
      plan: { mode: "FULL", candidateScope: "WORKTREE", budgetSeconds: 30, deduplicated: [] },
      elapsedSeconds: 1,
      candidateFingerprint: fingerprint,
      passed: [],
      failed: cases.map(({ id, kind }) => `${id}: ${callbackResults.get(id).failureKind ?? kind}`),
      blocked: [],
      notRun: [],
      timedOut: scheduled.timedOut,
      reused: [],
      preexisting: [],
      cleanupError: null,
      records: controls,
      log: (line) => reportLines.push(String(line)),
    });
    for (const { id, kind } of cases) assert.ok(reportLines.includes(`- ${id}: ${kind}`));
    writeFullValidationEvidence({
      repositoryRoot: root,
      candidateSha,
      completionSha: candidateSha,
      candidateFingerprint: fingerprint,
      completionFingerprint: fingerprint,
      plan: { mode: "FULL", candidateScope: "WORKTREE" },
      failed: cases.map(({ id, kind }) => `${id}: ${kind}`),
      controls,
      verdict: "FAIL",
    });
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`),
      "utf8",
    ));
    assert.deepEqual(evidence.controls.map((control) => control.failureKind), cases.map(({ kind }) => kind));
  } finally {
    removeFixture(root);
  }
});

test("validation diagnostics are bounded, redacted, and failures keep their cause class", () => {
  const secret = "sentinel-validation-secret-123";
  const diagnostic = summarizeValidationDiagnostic({
    status: "FAIL",
    stderr: `api_key=${secret}\ncontact=private@example.invalid ${"x".repeat(5_000)}`,
  });
  assert.ok(diagnostic.length <= 4_000);
  assert.equal(diagnostic.includes(secret), false);
  assert.match(diagnostic, /TRUNCATED/);
  assert.equal(summarizeValidationDiagnostic({ status: "FAIL" }), "");
  assert.equal(classifyValidationFailureKind({ status: "FAIL", output: "HOST_ENVIRONMENT: npm CLI missing" }), "ENVIRONMENT_FAILURE");
  assert.equal(classifyValidationFailureKind({ status: "BLOCKED", output: "CONTROL_STATUS: BLOCKED_ACCESS" }, "BLOCKED_ACCESS"), "ACCESS_BLOCKED");
  assert.equal(classifyValidationFailureKind({ status: "INTERRUPTED" }), "INTERRUPTED");
  assert.equal(classifyValidationFailureKind({ status: "FAIL", exitCode: 1, output: "AssertionError" }), "CONTROL_FAILURE");
});

test("FULL keeps its initial allowlist and does not rerun after foreign files appear", async () => {
  const root = makeRepository();
  const checkIds = [];
  let injected = false;
  try {
    initializeGitFixture(root);
    const result = await runValidationMode({
      mode: "FULL",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      interactive: false,
      runCheck: async (check) => {
        checkIds.push(check.id);
        if (!injected) {
          injected = true;
          fs.writeFileSync(path.join(root, "foreign-untracked.txt"), "parallel writer\n");
        }
        return { status: "PASS", exitCode: 0 };
      },
    });

    assert.equal(result, 0);
    assert.ok(checkIds.length > 1);
    assert.equal(new Set(checkIds).size, checkIds.length);
    assert.equal(fs.readFileSync(path.join(root, "foreign-untracked.txt"), "utf8"), "parallel writer\n");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`),
      "utf8",
    ));
    assert.equal(evidence.checkoutStable, true);
    assert.deepEqual(evidence.failed, []);
  } finally {
    removeFixture(root);
  }
});

test("FULL includes the lot's pre-validation changes in its frozen candidate", async () => {
  const root = makeRepository();
  const candidatePath = path.join(root, "documentation", "development", "TESTING.md");
  let observedOwnChange = false;
  try {
    initializeGitFixture(root);
    fs.appendFileSync(candidatePath, "codex lot change\n");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const result = await runValidationMode({
      mode: "FULL",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      interactive: false,
      runCheck: async () => {
        observedOwnChange = fs.readFileSync(candidatePath, "utf8").includes("codex lot change");
        return { status: "PASS", exitCode: 0 };
      },
    });

    assert.equal(result, 0);
    assert.equal(observedOwnChange, true);
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`),
      "utf8",
    ));
    assert.equal(evidence.checkoutStable, true);
    assert.equal(evidence.releaseReady, true);
  } finally {
    removeFixture(root);
  }
});

test("FULL preserves a concurrent same-file edit and reports candidate drift", async () => {
  const root = makeRepository();
  const checkIds = [];
  let collided = false;
  const candidatePath = path.join(root, "documentation", "development", "TESTING.md");
  try {
    initializeGitFixture(root);
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const result = await runValidationMode({
      mode: "FULL",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      interactive: false,
      runCheck: async (check) => {
        checkIds.push(check.id);
        if (!collided) {
          collided = true;
          fs.appendFileSync(candidatePath, "parallel same-path edit\n");
        }
        return { status: "PASS", exitCode: 0 };
      },
    });

    assert.equal(result, 1);
    assert.equal(new Set(checkIds).size, checkIds.length);
    assert.match(fs.readFileSync(candidatePath, "utf8"), /parallel same-path edit/);
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`),
      "utf8",
    ));
    assert.equal(evidence.verdict, "FAIL");
    assert.ok(evidence.failed.includes("candidate: CHECKOUT_CHANGED"));
  } finally {
    removeFixture(root);
  }
});

test("a foreign origin/main SHA advance does not trigger a global validation rerun", async () => {
  const root = makeRepository();
  const checkIds = [];
  let advanced = false;
  try {
    initializeGitFixture(root);
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    execFileSync("git", ["update-ref", "refs/remotes/origin/main", candidateSha], { cwd: root, stdio: "ignore" });
    const result = await runValidationMode({
      mode: "FULL",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      interactive: false,
      runCheck: async (check) => {
        checkIds.push(check.id);
        if (!advanced) {
          advanced = true;
          const gitEnv = createFixtureGitEnv(root);
          const remoteAdvance = execFileSync("git", ["commit-tree", `${candidateSha}^{tree}`, "-p", candidateSha, "-m", "parallel remote advance"], {
            cwd: root,
            encoding: "utf8",
            env: gitEnv,
          }).trim();
          execFileSync("git", ["update-ref", "refs/remotes/origin/main", remoteAdvance], {
            cwd: root,
            stdio: "ignore",
            env: gitEnv,
          });
        }
        return { status: "PASS", exitCode: 0 };
      },
    });

    assert.equal(result, 0);
    assert.ok(checkIds.length > 1);
    assert.equal(new Set(checkIds).size, checkIds.length);
  } finally {
    removeFixture(root);
  }
});

test("runner keeps unknown failures as FAIL and never turns verified foreign proof into PASS", async () => {
  const root = makeRepository();
  const options = {
    mode: "DEVELOPMENT",
    candidateScope: "WORKTREE",
    changedFiles: ["documentation/development/TESTING.md"],
  };
  try {
    const unknownResult = await runValidationMode(options, {
      repositoryRoot: root,
      runCheck: async () => ({
        status: "FAIL",
        exitCode: 1,
        failureFiles: ["apps/mobile/src/parallel.ts"],
      }),
    });
    assert.equal(unknownResult, 1);

    const provenResult = await runValidationMode(options, {
      repositoryRoot: root,
      runCheck: async () => ({
        status: "FAIL",
        exitCode: 1,
        failureFiles: ["apps/mobile/src/parallel.ts"],
        preexistingProof: { verified: true, kind: "reproduction", source: "reproduction" },
      }),
    });
    assert.equal(provenResult, 1);

    const blockedResult = await runValidationMode(options, {
      repositoryRoot: root,
      runCheck: async () => ({
        status: "FAIL",
        exitCode: 1,
        output: "CONTROL_STATUS: BLOCKED_ACCESS",
      }),
    });
    assert.equal(blockedResult, 1);
  } finally {
    removeFixture(root);
  }
});
