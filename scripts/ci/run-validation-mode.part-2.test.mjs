import { test } from "node:test";
import {
  assert, captureWorktreeCandidate,
  classifyValidationResult, commitFixture,
  delay, execFileSync,
  fs, initializeGitFixture,
  makeCandidateRevalidationError, makeRepository,
  os, path,
  publicationFixture, publicationProof,
  publicationRuntime, removeFixture,
  runAutoPublicationFixture, runChecksWithScheduler,
  runCommandWithTimeout, runValidationMode,
  waitForExit, writeCandidatePatch,
} from "./run-validation-mode.test-support.mjs";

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
      runCheck: async (check, _remainingSeconds, _repositoryRoot, callbacks) => {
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

test("publishes from origin/main when Production Vercel lags", async () => {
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
      const committed = commitFixture(options);
      const advanced = execFileSync(
        "git",
        [
          "-c", "user.name=fixture",
          "-c", "user.email=fixture@cleanmymap.local",
          "commit-tree",
          `${committed.commitSha}^{tree}`,
          "-p", committed.commitSha,
          "-m", "concurrent remote",
        ],
        { cwd: options.repositoryRoot, encoding: "utf8" },
      ).trim();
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

test("DEPLOY pins the validated commit and rejects substitution", async () => {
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

test("revalidates a candidate after a concurrent disjoint parent commit", async () => {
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
      return commitFixture(options);
    },
    publishMain: async ({ expectedCandidateSha, expectedRemoteSha }) => {
      publishedParents.push(expectedRemoteSha);
      return expectedCandidateSha;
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

test("auto-publishes only after all DEPLOY checks pass", async () => {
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

test("orders validation, commit, gates, and publication", async () => {
  const events = [];
  const fixture = await runAutoPublicationFixture({
    runCheck: async () => { events.push("candidate-validation"); return { status: "PASS", exitCode: 0 }; },
    commitCandidate: async (options) => { events.push("commit"); return commitFixture(options); },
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
    const deploymentOptions = {
      mode: "DEPLOY",
      autoPublish: true,
      candidateFiles: ["apps/web/src/page.tsx"],
      candidatePatchFile: patchPath,
      deploymentReferenceSha: baseSha,
      deploymentProofPath: proofPath,
    };
    const result = await runValidationMode(deploymentOptions, publicationRuntime(root, {
      runCheck: async () => ({ status: "PASS" }),
    }));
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

test("push failure keeps the validated commit local", async () => {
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
