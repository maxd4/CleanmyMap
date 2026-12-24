import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { CANDIDATE_FAMILIES, createCandidateMaterialization } from "./candidate-lifecycle.mjs";
import {
  assertNotLocalProductionDeployment,
  buildPlaywrightBoundedOutputs,
  dependencyManifestsMatch,
  installCandidateSignalHandlers,
  isPlaywrightDiscovery,
} from "./run-dynamic-candidate-check.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const RUNNER_PATH = join(REPO_ROOT, "scripts", "ci", "run-dynamic-candidate-check.mjs");
const VALIDATION_EVIDENCE_URL = pathToFileURL(join(REPO_ROOT, "scripts", "ci", "validation-evidence.mjs")).href;

test("invalid candidate CLI options fail before materialization", () => {
  for (const [argumentsList, diagnostic] of [
    [["--ref=HEAD", "--command=", "--dependency-mode=reuse"], /--command must not be empty/],
    [["--ref=HEAD", "--command=node", "--dependency-mode=invalid"], /--dependency-mode must be one of/],
    [["--command=node", "--dependency-mode=reuse"], /--ref, --command and --dependency-mode are required/],
  ]) {
    const result = spawnSync(process.execPath, [RUNNER_PATH, ...argumentsList], { encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, diagnostic);
    assert.match(result.stderr, /Usage:/);
    assert.doesNotMatch(result.stdout, /MATERIALIZATION_SECONDS/);
  }
});

test("production deployment cannot upload a local candidate", () => {
  assert.throws(
    () => assertNotLocalProductionDeployment("vercel", ["deploy", "--prod", "--skip-domain", "--yes"]),
    /VERCEL_PRODUCTION_DEPLOY_REQUIRES_PUBLISHED_GIT_SHA/,
  );
  assert.throws(
    () => assertNotLocalProductionDeployment("vercel", ["deploy", "--target=production"]),
    /VERCEL_PRODUCTION_DEPLOY_REQUIRES_PUBLISHED_GIT_SHA/,
  );
  assert.equal(assertNotLocalProductionDeployment("vercel", ["deploy", "--target=preview"]), true);
});

test("Playwright result and HTML report paths are bound to the temporary candidate root", () => {
  const root = join(tmpdir(), "candidate-run");
  const outputs = buildPlaywrightBoundedOutputs("playwright", ["test", "--output=old-results", "--reporter=html"], root);
  assert.equal(outputs.commandArguments.includes("--output=old-results"), false);
  assert.equal(outputs.commandArguments.at(-2), "--output");
  assert.equal(outputs.commandArguments.at(-1), join(root, "outputs", "playwright-results"));
  assert.equal(outputs.htmlOutputDirectory, join(root, "outputs", "playwright-html-report"));
  assert.deepEqual(buildPlaywrightBoundedOutputs("node", ["scripts/check.mjs"], root), {
    commandArguments: ["scripts/check.mjs"],
    htmlOutputDirectory: null,
  });
  assert.equal(isPlaywrightDiscovery("playwright", ["test", "--list"]), true);
  assert.equal(isPlaywrightDiscovery("playwright", ["test", "--project=chromium"]), false);
});

test("dependency reuse requires matching package and runtime contracts", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dependency-contract-"));
  const candidate = join(root, "candidate");
  const canonical = join(root, "canonical");
  mkdirSync(candidate);
  mkdirSync(canonical);
  try {
    writeFileSync(join(candidate, "package.json"), '{"name":"fixture"}\n');
    writeFileSync(join(canonical, "package.json"), '{"name":"fixture"}\n');
    writeFileSync(join(candidate, ".nvmrc"), "22.1.0\n");
    writeFileSync(join(canonical, ".nvmrc"), "20.1.0\n");
    assert.equal(dependencyManifestsMatch(candidate, canonical), false);
    writeFileSync(join(canonical, ".nvmrc"), "22.1.0\n");
    assert.equal(dependencyManifestsMatch(candidate, canonical), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function git(root, args) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return execFileSync("git", args, { cwd: root, env, encoding: "utf8" }).trim();
}

function uniqueWorktreeDestination(prefix) {
  const parent = mkdtempSync(join(tmpdir(), `${prefix}-`));
  return { parent, path: join(parent, "checkout"), createdByTest: false };
}

function addFixtureWorktree(root, destination) {
  git(root, ["worktree", "add", "--detach", destination.path, "HEAD"]);
  destination.createdByTest = true;
}

function cleanupFixtureWorktree(root, destination) {
  if (!destination) return;
  if (destination.createdByTest) {
    git(root, ["worktree", "remove", "--force", "--", destination.path]);
    destination.createdByTest = false;
  }
  if (!existsSync(destination.path)) rmSync(destination.parent, { recursive: true, force: true });
}

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dynamic-candidate-"));
  const checkerPath = join(root, "scripts", "checks", "dynamic-check.mjs");
  mkdirSync(join(root, "scripts", "checks"), { recursive: true });
  mkdirSync(join(root, "apps", "web", "src"), { recursive: true });
  mkdirSync(join(root, "apps", "mobile"), { recursive: true });
  mkdirSync(join(root, "fixture-dependency"), { recursive: true });
  writeFileSync(join(root, "apps", "web", "src", "candidate.ts"), "export const candidate = true;\n");
  writeFileSync(join(root, "package.json"), '{"name":"dynamic-fixture","private":true,"dependencies":{"fixture-dependency":"file:fixture-dependency"}}\n');
  writeFileSync(join(root, "package-lock.json"), '{"name":"dynamic-fixture","lockfileVersion":3,"requires":true,"packages":{"":{"name":"dynamic-fixture","dependencies":{"fixture-dependency":"file:fixture-dependency"}},"node_modules/fixture-dependency":{"resolved":"fixture-dependency","link":true},"fixture-dependency":{"name":"fixture-dependency","version":"1.0.0"}}}\n');
  writeFileSync(join(root, "apps", "web", "package.json"), '{"name":"dynamic-web","private":true}\n');
  writeFileSync(join(root, "apps", "mobile", "package.json"), '{"name":"dynamic-mobile","private":true}\n');
  writeFileSync(join(root, ".gitignore"), "node_modules\n.next\n");
  writeFileSync(join(root, "fixture-dependency", "package.json"), '{"name":"fixture-dependency","version":"1.0.0"}\n');
  writeFileSync(
    checkerPath,
    [
      'import { existsSync } from "node:fs";',
      'import { execFileSync } from "node:child_process";',
      'if (existsSync("foreign-worktree.ts")) process.exit(11);',
      'if (!existsSync("apps/web/src/candidate.ts")) process.exit(13);',
      'if (existsSync("apps/web/src/foreign-invalid.test.ts")) process.exit(14);',
      'if (existsSync("artifacts/foreign/package-lock.json")) process.exit(15);',
      'const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], { encoding: "utf8" }).trim();',
      'if (gitDir !== ".git" && !gitDir.replaceAll("\\\\", "/").endsWith("/.git")) process.exit(12);',
      'console.log("dynamic candidate passed");',
    ].join("\n") + "\n",
  );
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.email", "codex.invalid"]);
  git(root, ["config", "user.name", "Dynamic Candidate Test"]);
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "candidate dynamic checker"]);
  mkdirSync(join(root, "node_modules", "eslint"), { recursive: true });
  writeFileSync(join(root, "node_modules", "eslint", "package.json"), '{"name":"eslint","version":"fixture"}\n');
  mkdirSync(join(root, "apps", "web", "node_modules", "workspace-only"), { recursive: true });
  writeFileSync(join(root, "apps", "web", "node_modules", "workspace-only", "package.json"), '{"name":"workspace-only","version":"fixture"}\n');
  mkdirSync(join(root, "apps", "mobile", "node_modules", "mobile-only"), { recursive: true });
  writeFileSync(join(root, "apps", "mobile", "node_modules", "mobile-only", "package.json"), '{"name":"mobile-only","version":"fixture"}\n');
  return root;
}

