import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  classifyValidationResult,
  parseArgs,
  runCheck,
  runChecksWithScheduler,
  runValidationMode,
} from "./run_validation_mode.mjs";
import {
  removePathWithRetry,
  VALIDATION_EVIDENCE_RELATIVE_ROOT,
} from "./validation-evidence.mjs";
import { captureWorktreeCandidate, commitCandidate, makeCandidateRevalidationError } from "./publish-main.mjs";
import {
  resolveValidationCommand,
  resolveWindowsSystemExecutable,
  runCommandWithTimeout,
} from "./validation-process.mjs";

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

function makeRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-validation-mode-"));
  fs.mkdirSync(path.join(root, "documentation", "development"), { recursive: true });
  fs.writeFileSync(path.join(root, "documentation", "development", "TESTING.md"), "candidate\n");
  return root;
}

function removeFixture(root) {
  removePathWithRetry(root, { recursive: true });
}

function createFixtureGitEnv(root) {
  const fixtureEmail = ["cleanmymap", "fixture", "invalid"].join("@");
  return {
    ...process.env,
    GIT_AUTHOR_NAME: "CleanMyMap fixture",
    GIT_AUTHOR_EMAIL: fixtureEmail,
    GIT_COMMITTER_NAME: "CleanMyMap fixture",
    GIT_COMMITTER_EMAIL: fixtureEmail,
    GIT_CONFIG_GLOBAL: path.join(root, ".fixture-global-config"),
    GIT_CONFIG_NOSYSTEM: "1",
  };
}

function initializeGitFixture(root) {
  execFileSync("git", ["init"], { cwd: root, stdio: "ignore" });
  execFileSync("git", ["add", "--", "."], { cwd: root, stdio: "ignore" });

  const hooksPath = path.join(root, ".fixture-hooks");
  fs.mkdirSync(hooksPath, { recursive: true });
  const fixtureGitEnv = createFixtureGitEnv(root);

  execFileSync("git", [
    "-c",
    `core.hooksPath=${hooksPath}`,
    "-c",
    "commit.gpgSign=false",
    "commit",
    "--no-verify",
    "-m",
    "fixture",
  ], {
    cwd: root,
    env: fixtureGitEnv,
    stdio: "ignore",
  });
  execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root, env: fixtureGitEnv, stdio: "ignore" });
}

function readFixtureIdentity(root) {
  return execFileSync(
    "git",
    ["show", "-s", "--format=%an%n%ae%n%cn%n%ce"],
    { cwd: root, encoding: "utf8" },
  ).trim().split("\n");
}

function withAmbientGitIdentityUnset(callback) {
  const keys = [
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_NOSYSTEM",
  ];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));

  for (const key of keys) {
    delete process.env[key];
  }

  try {
    return callback();
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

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
    assert.equal(fullCalls.includes("diff-check"), false);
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
    assert.ok(evidence.failed.includes("candidate: CHECKOUT_CHANGED"));
    assert.equal(fs.existsSync(path.join(root, "artifacts", "validation", "full", `${completionSha}.json`)), false);
    assert.ok(lines.includes(`CANDIDATE_SHA: ${candidateSha}`));
    assert.ok(lines.includes(`HEAD_AT_COMPLETION: ${completionSha}`));
  } finally {
    removeFixture(root);
  }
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

function isAlive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForExit(pid) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && isAlive(pid)) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return isAlive(pid);
}

test("timeout terminates the parent and its child process", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-validation-timeout-"));
  const parentPidFile = path.join(root, "parent.pid");
  const childPidFile = path.join(root, "child.pid");
  const childCode = "setInterval(() => {}, 1000);";
  const parentCode = [
    "const fs = require('node:fs');",
    "const { spawn } = require('node:child_process');",
    `fs.writeFileSync(${JSON.stringify(parentPidFile)}, String(process.pid));`,
    `const child = spawn(process.execPath, ['-e', ${JSON.stringify(childCode)}], { stdio: 'ignore' });`,
    `fs.writeFileSync(${JSON.stringify(childPidFile)}, String(child.pid));`,
    "setInterval(() => {}, 1000);",
  ].join("\n");
  try {
    const result = await runCommandWithTimeout({
      command: { executable: process.execPath, args: ["-e", parentCode] },
      cwd: root,
      timeoutMs: 150,
    });
    assert.equal(result.status, "TIME_BUDGET_EXCEEDED");
    const parentPid = Number(fs.readFileSync(parentPidFile, "utf8"));
    const childPid = Number(fs.readFileSync(childPidFile, "utf8"));
    assert.equal(await waitForExit(parentPid), false);
    assert.equal(await waitForExit(childPid), false);
  } finally {
    removeFixture(root);
  }
});

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

