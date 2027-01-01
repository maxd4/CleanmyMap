import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import {
  acquireFullValidationLock,
  assertCoverageCandidateIdentity,
  createCandidateFingerprint,
  getCandidateSha,
  getWorktreeCandidateFiles,
  removePathWithRetry,
  writeDevelopmentValidationEvidence,
  writeFullValidationEvidence,
  verifyCiCheckoutCandidate,
} from "./validation-evidence.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { readFullValidationEvidence } from "./run-validation-mode.test-support.mjs";

const candidateSha = "a".repeat(40);

function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-validation-evidence-"));
}

function lockPath(root) {
  return path.join(root, "artifacts", "validation", "full", "running.json");
}

function writeStaleLock(root) {
  fs.mkdirSync(path.dirname(lockPath(root)), { recursive: true });
  fs.writeFileSync(lockPath(root), `${JSON.stringify({
    version: 2,
    executionId: "abandoned-execution",
    pid: Number.MAX_SAFE_INTEGER,
    candidateSha,
    startedAt: "2020-01-01T00:00:00.000Z",
  })}\n`);
}

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

function runConcurrentOwner(root) {
  const moduleUrl = pathToFileURL(path.resolve("scripts/ci/validation-evidence.mjs")).href;
  const source = `
    import { acquireFullValidationLock } from ${JSON.stringify(moduleUrl)};
    process.send("ready");
    await new Promise((resolve) => process.once("message", resolve));
    try {
      const release = acquireFullValidationLock({ repositoryRoot: ${JSON.stringify(root)}, candidateSha: ${JSON.stringify(candidateSha)} });
      process.stdout.write("OWNER\\n");
      await new Promise((resolve) => process.once("message", resolve));
      release();
      process.disconnect();
    } catch (error) {
      process.stderr.write(String(error?.message ?? error));
      process.exitCode = 1;
      process.disconnect();
    }
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", source], {
    cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const ready = new Promise((resolve, reject) => {
    child.once("message", resolve);
    child.once("close", () => reject(new Error(`Worker closed before ready: ${stderr}`)));
    child.once("error", reject);
  });
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, ready, done };
}

test("GitHub checkout evidence binds the requested SHA and Git tree to clean tracked files", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.writeFileSync(path.join(root, "source.txt"), "committed source\n");
    git(root, ["add", "source.txt"]);
    git(root, ["commit", "--quiet", "-m", "CI checkout"]);
    const sha = git(root, ["rev-parse", "HEAD"]);
    const tree = git(root, ["rev-parse", "HEAD^{tree}"]);
    const proof = verifyCiCheckoutCandidate({ repositoryRoot: root, candidateSha: sha, expectedSha: sha });
    assert.equal(proof.verified, true);
    assert.equal(proof.method, "github-actions-checkout-v1");
    assert.equal(proof.candidateSha, sha);
    assert.equal(proof.candidateTreeSha, tree);
    assert.equal(verifyCiCheckoutCandidate({ repositoryRoot: root, candidateSha: sha, expectedSha: "a".repeat(40) }).verified, false);

    fs.appendFileSync(path.join(root, "source.txt"), "changed after checkout\n");
    const dirty = verifyCiCheckoutCandidate({ repositoryRoot: root, candidateSha: sha, expectedSha: sha });
    assert.equal(dirty.verified, false);
    assert.equal(dirty.reason, "CI_CHECKOUT_TRACKED_FILES_CHANGED");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("refuses to recover an existing FULL lock that is still uninitialized", () => {
  const root = makeRoot();
  try {
    fs.mkdirSync(path.dirname(lockPath(root)), { recursive: true });
    fs.writeFileSync(lockPath(root), "");

    assert.throws(
      () => acquireFullValidationLock({ repositoryRoot: root, candidateSha }),
      /vide, partiel ou illisible; récupération automatique refusée/,
    );
    assert.equal(fs.readFileSync(lockPath(root), "utf8"), "");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("atomically reclaims a stale FULL lock so concurrent recovery has one owner", { timeout: 15000 }, async () => {
  const root = makeRoot();
  const workers = [];
  try {
    writeStaleLock(root);
    workers.push(runConcurrentOwner(root), runConcurrentOwner(root));
    await Promise.all(workers.map(({ ready }) => ready));
    for (const { child } of workers) child.send("start");
    // Keep the winner alive until the competing process has refused the lock.
    await Promise.race(workers.map(({ done }) => done));
    for (const { child } of workers) if (child.connected) child.send("release");
    const results = await Promise.all(workers.map(({ done }) => done));

    assert.equal(results.filter((result) => result.code === 0).length, 1);
    assert.equal(results.filter((result) => result.code === 1).length, 1);
    assert.match(
      results.find((result) => result.code === 1)?.stderr ?? "",
      /Un seul FULL|[Rr]écupération concurrente|[Vv]errou FULL existant|Identité du verrou FULL incertaine/,
    );
    assert.equal(fs.existsSync(lockPath(root)), false);
  } finally {
    for (const { child } of workers) if (child.exitCode === null && child.signalCode === null) child.kill();
    removePathWithRetry(root, { recursive: true });
  }
});

test("does not move a live lock substituted before stale-lock recovery", (context) => {
  const root = makeRoot();
  const openSync = fs.openSync;
  try {
    writeStaleLock(root);
    const live = { ...JSON.parse(fs.readFileSync(lockPath(root), "utf8")),
      executionId: "live-execution", pid: process.pid };
    context.mock.method(fs, "openSync", (file, ...args) => {
      if (file === `${lockPath(root)}.reclaiming`) fs.writeFileSync(lockPath(root), JSON.stringify(live));
      return openSync(file, ...args);
    });
    assert.throws(() => acquireFullValidationLock({ repositoryRoot: root, candidateSha }),
      /Identité du verrou FULL incertaine; récupération refusée/);
    assert.deepEqual(JSON.parse(fs.readFileSync(lockPath(root), "utf8")), live);
  } finally {
    context.mock.restoreAll();
    removePathWithRetry(root, { recursive: true });
  }
});

test("uses distinct cryptographic identifiers for sequential FULL lock executions", () => {
  const root = makeRoot();
  try {
    const releaseFirst = acquireFullValidationLock({ repositoryRoot: root, candidateSha });
    const first = JSON.parse(fs.readFileSync(lockPath(root), "utf8"));
    releaseFirst();

    const releaseSecond = acquireFullValidationLock({ repositoryRoot: root, candidateSha });
    const second = JSON.parse(fs.readFileSync(lockPath(root), "utf8"));
    releaseSecond();

    assert.notEqual(first.executionId, second.executionId);
    assert.match(
      second.executionId,
      /^\d+-\d+-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("STAGED candidate fingerprints use the index rather than WORKTREE file lists", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.writeFileSync(path.join(root, "candidate.txt"), "committed\n");
    git(root, ["add", "candidate.txt"]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);

    fs.writeFileSync(path.join(root, "candidate.txt"), "staged\n");
    git(root, ["add", "candidate.txt"]);
    fs.writeFileSync(path.join(root, "worktree-only.txt"), "dirty\n");

    const candidateSha = getCandidateSha(root);
    const stagedFingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: ["candidate.txt"],
      candidateSha,
    });
    const stagedFingerprintWithWorktreeList = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: ["candidate.txt", "worktree-only.txt"],
      candidateSha,
    });

    assert.equal(stagedFingerprintWithWorktreeList, stagedFingerprint);
    fs.writeFileSync(path.join(root, "candidate.txt"), "different worktree content\n");
    assert.equal(
      createCandidateFingerprint({
        repositoryRoot: root,
        candidateScope: "STAGED",
        changedFiles: ["candidate.txt", "worktree-only.txt"],
        candidateSha,
      }),
      stagedFingerprint,
    );
    fs.writeFileSync(path.join(root, "worktree-only.txt"), "changed dirty content\n");
    assert.equal(
      createCandidateFingerprint({
        repositoryRoot: root,
        candidateScope: "STAGED",
        changedFiles: ["candidate.txt", "worktree-only.txt"],
        candidateSha,
      }),
      stagedFingerprint,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("a frozen STAGED candidate ignores files staged after its initial inventory", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.writeFileSync(path.join(root, "assigned.txt"), "baseline\n");
    git(root, ["add", "assigned.txt"]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);

    fs.writeFileSync(path.join(root, "assigned.txt"), "lot candidate\n");
    git(root, ["add", "assigned.txt"]);
    const candidateSha = getCandidateSha(root);
    const candidateFiles = ["assigned.txt"];
    const fingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: candidateFiles,
      candidateSha,
      freezeCandidateFiles: true,
    });

    fs.writeFileSync(path.join(root, "foreign-staged.txt"), "foreign\n");
    git(root, ["add", "foreign-staged.txt"]);
    assert.equal(createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: candidateFiles,
      candidateSha,
      freezeCandidateFiles: true,
    }), fingerprint);

    fs.writeFileSync(path.join(root, "assigned.txt"), "changed candidate\n");
    git(root, ["add", "assigned.txt"]);
    assert.notEqual(createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: candidateFiles,
      candidateSha,
      freezeCandidateFiles: true,
    }), fingerprint);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("STAGED candidate fingerprints change when the indexed blob changes", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.writeFileSync(path.join(root, "candidate.txt"), "committed\n");
    git(root, ["add", "candidate.txt"]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);

    fs.writeFileSync(path.join(root, "candidate.txt"), "first staged blob\n");
    git(root, ["add", "candidate.txt"]);
    const firstFingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      candidateSha: getCandidateSha(root),
    });

    fs.writeFileSync(path.join(root, "candidate.txt"), "second staged blob\n");
    git(root, ["add", "candidate.txt"]);
    fs.writeFileSync(path.join(root, "candidate.txt"), "unrelated WORKTREE content\n");
    const secondFingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      candidateSha: getCandidateSha(root),
    });

    assert.notEqual(secondFingerprint, firstFingerprint);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("STAGED candidate fingerprints ignore a WORKTREE symlink replacing an indexed file", (t) => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.writeFileSync(path.join(root, "candidate.txt"), "committed\n");
    git(root, ["add", "candidate.txt"]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);

    fs.writeFileSync(path.join(root, "candidate.txt"), "staged\n");
    git(root, ["add", "candidate.txt"]);
    const candidateSha = getCandidateSha(root);
    const indexedFingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: ["candidate.txt"],
      candidateSha,
    });
    fs.rmSync(path.join(root, "candidate.txt"));
    const target = path.join(root, "worktree-target.txt");
    fs.writeFileSync(target, "worktree target\n");
    try {
      fs.symlinkSync(target, path.join(root, "candidate.txt"), "file");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }

    const stagedFingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      changedFiles: ["candidate.txt"],
      candidateSha,
    });

    assert.equal(stagedFingerprint, indexedFingerprint);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("STAGED candidate fingerprints read a symlink blob without following its WORKTREE target", (t) => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    fs.writeFileSync(path.join(root, "target.txt"), "target one\n");
    try {
      fs.symlinkSync("target.txt", path.join(root, "candidate-link.txt"), "file");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }
    git(root, ["add", "candidate-link.txt"]);

    const indexedFingerprint = createCandidateFingerprint({
      repositoryRoot: root,
      candidateScope: "STAGED",
      candidateSha: getCandidateSha(root),
    });
    fs.writeFileSync(path.join(root, "target.txt"), "target two\n");

    assert.equal(
      createCandidateFingerprint({
        repositoryRoot: root,
        candidateScope: "STAGED",
        candidateSha: getCandidateSha(root),
      }),
      indexedFingerprint,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("WORKTREE_LIVE candidate fingerprints refuse a symlink path", (t) => {
  const root = makeRoot();
  try {
    const target = path.join(root, "outside.txt");
    fs.writeFileSync(target, "outside\n");
    try {
      fs.symlinkSync(target, path.join(root, "candidate.txt"), "file");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }

    assert.throws(
      () => createCandidateFingerprint({
        repositoryRoot: root,
        candidateScope: "WORKTREE_LIVE",
        changedFiles: ["candidate.txt"],
        candidateSha,
      }),
      /symbolic-link|symlink/i,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("candidate fingerprints reject traversal and absolute WORKTREE paths", () => {
  const root = makeRoot();
  try {
    for (const changedFile of ["../outside.txt", path.resolve(root, "outside.txt")]) {
      assert.throws(
        () => createCandidateFingerprint({
          repositoryRoot: root,
          candidateScope: "WORKTREE_LIVE",
          changedFiles: [changedFile],
          candidateSha,
        }),
        /escapes its validation candidate root/,
      );
    }
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("STAGED candidate fingerprints fail closed when the index cannot be read", () => {
  const root = makeRoot();
  try {
    assert.throws(
      () => createCandidateFingerprint({ repositoryRoot: root, candidateScope: "STAGED" }),
      /STAGED candidate files could not be read/,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("STAGED candidate fingerprints fail closed when an indexed object cannot be read", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    fs.writeFileSync(path.join(root, "candidate.txt"), "staged object\n");
    git(root, ["add", "candidate.txt"]);
    const objectId = git(root, ["ls-files", "--stage", "--", "candidate.txt"]).split(/\s+/)[1];
    fs.rmSync(path.join(root, ".git", "objects", objectId.slice(0, 2), objectId.slice(2)));

    assert.throws(
      () => createCandidateFingerprint({ repositoryRoot: root, candidateScope: "STAGED" }),
      /Unable to read staged candidate path candidate\.txt/,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("exact coverage identity rejects an unreadable Git index instead of treating it as clean", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.mkdirSync(path.join(root, "scripts", "ci"), { recursive: true });
    fs.writeFileSync(path.join(root, "scripts", "ci", "producer.mjs"), "export const producer = true;\n");
    git(root, ["add", "."]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);
    const unreadableIndex = path.join(root, "unreadable-index");
    fs.mkdirSync(unreadableIndex);
    const previousIndex = process.env.GIT_INDEX_FILE;
    process.env.GIT_INDEX_FILE = unreadableIndex;
    try {
      assert.throws(
        () => assertCoverageCandidateIdentity({
          repositoryRoot: root,
          candidateSha: getCandidateSha(root),
          candidateScope: "CI_CANDIDATE",
          scope: "node",
        }),
        /Git worktree candidate inventory failed/,
      );
    } finally {
      if (previousIndex === undefined) delete process.env.GIT_INDEX_FILE;
      else process.env.GIT_INDEX_FILE = previousIndex;
    }
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("exact coverage identity ignores generated reports downloaded by a FULL gate", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.mkdirSync(path.join(root, "scripts", "ci"), { recursive: true });
    fs.writeFileSync(path.join(root, "scripts", "ci", "producer.mjs"), "export const producer = true;\n");
    git(root, ["add", "."]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);
    fs.mkdirSync(path.join(root, "scripts", "coverage"), { recursive: true });
    fs.writeFileSync(path.join(root, "scripts", "coverage", "lcov.info"), "TN:\n");
    const identity = assertCoverageCandidateIdentity({
      repositoryRoot: root,
      candidateSha: getCandidateSha(root),
      candidateScope: "CI_CANDIDATE",
      scope: "node",
    });
    assert.equal(identity.verified, true);
    assert.deepEqual(identity.relevantDirtyFiles, []);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("exact Mobile coverage identity binds mobile sources, workspace dependencies, and shared controls", () => {
  const root = makeRoot();
  try {
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.email", "validation-test.local"]);
    git(root, ["config", "user.name", "Validation Evidence Test"]);
    fs.mkdirSync(path.join(root, "apps", "mobile", "src"), { recursive: true });
    fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
    fs.mkdirSync(path.join(root, "scripts", "ci"), { recursive: true });
    fs.mkdirSync(path.join(root, "scripts", "checks"), { recursive: true });
    fs.writeFileSync(path.join(root, "package.json"), "{}\n");
    fs.writeFileSync(path.join(root, "package-lock.json"), "{}\n");
    fs.writeFileSync(path.join(root, "apps", "mobile", "package.json"), "{}\n");
    fs.writeFileSync(path.join(root, "apps", "mobile", "src", "feature.ts"), "export const feature = true;\n");
    fs.writeFileSync(path.join(root, "apps", "web", "src", "feature.ts"), "export const webFeature = true;\n");
    fs.writeFileSync(path.join(root, "scripts", "ci", "runner.mjs"), "export const runner = true;\n");
    fs.writeFileSync(path.join(root, "scripts", "checks", "coverage-policy.mjs"), "export const policy = true;\n");
    git(root, ["add", "."]);
    git(root, ["commit", "--quiet", "-m", "baseline"]);
    const candidateSha = getCandidateSha(root);

    const identity = assertCoverageCandidateIdentity({
      repositoryRoot: root,
      candidateSha,
      candidateScope: "CI_CANDIDATE",
      scope: "mobile",
    });
    assert.equal(identity.verified, true);
    assert.equal(identity.scope, "mobile");
    assert.match(identity.sourceTreeSha, /^[0-9a-f]{40}$/);

    fs.appendFileSync(path.join(root, "apps", "mobile", "src", "feature.ts"), "export const changed = true;\n");
    assert.throws(
      () => assertCoverageCandidateIdentity({ repositoryRoot: root, candidateSha, candidateScope: "CI_CANDIDATE", scope: "mobile" }),
      /dirty relevant files: apps\/mobile\/src\/feature\.ts/,
    );
    fs.writeFileSync(path.join(root, "apps", "mobile", "src", "feature.ts"), "export const feature = true;\n");

    fs.appendFileSync(path.join(root, "package-lock.json"), " ");
    assert.throws(
      () => assertCoverageCandidateIdentity({ repositoryRoot: root, candidateSha, candidateScope: "CI_CANDIDATE", scope: "mobile" }),
      /dirty relevant files: package-lock\.json/,
    );
    fs.writeFileSync(path.join(root, "package-lock.json"), "{}\n");

    fs.appendFileSync(path.join(root, "scripts", "checks", "coverage-policy.mjs"), "export const changed = true;\n");
    assert.throws(
      () => assertCoverageCandidateIdentity({ repositoryRoot: root, candidateSha, candidateScope: "CI_CANDIDATE", scope: "mobile" }),
      /dirty relevant files: scripts\/checks\/coverage-policy\.mjs/,
    );
    fs.writeFileSync(path.join(root, "scripts", "checks", "coverage-policy.mjs"), "export const policy = true;\n");

    fs.appendFileSync(path.join(root, "apps", "web", "src", "feature.ts"), "export const changed = true;\n");
    assert.equal(assertCoverageCandidateIdentity({ repositoryRoot: root, candidateSha, candidateScope: "CI_CANDIDATE", scope: "mobile" }).verified, true);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("worktree inventory excludes only the generated workspace dependency symlinks", () => {
  const root = makeRoot();
  try {
    const dependencyRoot = path.join(root, ".generated-mobile-dependencies");
    fs.mkdirSync(path.dirname(path.join(root, "apps", "mobile", "node_modules")), { recursive: true });
    fs.mkdirSync(dependencyRoot);
    fs.symlinkSync(dependencyRoot, path.join(root, "apps", "mobile", "node_modules"), "junction");
    const files = getWorktreeCandidateFiles(root, {
      readGitLinesFn: (_repositoryRoot, args) => args[0] === "ls-files"
        ? ["apps/mobile/node_modules", "scripts/ci/validation-evidence.mjs"]
        : [],
    });
    assert.deepEqual(files, ["scripts/ci/validation-evidence.mjs"]);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("exact coverage identity rejects a single failed Git inventory command", () => {
  const root = makeRoot();
  try {
    const calls = [];
    assert.throws(
      () => getWorktreeCandidateFiles(root, {
        strict: true,
        readGitLinesFn: (_repositoryRoot, args) => {
          calls.push(args);
          if (args[0] === "ls-files") throw new Error("simulated untracked inventory failure");
          return [];
        },
      }),
      /Git worktree candidate inventory failed while reading untracked files/,
    );
    assert.deepEqual(calls.map((args) => args[0]), ["diff", "diff", "ls-files"]);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("FULL evidence stores short and truncated diagnostics under the total bound and redacts secrets and email", () => {
  const root = makeRoot();
  const secret = "validation-secret-sentinel";
  const fingerprint = "b".repeat(64);
  try {
    writeFullValidationEvidence({
      repositoryRoot: root,
      candidateSha,
      completionSha: candidateSha,
      completionFingerprint: fingerprint,
      candidateFingerprint: fingerprint,
      plan: { mode: "FULL", candidateScope: "WORKTREE" },
      controls: [{
        id: "security-check",
        category: "security",
        candidateScope: "WORKTREE",
        configurationFingerprint: fingerprint,
        state: "FAIL",
        durationSeconds: 1.25,
        failureKind: "CONTROL_FAILURE",
        diagnostic: `api_key=${secret}\ncontact=private@example.invalid ${"x".repeat(5_000)}`,
      }, {
        id: "short-check",
        category: "security",
        candidateScope: "WORKTREE",
        configurationFingerprint: fingerprint,
        state: "FAIL",
        durationSeconds: 0.1,
        failureKind: "ENVIRONMENT_FAILURE",
        diagnostic: `api_key=${secret}\ncontact=private@example.invalid`,
      }],
      failed: ["security-check"],
      verdict: "FAIL",
    });
    const evidence = readFullValidationEvidence(root, candidateSha);
    assert.equal(evidence.releaseReady, false);
    assert.equal(evidence.controls[0].state, "FAIL");
    assert.equal(evidence.controls[0].configurationFingerprint, fingerprint);
    assert.equal(evidence.controls[0].diagnostic.includes(secret), false);
    assert.ok(evidence.controls[0].diagnostic.length <= 4_000);
    assert.equal(evidence.controls[0].diagnostic.includes("private@example.invalid"), false);
    assert.match(evidence.controls[0].diagnostic, /…\[TRUNCATED\]$/);
    assert.ok(evidence.controls[1].diagnostic.length <= 4_000);
    assert.doesNotMatch(evidence.controls[1].diagnostic, /validation-secret-sentinel|private@example\.invalid|TRUNCATED/);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEVELOPMENT evidence bounds short and truncated diagnostics and redacts secrets and email", () => {
  const root = makeRoot();
  const secret = "development-secret-sentinel";
  const fingerprint = "c".repeat(64);
  try {
    writeDevelopmentValidationEvidence({
      repositoryRoot: root,
      candidateFingerprint: fingerprint,
      entries: new Map([
        ["short", { checkId: "short", verdict: "FAIL", diagnostic: `api_key=${secret} private@example.invalid` }],
        ["long", { checkId: "long", verdict: "FAIL", diagnostic: `password=${secret}\nprivate@example.invalid ${"x".repeat(5_000)}` }],
      ]),
    });
    const evidence = JSON.parse(fs.readFileSync(
      path.join(root, "artifacts", "validation", "mode-evidence", `${fingerprint}.json`),
      "utf8",
    ));
    const short = evidence.entries.short.diagnostic;
    const long = evidence.entries.long.diagnostic;
    assert.ok(short.length <= 4_000);
    assert.ok(long.length <= 4_000);
    assert.doesNotMatch(short, /development-secret-sentinel|private@example\.invalid/);
    assert.doesNotMatch(long, /development-secret-sentinel|private@example\.invalid/);
    assert.doesNotMatch(short, /TRUNCATED/);
    assert.match(long, /…\[TRUNCATED\]$/);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});