function runRunner(root, ref, command, args = [], dependencyMode = "reuse") {
  return spawnSync(
    process.execPath,
    [RUNNER_PATH, "--ref=" + ref, "--command=" + command, "--dependency-mode=" + dependencyMode, "--", ...args],
    {
      cwd: root,
      env: Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"].includes(name)),
      ),
      encoding: "utf8",
      windowsHide: true,
    },
  );
}

test("executes a committed tree without seeing dirty worktree files", () => {
  const root = createFixture();
  try {
    writeFileSync(join(root, "foreign-worktree.ts"), "const invalid = true;\n");
    writeFileSync(join(root, "apps", "web", "src", "foreign-invalid.test.ts"), "this is not valid TypeScript\n");
    mkdirSync(join(root, "artifacts", "foreign"), { recursive: true });
    writeFileSync(join(root, "artifacts", "foreign", "package-lock.json"), "{\"foreign\":true}\n");
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = runRunner(root, ref, "node", [
      "-e",
      `const path=require('node:path'); const root=process.env.CMM_DYNAMIC_CANDIDATE_ROOT; const entries=process.env.PATH.split(path.delimiter); if(!entries.includes(path.join(root,'node_modules','.bin')) || !entries.includes(path.join(root,'apps','web','node_modules','.bin')) || !entries.includes(path.join(root,'apps','mobile','node_modules','.bin'))) process.exit(31); require('./scripts/checks/dynamic-check.mjs');`,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(root, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the candidate command retains its exact identity for publication evidence", () => {
  const root = createFixture();
  try {
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = runRunner(root, ref, "node", ["-e", `
      const { execFileSync } = require('node:child_process');
      const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      if (head !== ${JSON.stringify(ref)} || process.env.CMM_DYNAMIC_CANDIDATE_SHA !== head
        || process.env.CMM_DYNAMIC_CANDIDATE_ROOT !== process.cwd()
        || process.env.CMM_CANONICAL_REPO_ROOT !== ${JSON.stringify(root)}
        || process.env.CMM_VALIDATION_SCOPE !== 'DYNAMIC_CANDIDATE') process.exit(32);
    `]);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("forwards a candidate failure", () => {
  const root = createFixture();
  try {
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = runRunner(root, ref, "node", ["-e", "process.exitCode = 7"]);
    assert.equal(result.status, 7, result.stderr);
    assert.equal(existsSync(join(root, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("stops an active child before candidate cleanup when an interruption arrives", async () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dynamic-interrupt-"));
  const materialization = createCandidateMaterialization({ repositoryRoot: root, family: CANDIDATE_FAMILIES.PREPUSH, key: "0123456789abcdef0123456789abcdef01234567", purpose: "interrupt-test" });
  const signalSource = new EventEmitter();
  const child = new EventEmitter();
  child.pid = 123;
  const control = { child, requestedSignal: null };
  let candidatePresentWhenStopped = false;
  const detach = installCandidateSignalHandlers(control, {
    signalSource,
    stop: () => {
      candidatePresentWhenStopped = existsSync(materialization.materializedRoot);
      setImmediate(() => child.emit("close", null, "SIGTERM"));
    },
  });
  try {
    const closed = new Promise((resolve) => child.once("close", resolve));
    signalSource.emit("SIGTERM");
    await closed;
    assert.equal(control.requestedSignal, "SIGTERM");
    assert.equal(candidatePresentWhenStopped, true);
    assert.equal(existsSync(materialization.materializedRoot), true);
    materialization.cleanup();
    assert.equal(existsSync(materialization.materializedRoot), false);
  } finally { detach(); rmSync(root, { recursive: true, force: true }); }
});

test("materializes the requested SHA even when canonical HEAD has advanced", () => {
  const root = createFixture();
  try {
    const candidateSha = git(root, ["rev-parse", "HEAD"]);
    writeFileSync(join(root, "new-head.ts"), "export const newer = true;\n");
    git(root, ["add", "new-head.ts"]);
    git(root, ["commit", "--quiet", "-m", "advance canonical HEAD"]);
    const canonicalSha = git(root, ["rev-parse", "HEAD"]);
    assert.notEqual(canonicalSha, candidateSha);
    const result = runRunner(root, candidateSha, "node", [
      "-e",
      `const {execFileSync}=require('node:child_process'); const {existsSync}=require('node:fs'); const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(); if(head!==process.env.CMM_DYNAMIC_CANDIDATE_SHA || existsSync('new-head.ts')) process.exit(21); import(${JSON.stringify(VALIDATION_EVIDENCE_URL)}).then(({verifyDynamicCandidateMaterialization})=>{ const proof=verifyDynamicCandidateMaterialization({repositoryRoot:process.env.CMM_CANONICAL_REPO_ROOT,candidateRoot:process.env.CMM_DYNAMIC_CANDIDATE_ROOT,candidateSha:head}); if(!proof.verified) { console.error(proof.reason); process.exit(22); } });`,
    ]);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("materialization verification rejects a modified candidate tree", () => {
  const root = createFixture();
  try {
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = runRunner(root, ref, "node", [
      "-e",
      `const {writeFileSync}=require('node:fs'); writeFileSync('apps/web/src/candidate.ts','tampered\\n'); import(${JSON.stringify(VALIDATION_EVIDENCE_URL)}).then(({verifyDynamicCandidateMaterialization})=>{const result=verifyDynamicCandidateMaterialization({repositoryRoot:process.env.CMM_CANONICAL_REPO_ROOT,candidateRoot:process.env.CMM_DYNAMIC_CANDIDATE_ROOT,candidateSha:process.env.CMM_DYNAMIC_CANDIDATE_SHA}); if(result.verified) process.exit(23);});`,
    ]);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("requires an explicit dependency mode", () => {
  const root = createFixture();
  try {
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = spawnSync(process.execPath, [RUNNER_PATH, "--ref=" + ref, "--command=node", "--", "-e", ""], {
      cwd: root,
      env: Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"].includes(name)),
      ),
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(result.status, 2, result.stderr + result.stdout);
    assert.match(result.stderr, /--dependency-mode/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resolves npm packages from the canonical checkout for a linked worktree", () => {
  const root = createFixture();
  const destination = uniqueWorktreeDestination("cleanmymap-dynamic-dependency-linked-worktree");
  const linked = destination.path;
  try {
    addFixtureWorktree(root, destination);
    assert.equal(existsSync(join(linked, "node_modules")), false);
    const ref = git(linked, ["rev-parse", "HEAD"]);
    const result = runRunner(linked, ref, "node", ["-e", [
      "const { existsSync, lstatSync } = require('node:fs');",
      "const resolve = (name, from) => require.resolve(name + '/package.json', { paths: [from] });",
      "if (!lstatSync('node_modules').isSymbolicLink()) process.exit(21);",
      "if (!lstatSync('apps/web/node_modules').isSymbolicLink()) process.exit(22);",
      "if (!lstatSync('apps/mobile/node_modules').isSymbolicLink()) process.exit(23);",
      "if (!lstatSync('apps/web/node_modules/workspace-only').isSymbolicLink()) process.exit(24);",
      "if (!lstatSync('apps/mobile/node_modules/mobile-only').isSymbolicLink()) process.exit(25);",
      "if (!existsSync('apps/web/node_modules/workspace-only/package.json')) process.exit(26);",
      "if (!existsSync('apps/mobile/node_modules/mobile-only/package.json')) process.exit(27);",
      "console.log(resolve('eslint', '.'));",
      "console.log(resolve('workspace-only', 'apps/web'));",
      "console.log(resolve('mobile-only', 'apps/mobile'));",
    ].join(" ")]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /node_modules[\\/]eslint[\\/]package\.json/);
    assert.match(result.stdout, /workspace-only[\\/]package\.json/);
    assert.match(result.stdout, /mobile-only[\\/]package\.json/);
    assert.equal(existsSync(join(root, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    cleanupFixtureWorktree(root, destination);
    rmSync(root, { recursive: true, force: true });
  }
});

test("cleans the candidate after materialization fails", () => {
  const root = createFixture();
  try {
    const result = runRunner(root, "missing-candidate-ref", "node");
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(root, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cleans an isolated dependency candidate when npm ci fails", () => {
  const root = createFixture();
  const destination = uniqueWorktreeDestination("cleanmymap-dynamic-dependency-failure-worktree");
  const linked = destination.path;
  try {
    addFixtureWorktree(root, destination);
    writeFileSync(join(linked, "package.json"), '{"name":"dynamic-fixture","private":true,"dependencies":{"package-that-does-not-exist-cleanmymap":"0.0.0"}}\n');
    writeFileSync(join(linked, "package-lock.json"), '{"name":"dynamic-fixture","lockfileVersion":3,"requires":true,"packages":{"":{"name":"dynamic-fixture","dependencies":{"package-that-does-not-exist-cleanmymap":"0.0.0"}}}}\n');
    git(linked, ["add", "package.json", "package-lock.json"]);
    git(linked, ["commit", "--quiet", "-m", "incompatible dependency graph"]);
    const ref = git(linked, ["rev-parse", "HEAD"]);
    const result = runRunner(linked, ref, "node", ["-e", "process.exitCode = 0"], "isolated");
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(linked, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    cleanupFixtureWorktree(root, destination);
    rmSync(root, { recursive: true, force: true });
  }
});

test("isolated mode runs npm ci inside the candidate without canonical node_modules links", () => {
  const root = createFixture();
  const destination = uniqueWorktreeDestination("cleanmymap-dynamic-isolated-worktree");
  const linked = destination.path;
  try {
    addFixtureWorktree(root, destination);
    const ref = git(linked, ["rev-parse", "HEAD"]);
    const canonicalRootNodeModules = JSON.stringify(join(root, "node_modules"));
    const canonicalWebNodeModules = JSON.stringify(join(root, "apps", "web", "node_modules"));
    const canonicalMobileNodeModules = JSON.stringify(join(root, "apps", "mobile", "node_modules"));
    const result = runRunner(linked, ref, "node", ["-e", [
      "const { existsSync, lstatSync, realpathSync } = require('node:fs');",
      "const { resolve } = require('node:path');",
      `const canonical = [${canonicalRootNodeModules}, ${canonicalWebNodeModules}, ${canonicalMobileNodeModules}].map((entry) => realpathSync(entry));`,
      "const candidateNodeModules = resolve('node_modules');",
      "if (lstatSync('node_modules').isSymbolicLink()) process.exit(31);",
      "if (canonical.includes(realpathSync('node_modules'))) process.exit(32);",
      "for (const workspace of ['apps/web/node_modules', 'apps/mobile/node_modules']) {",
      "  if (existsSync(workspace) && (lstatSync(workspace).isSymbolicLink() || canonical.includes(realpathSync(workspace)))) process.exit(33);",
      "}",
      "if (!existsSync('node_modules/.package-lock.json')) process.exit(34);",
      "if (!existsSync('node_modules/fixture-dependency/package.json')) process.exit(36);",
      "if (realpathSync('node_modules') !== candidateNodeModules) process.exit(35);",
      "console.log('isolated candidate dependencies passed');",
    ].join(" ")], "isolated");
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /isolated candidate dependencies passed/);
    assert.equal(existsSync(join(linked, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    cleanupFixtureWorktree(root, destination);
    rmSync(root, { recursive: true, force: true });
  }
});

test("isolated mode cleans the candidate after the build command fails", () => {
  const root = createFixture();
  const destination = uniqueWorktreeDestination("cleanmymap-dynamic-isolated-build-failure-worktree");
  const linked = destination.path;
  try {
    addFixtureWorktree(root, destination);
    const ref = git(linked, ["rev-parse", "HEAD"]);
    const result = runRunner(linked, ref, "node", ["-e", "process.exitCode = 17"], "isolated");
    assert.equal(result.status, 17, result.stderr + result.stdout);
    assert.equal(existsSync(join(linked, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    cleanupFixtureWorktree(root, destination);
    rmSync(root, { recursive: true, force: true });
  }
});

test("reports a missing dynamic tool as HOST_ENVIRONMENT", () => {
  const root = createFixture();
  try {
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = runRunner(root, ref, "cleanmymap-tool-that-does-not-exist");
    const output = (result.stdout || "") + (result.stderr || "");
    assert.equal(result.status, 127, output);
    assert.match(output, /HOST_ENVIRONMENT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resolves shared Git objects when the source is a linked worktree", () => {
  const root = createFixture();
  const destination = uniqueWorktreeDestination("cleanmymap-dynamic-linked-worktree");
  const linked = destination.path;
  try {
    addFixtureWorktree(root, destination);
    const ref = git(root, ["rev-parse", "HEAD"]);
    const result = runRunner(linked, ref, "node", ["scripts/checks/dynamic-check.mjs"]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
  } finally {
    cleanupFixtureWorktree(root, destination);
    rmSync(root, { recursive: true, force: true });
  }
});

test("allocates different destinations for concurrent linked-worktree fixtures", async () => {
  const root = createFixture();
  const destinations = await Promise.all([
    Promise.resolve().then(() => uniqueWorktreeDestination("cleanmymap-dynamic-concurrent-a")),
    Promise.resolve().then(() => uniqueWorktreeDestination("cleanmymap-dynamic-concurrent-b")),
  ]);
  try {
    assert.notEqual(destinations[0].path, destinations[1].path);
    addFixtureWorktree(root, destinations[0]);
    addFixtureWorktree(root, destinations[1]);
    const listed = git(root, ["worktree", "list", "--porcelain"]);
    const normalizedWorktrees = listed.replaceAll("\\", "/");
    assert.ok(normalizedWorktrees.includes(destinations[0].path.replaceAll("\\", "/")), listed);
    assert.ok(normalizedWorktrees.includes(destinations[1].path.replaceAll("\\", "/")), listed);
  } finally {
    cleanupFixtureWorktree(root, destinations[1]);
    cleanupFixtureWorktree(root, destinations[0]);
    rmSync(root, { recursive: true, force: true });
  }
});

test("preserves a pre-existing destination when adding a linked worktree fails", () => {
  const root = createFixture();
  const parent = mkdtempSync(join(tmpdir(), "cleanmymap-dynamic-preexisting-worktree-"));
  const destination = { parent, path: join(parent, "checkout"), createdByTest: false };
  mkdirSync(destination.path);
  const sentinel = join(destination.path, "owned-by-caller.txt");
  writeFileSync(sentinel, "preserve this path\n");
  try {
    assert.throws(() => addFixtureWorktree(root, destination));
    cleanupFixtureWorktree(root, destination);
    assert.equal(existsSync(sentinel), true);
    assert.equal(readFileSync(sentinel, "utf8"), "preserve this path\n");
  } finally {
    rmSync(parent, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