test("scheduler runs independent checks in parallel and respects resources/dependencies", async () => {
  const checks = [
    { id: "independent-a", parallelizable: true, resources: ["a"], dependencies: [] },
    { id: "independent-b", parallelizable: true, resources: ["b"], dependencies: [] },
    { id: "dependent-a", parallelizable: true, resources: ["a"], dependencies: ["independent-a"] },
  ];
  const running = new Set();
  let maximumRunning = 0;
  const started = [];
  const result = await runChecksWithScheduler({
    checks,
    maxParallel: 2,
    getDecision: () => ({ decision: "execute", remainingSeconds: Infinity }),
    onStart: (check) => started.push(check.id),
    executeCheck: async (check) => {
      running.add(check.id);
      maximumRunning = Math.max(maximumRunning, running.size);
      await delay(25);
      running.delete(check.id);
      return { status: "PASS", elapsedSeconds: 0.025 };
    },
  });

  assert.equal(maximumRunning, 2);
  assert.deepEqual([...result.states.values()], ["PASS", "PASS", "PASS"]);
  assert.ok(started.indexOf("dependent-a") > started.indexOf("independent-a"));
});

test("scheduler keeps an independent check running after a failure and blocks its dependent", async () => {
  const checks = [
    { id: "failing", parallelizable: true, resources: ["failure"], dependencies: [] },
    { id: "independent", parallelizable: true, resources: ["independent"], dependencies: [] },
    { id: "dependent", parallelizable: true, resources: ["failure"], dependencies: ["failing"] },
  ];
  const finished = [];
  const result = await runChecksWithScheduler({
    checks,
    maxParallel: 2,
    getDecision: () => ({ decision: "execute", remainingSeconds: Infinity }),
    executeCheck: async (check) => {
      await delay(check.id === "failing" ? 10 : 30);
      finished.push(check.id);
      return check.id === "failing"
        ? { status: "FAIL", exitCode: 1 }
        : { status: "PASS", elapsedSeconds: 0.03 };
    },
  });

  assert.deepEqual(result.states.get("failing"), "FAIL");
  assert.deepEqual(result.states.get("independent"), "PASS");
  assert.deepEqual(result.states.get("dependent"), "BLOCKED");
  assert.deepEqual(finished, ["failing", "independent"]);
});

test("scheduler normalizes PASS with an explicit blocked control status", async () => {
  const callbacks = [];
  const result = await runChecksWithScheduler({
    checks: [{ id: "blocked-access", dependencies: [], parallelizable: true }],
    maxParallel: 1,
    getDecision: () => ({ decision: "execute", remainingSeconds: Infinity }),
    executeCheck: async () => ({
      status: "PASS",
      exitCode: 0,
      output: "CONTROL_STATUS: BLOCKED_ACCESS",
    }),
    onResult: (check, normalizedResult, state) => callbacks.push({ check, normalizedResult, state }),
  });

  assert.equal(classifyValidationResult({
    status: "PASS",
    exitCode: 0,
    output: "CONTROL_STATUS: BLOCKED_ACCESS",
  }).state, "BLOCKED");
  assert.equal(result.states.get("blocked-access"), "BLOCKED");
  assert.equal(result.results.get("blocked-access").state, "BLOCKED");
  assert.equal(result.results.get("blocked-access").controlStatus, "BLOCKED_ACCESS");
  assert.deepEqual(callbacks.map(({ state }) => state), ["BLOCKED"]);
});

test("FULL keeps a PASS result with BLOCKED_ACCESS out of progress, evidence, and release readiness", async () => {
  const root = makeRepository();
  const lines = [];
  try {
    initializeGitFixture(root);
    const result = await runValidationMode({
      mode: "FULL",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 4,
    }, {
      repositoryRoot: root,
      log: (line) => lines.push(String(line)),
      interactive: false,
      runCheck: async () => ({
        status: "PASS",
        exitCode: 0,
        output: "CONTROL_STATUS: BLOCKED_ACCESS",
      }),
    });

    assert.equal(result, 1);
    assert.ok(lines.some((line) => line.includes("BLOCKED") && line.includes("success=0")));
    const passedStart = lines.indexOf("CHECKS_PASSED:");
    const blockedStart = lines.indexOf("CHECKS_BLOCKED:");
    assert.ok(passedStart >= 0 && blockedStart > passedStart);
    assert.equal(lines.slice(passedStart + 1, blockedStart).some((line) => line.startsWith("- ")), false);
    assert.ok(lines.some((line) => line === "VERDICT: FAIL"));
    assert.ok(lines.some((line) => line === "RELEASE_READY: NO"));

    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`),
      "utf8",
    ));
    assert.deepEqual(evidence.passed, []);
    assert.equal(evidence.baseSha, execFileSync("git", ["rev-parse", "refs/remotes/origin/main"], { cwd: root, encoding: "utf8" }).trim());
    assert.ok(evidence.blocked.length > 0);
    assert.equal(evidence.verdict, "FAIL");
    assert.equal(evidence.releaseReady, false);
  } finally {
    removeFixture(root);
  }
});

test("each late-started check begins at zero and keeps a monotone local duration", async () => {
  const root = makeRepository();
  const lines = [];
  const startedChecks = [];
  let first = true;
  try {
    assert.equal(await runValidationMode({
      mode: "DEVELOPMENT",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      log: (line) => lines.push(String(line)),
      interactive: false,
      runCheck: async (check, remainingSeconds, repositoryRoot, callbacks) => {
        if (first) {
          first = false;
          await delay(30);
        }
        startedChecks.push(check.id);
        callbacks.onHeartbeat?.(2);
        callbacks.onHeartbeat?.(1);
        return { status: "PASS", elapsedSeconds: 1 };
      },
    }), 0);

    const runningLines = lines.filter((line) => line.includes("RUNNING elapsed="));
    assert.ok(startedChecks.length > 1);
    assert.ok(runningLines.length > 1);
    assert.ok(runningLines.every((line) => line.includes("elapsed=0.0s")));
    assert.ok(lines.some((line) => line.includes("Toujours actif") && line.includes("2.0s écoulées")));
    assert.ok(lines.some((line) => line.includes("PASS duration=2.0s")));
  } finally {
    removeFixture(root);
  }
});

test("progress reports monotone completion and noninteractive final metrics", async () => {
  const lines = [];
  const root = makeRepository();
  try {
    const result = await runValidationMode({
      mode: "DEVELOPMENT",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 2,
    }, {
      repositoryRoot: root,
      log: (line) => lines.push(line),
      interactive: false,
      runCheck: async () => ({ status: "PASS", elapsedSeconds: 0.01 }),
    });
    assert.equal(result, 0);
    const progress = lines
      .filter((line) => String(line).includes("[DEVELOPMENT]"))
      .map((line) => Number(String(line).match(/\((\d+)%\)/)?.[1]))
      .filter(Number.isFinite);
    assert.ok(progress.length > 0);
    for (let index = 1; index < progress.length; index += 1) {
      assert.ok(progress[index] >= progress[index - 1]);
    }
    assert.ok(lines.some((line) => String(line).includes("START candidate=")));
    assert.ok(lines.some((line) => String(line).includes("TOTAL_DURATION_SECONDS:")));
  } finally {
    removeFixture(root);
  }
});

test("silent child processes emit heartbeat callbacks", async () => {
  const heartbeats = [];
  const result = await runCommandWithTimeout({
    command: { executable: process.execPath, args: ["-e", "setTimeout(() => {}, 90)"] },
    timeoutMs: 1_000,
    heartbeatMs: 20,
    onHeartbeat: (elapsedSeconds) => heartbeats.push(elapsedSeconds),
  });
  assert.equal(result.status, "PASS");
  assert.ok(heartbeats.length > 0);
});

test("interactive progress uses terminal refreshes", async () => {
  const output = [];
  const logs = [];
  const root = makeRepository();
  try {
    assert.equal(await runValidationMode({
      mode: "DEVELOPMENT",
      candidateScope: "WORKTREE",
      changedFiles: ["documentation/development/TESTING.md"],
      maxParallel: 1,
    }, {
      repositoryRoot: root,
      interactive: true,
      write: (value) => output.push(value),
      log: (line) => logs.push(line),
      runCheck: async () => ({ status: "PASS", elapsedSeconds: 0.01 }),
    }), 0);
    assert.ok(output.some((value) => value.includes("\r")));
    assert.ok(logs.some((line) => String(line).includes("VALIDATION_MODE: DEVELOPMENT")));
  } finally {
    removeFixture(root);
  }
});

function publicationFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-auto-publish-"));
  fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), "baseline\n");
  execFileSync("git", ["init", "--initial-branch=main", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "CleanMyMap fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "fixture@cleanmymap.local"], { cwd: root });
  execFileSync("git", ["remote", "add", "origin", "https://github.com/maxd4/CleanmyMap.git"], { cwd: root });
  execFileSync("git", ["add", "--", "."], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "baseline"], { cwd: root });
  execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root });
  return root;
}

function writeCandidatePatch(root, files) {
  const indexDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-patch-index-"));
  const indexPath = path.join(indexDirectory, "index");
  const env = { ...process.env, GIT_INDEX_FILE: indexPath };
  try {
    execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env });
    execFileSync("git", ["add", "--", ...files], { cwd: root, env });
    const patch = execFileSync("git", ["diff", "--binary", "--full-index", "--cached", "HEAD", "--", ...files], { cwd: root, env, encoding: "utf8" });
    const patchPath = path.join(root, "candidate.patch");
    fs.writeFileSync(patchPath, patch);
    return patchPath;
  } finally { fs.rmSync(indexDirectory, { recursive: true, force: true }); }
}

function publicationProof(baseSha) {
  return {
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
    verificationMethod: "fixture",
  };
}

function publicationRuntime(root, { runCheck, publishMain = async ({ expectedCandidateSha }) => expectedCandidateSha, coverageGate = async () => {}, releaseGate = async () => {}, commitCandidate: commitCandidateImpl, log = () => {} } = {}) {
  return {
    repositoryRoot: root,
    interactive: false,
    maxParallel: 1,
    runCheck,
    vercelClient: async ({ proof: reference }) => ({
      valid: true,
      inspection: {
        verified: true,
        projectId: reference.projectId,
        projectName: "web",
        rootDirectory: "apps/web",
        repository: "maxd4/CleanmyMap",
        deploymentId: reference.deploymentId,
        deploymentProjectId: reference.projectId,
        target: "production",
        readyState: "READY",
        gitSha: reference.sha,
        productionAlias: reference.productionAlias,
        alias: reference.productionAlias,
        aliasDeploymentId: reference.deploymentId,
        aliasProjectId: reference.projectId,
        aliasDeletedAt: null,
      },
    }),
    runPreCommit: false,
    releaseGate,
    coverageGate,
    publishMain,
    commitCandidate: commitCandidateImpl,
    log,
  };
}

async function runAutoPublicationFixture({ runCheck, createRunCheck, publishMain, releaseGate, coverageGate, commitCandidate: commitCandidateImpl, productionLag = false, log } = {}) {
  const root = publicationFixture();
  const productionSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  if (productionLag) {
    fs.writeFileSync(path.join(root, "README.md"), "baseline advanced before candidate\n");
    execFileSync("git", ["add", "--", "README.md"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "advance publication base"], { cwd: root });
    execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root });
  }
  const page = path.join(root, "apps", "web", "src", "page.tsx");
  fs.writeFileSync(page, "export default null;\n");
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const proofPath = path.join(root, "vercel-proof.json");
  fs.writeFileSync(proofPath, JSON.stringify(publicationProof(productionLag ? productionSha : baseSha)));
  const patchPath = writeCandidatePatch(root, ["apps/web/src/page.tsx"]);
  const effectiveRunCheck = createRunCheck?.(root) ?? runCheck ?? (async () => ({ status: "PASS", exitCode: 0 }));
  const result = await runValidationMode({
    mode: "DEPLOY",
    autoPublish: true,
    candidateFiles: ["apps/web/src/page.tsx"],
    candidatePatchFile: patchPath,
    deploymentReferenceSha: productionLag ? productionSha : baseSha,
    deploymentProofPath: proofPath,
    maxParallel: 1,
  }, publicationRuntime(root, {
    runCheck: effectiveRunCheck,
    publishMain,
    releaseGate,
    coverageGate,
    commitCandidate: commitCandidateImpl,
    log,
  }));
  return { root, result, baseSha, productionSha: productionLag ? productionSha : baseSha, proofPath, patchPath };
}

test("publishes a candidate based on origin/main when Production Vercel is older", async () => {
  let releaseBaseSha = "";
  let publishBaseSha = "";
  let publisherOptions;
  let coverageGateCalled = false;
  const fixture = await runAutoPublicationFixture({
    productionLag: true,
    releaseGate: async ({ publicationBaseSha }) => { releaseBaseSha = publicationBaseSha; },
    coverageGate: async () => { coverageGateCalled = true; },
    publishMain: async (options) => {
      const { expectedRemoteSha } = options;
      publishBaseSha = expectedRemoteSha;
      publisherOptions = options;
      return options.expectedCandidateSha;
    },
  });
  try {
    assert.equal(fixture.result, 0);
    assert.equal(releaseBaseSha, fixture.baseSha);
    assert.equal(publishBaseSha, fixture.baseSha);
    assert.notEqual(fixture.productionSha, fixture.baseSha);
    assert.match(publisherOptions.expectedCandidateSha, /^[0-9a-f]{40}$/);
    assert.equal(publisherOptions.attributedCandidateSha, publisherOptions.expectedCandidateSha);
    assert.equal(coverageGateCalled, false);
  } finally {
    removeFixture(fixture.root);
  }
});

test("refuses publication when origin/main advances after the validated capture", async () => {
  let published = false;
  const fixture = await runAutoPublicationFixture({
    commitCandidate: async (options) => {
      const committed = commitCandidate(options);
      const advanced = execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@cleanmymap.local", "commit-tree", `${committed.commitSha}^{tree}`, "-p", committed.commitSha, "-m", "concurrent remote"], { cwd: options.repositoryRoot, encoding: "utf8" }).trim();
      execFileSync("git", ["update-ref", "refs/remotes/origin/main", advanced], { cwd: options.repositoryRoot });
      return committed;
    },
    publishMain: async () => { published = true; return "never"; },
  });
  try {
    // The race is installed after the validated candidate has been committed.
    assert.equal(fixture.result, 1);
    assert.equal(published, false);
  } finally {
    removeFixture(fixture.root);
  }
});

test("DEPLOY pins the validated commit and rejects a substituted publication result", async () => {
  let pinned;
  const fixture = await runAutoPublicationFixture({
    publishMain: async ({ expectedCandidateSha }) => {
      pinned = expectedCandidateSha;
      return "f".repeat(40);
    },
  });
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim();
    assert.equal(pinned, head);
    assert.equal(fixture.result, 1);
  } finally { removeFixture(fixture.root); }
});

test("rebuilds and fully revalidates a candidate after a concurrent disjoint parent commit", async () => {
  let commitCalls = 0;
  let validationChecks = 0;
  const publishedParents = [];
  const fixture = await runAutoPublicationFixture({
    productionLag: true,
    runCheck: async () => {
      validationChecks += 1;
      return { status: "PASS", exitCode: 0 };
    },
    commitCandidate: async (options) => {
      commitCalls += 1;
      if (commitCalls === 1) {
        const racedFile = "e2e/action-reconciliation-concurrency.mjs";
        const racedPath = path.join(options.repositoryRoot, ...racedFile.split("/"));
        fs.mkdirSync(path.dirname(racedPath), { recursive: true });
        fs.writeFileSync(racedPath, "const setup = true;\nconst serverRole = true;\nconst unrelated = true;\n");
        const raceIndex = path.join(options.repositoryRoot, ".git", "concurrent-writer-index");
        const env = { ...process.env, GIT_INDEX_FILE: raceIndex };
        execFileSync("git", ["read-tree", "HEAD"], { cwd: options.repositoryRoot, env });
        execFileSync("git", ["add", "--", racedFile], { cwd: options.repositoryRoot, env });
        const treeSha = execFileSync("git", ["write-tree"], { cwd: options.repositoryRoot, env, encoding: "utf8" }).trim();
        const parentSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: options.repositoryRoot, encoding: "utf8" }).trim();
        const racedSha = execFileSync("git", ["commit-tree", treeSha, "-p", parentSha, "-m", "concurrent action reconciliation writer"], { cwd: options.repositoryRoot, encoding: "utf8" }).trim();
        execFileSync("git", ["update-ref", "refs/heads/main", racedSha, parentSha], { cwd: options.repositoryRoot });
        execFileSync("git", ["update-ref", "refs/remotes/origin/main", racedSha], { cwd: options.repositoryRoot });
        throw makeCandidateRevalidationError(
          options.repositoryRoot,
          options.candidate.baseSha,
          racedSha,
          options.candidate.candidateFiles,
          "during multiprocess commit preparation",
        );
      }
      return commitCandidate(options);
    },
    publishMain: async ({ expectedRemoteSha }) => {
      publishedParents.push(expectedRemoteSha);
      return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    },
  });

  try {
    assert.equal(fixture.result, 0);
    assert.equal(commitCalls, 2);
    assert.ok(validationChecks >= 2, "validation checks must run again on the rebuilt candidate");
    const published = execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim();
    assert.equal(publishedParents.length, 1);
    assert.equal(publishedParents[0], execFileSync("git", ["rev-parse", "origin/main"], { cwd: fixture.root, encoding: "utf8" }).trim());
    assert.deepEqual(execFileSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", published], { cwd: fixture.root, encoding: "utf8" }).trim().split(/\r?\n/), ["apps/web/src/page.tsx"]);
    assert.match(execFileSync("git", ["show", `${published}:e2e/action-reconciliation-concurrency.mjs`], { cwd: fixture.root, encoding: "utf8" }), /const serverRole = true;/);
    assert.equal(execFileSync("git", ["rev-list", "--parents", "-n", "1", published], { cwd: fixture.root, encoding: "utf8" }).trim().split(/\s+/)[1], publishedParents[0]);
  } finally {
    removeFixture(fixture.root);
  }
});

test("restores the caller Git index and removes the temporary index after preflight failure", async () => {
  const root = publicationFixture();
  const previous = path.join(root, "caller-index");
  const missingProof = path.join(root, "missing-proof.json");
  const page = path.join(root, "apps", "web", "src", "page.tsx");
  fs.writeFileSync(page, "export default null;\n");
  const before = process.env.GIT_INDEX_FILE;
  process.env.GIT_INDEX_FILE = previous;
  let captured;
  const patchPath = writeCandidatePatch(root, ["apps/web/src/page.tsx"]);
  try {
    await assert.rejects(runValidationMode({
      mode: "DEPLOY",
      autoPublish: true,
      candidateFiles: ["apps/web/src/page.tsx"],
      candidatePatchFile: patchPath,
      deploymentProofPath: missingProof,
    }, {
      repositoryRoot: root,
      captureCandidate: (options) => {
        captured = captureWorktreeCandidate(options);
        return captured;
      },
    }), /publication proof could not be read/);
    assert.equal(process.env.GIT_INDEX_FILE, previous);
    assert.equal(fs.existsSync(captured.indexPath), false);
  } finally {
    if (before === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = before;
    removeFixture(root);
  }
});

test("auto-publishes only after a completely green DEPLOY candidate", async () => {
  let published = false;
  const fixture = await runAutoPublicationFixture({
    publishMain: async ({ expectedRemoteSha, expectedCandidateSha }) => {
      assert.match(expectedRemoteSha, /^[0-9a-f]{40}$/);
      published = true;
      return expectedCandidateSha;
    },
  });
  try {
    assert.equal(fixture.result, 0);
    assert.equal(published, true);
    assert.notEqual(execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim(), fixture.baseSha);
    assert.equal(execFileSync("git", ["diff", "--name-only", fixture.baseSha, "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim(), "apps/web/src/page.tsx");
  } finally {
    removeFixture(fixture.root);
  }
});

test("orders candidate validation, exact commit, final gates, then publication", async () => {
  const events = [];
  const fixture = await runAutoPublicationFixture({
    runCheck: async () => { events.push("candidate-validation"); return { status: "PASS", exitCode: 0 }; },
    commitCandidate: async (options) => { events.push("commit"); return commitCandidate(options); },
    releaseGate: async () => { events.push("release-gate"); },
    coverageGate: async () => { events.push("coverage-gate"); },
    publishMain: async ({ expectedCandidateSha }) => { events.push("publish"); return expectedCandidateSha; },
  });
  try {
    assert.equal(fixture.result, 0);
    assert.ok(events.indexOf("candidate-validation") >= 0);
    assert.ok(events.indexOf("candidate-validation") < events.indexOf("commit"));
    assert.ok(events.indexOf("commit") < events.indexOf("release-gate"));
    assert.ok(events.indexOf("release-gate") < events.indexOf("publish"));
    assert.equal(events.includes("coverage-gate"), false);
  } finally {
    removeFixture(fixture.root);
  }
});

test("a failed DEPLOY check never creates or pushes the candidate commit", async () => {
  let published = false;
  const fixture = await runAutoPublicationFixture({
    runCheck: async () => ({ status: "FAIL", exitCode: 1 }),
    publishMain: async () => { published = true; return "never"; },
  });
  try {
    assert.equal(fixture.result, 1);
    assert.equal(published, false);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim(), fixture.baseSha);
  } finally {
    removeFixture(fixture.root);
  }
});

test("a worktree change after validation invalidates the DEPLOY and prevents publication", async () => {
  let changed = false;
  let published = false;
  const fixture = await runAutoPublicationFixture({
    createRunCheck: (root) => async () => {
      if (!changed) {
        changed = true;
        fs.appendFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "// concurrent change\n");
      }
      return { status: "PASS", exitCode: 0 };
    },
    publishMain: async () => { published = true; return "never"; },
  });
  try {
    assert.equal(fixture.result, 1);
    assert.equal(published, false);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim(), fixture.baseSha);
  } finally {
    removeFixture(fixture.root);
  }
});

test("automatic publication preserves foreign staged, unstaged, untracked, and ignored files", async () => {
  const root = publicationFixture();
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    fs.writeFileSync(path.join(root, "README.md"), "foreign unstaged\n");
    fs.writeFileSync(path.join(root, "foreign-staged.ts"), "export const staged = true;\n");
    execFileSync("git", ["add", "--", "foreign-staged.ts"], { cwd: root });
    fs.writeFileSync(path.join(root, "foreign.ts"), "export const foreign = true;\n");
    fs.writeFileSync(path.join(root, ".env.local"), "SUPABASE_SERVICE_ROLE_KEY=secret-fixture\n");
    const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const proofPath = path.join(root, "vercel-proof.json");
    fs.writeFileSync(proofPath, JSON.stringify(publicationProof(baseSha)));
    const patchPath = writeCandidatePatch(root, ["apps/web/src/page.tsx"]);
    const result = await runValidationMode({
      mode: "DEPLOY",
      autoPublish: true,
      candidateFiles: ["apps/web/src/page.tsx"],
      candidatePatchFile: patchPath,
      deploymentReferenceSha: baseSha,
      deploymentProofPath: proofPath,
    }, publicationRuntime(root, { runCheck: async () => ({ status: "PASS" }) }));
    assert.equal(result, 0);
    const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    assert.deepEqual(
      execFileSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", commitSha], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/),
      ["apps/web/src/page.tsx"],
    );
    assert.equal(execFileSync("git", ["show", "HEAD:apps/web/src/page.tsx"], { cwd: root, encoding: "utf8" }), "export default null;\n");
    assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), "foreign unstaged\n");
    assert.equal(fs.readFileSync(path.join(root, "foreign-staged.ts"), "utf8"), "export const staged = true;\n");
    assert.equal(fs.readFileSync(path.join(root, "foreign.ts"), "utf8"), "export const foreign = true;\n");
    assert.equal(fs.readFileSync(path.join(root, ".env.local"), "utf8"), "SUPABASE_SERVICE_ROLE_KEY=secret-fixture\n");
    assert.notEqual(commitSha, baseSha);
  } finally {
    removeFixture(root);
  }
});

test("a push failure leaves the validated commit local and never reports publication", async () => {
  const fixture = await runAutoPublicationFixture({
    publishMain: async () => { throw new Error("simulated push failure"); },
  });
  try {
    assert.equal(fixture.result, 1);
    assert.notEqual(execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture.root, encoding: "utf8" }).trim(), fixture.baseSha);
  } finally {
    removeFixture(fixture.root);
  }
});
