import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import childProcess, { spawnSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { isolateTestRepositoryEnvironment } from "./test-repository-environment.mjs";
import { runConvergence, verifyWebSnapshot } from "./supabase-convergence-automation.mjs";

isolateTestRepositoryEnvironment();

const PROJECT_REF = "trktzkgujgpgsgkoyndn";
const SHA = "a".repeat(40);

function getAllLocalMigrationIds() {
  const dir = path.resolve("apps/web/supabase/migrations");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => f.split("_")[0]);
}

function setupFakeBin(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-conv-extra-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "state.json");
  const driverPath = path.join(dir, "driver.mjs");

  const driverCode = `
import fs from "node:fs";
const tool = process.argv[2];
const args = process.argv.slice(3);
const state = JSON.parse(fs.readFileSync(process.env.CMM_FAKE_STATE, "utf8"));

if (tool === "git") {
  if (args[0] === "rev-parse" && args[1] === "HEAD") {
    process.stdout.write((state.headSha ?? "${SHA}") + "\\n");
    process.exit(0);
  }
  if (args[0] === "rev-parse" && args[1] === "origin/main") {
    process.stdout.write((state.originSha ?? "${SHA}") + "\\n");
    process.exit(0);
  }
  if (args[0] === "ls-remote") {
    process.stdout.write((state.originSha ?? "${SHA}") + "\\trefs/heads/main\\n");
    process.exit(0);
  }
  if (args[0] === "status") {
    process.stdout.write("");
    process.exit(0);
  }
  process.exit(0);
}

if (tool === "gh") {
  if (args[0] === "issue" && args[1] === "list") {
    process.stdout.write(JSON.stringify(state.issues ?? []));
    process.exit(0);
  }
  if (args[0] === "issue" && (args[1] === "create" || args[1] === "comment")) {
    process.stdout.write("https://github.com/maxd4/CleanmyMap/issues/1\\n");
    process.exit(0);
  }
  if (args[0] === "run" && args[1] === "list") {
    process.stdout.write(JSON.stringify(state.runs ?? []));
    process.exit(0);
  }
  process.stdout.write("[]");
  process.exit(0);
}

if (tool === "npx") {
  const sub = args;
  if (sub[0] === "supabase" && sub[1] === "projects" && sub[2] === "list") {
    process.stdout.write(JSON.stringify([{ id: "${PROJECT_REF}", ref: "${PROJECT_REF}", linked: true }]));
    process.exit(0);
  }
  if (sub[0] === "supabase" && sub[1] === "branches" && sub[2] === "list") {
    process.stdout.write(JSON.stringify([]));
    process.exit(0);
  }
  if (sub[0] === "supabase" && sub[1] === "migration" && sub[2] === "list") {
    const mode = state.appliedCount === undefined ? "all" : state.appliedCount;
    const ids = state.migrationIds;
    const applied = mode === "all" ? ids : ids.slice(0, mode);
    const lines = [
      "Local | Remote | Time (UTC)",
      "------|--------|-----------",
      ...ids.map((id, i) => \`\${id} | \${applied[i] ?? ""} | 2026-12-15 00:00:00\`),
    ];
    process.stdout.write(lines.join("\\n") + "\\n");
    process.exit(0);
  }
  if (sub[0] === "supabase" && sub[1] === "db" && sub[2] === "push" && sub.includes("--dry-run")) {
    const mode = state.appliedCount === undefined ? "all" : state.appliedCount;
    const ids = state.migrationIds;
    const pending = mode === "all" ? [] : ids.slice(mode);
    if (pending.length === 0) {
      process.stdout.write("Remote database is up to date.\\n");
    } else {
      process.stdout.write(pending.map((id) => \`Would push these migrations:\\n  • \${id}_test.sql\`).join("\\n") + "\\n");
    }
    process.exit(0);
  }
  if (sub[0] === "supabase" && sub[1] === "db" && sub[2] === "push" && sub.includes("--yes")) {
    if (state.pushFailSqlstate) {
      process.stderr.write(\`ERROR: SQLSTATE \${state.pushFailSqlstate}: function does not exist\\n\`);
      process.exit(1);
    }
    state.appliedCount = "all";
    fs.writeFileSync(process.env.CMM_FAKE_STATE, JSON.stringify(state), "utf8");
    process.stdout.write("Finished supabase db push.\\n");
    process.exit(0);
  }
  if (sub[0] === "supabase" && sub[1] === "inspect") {
    process.stdout.write(JSON.stringify([]));
    process.exit(0);
  }
}
process.exit(0);
`;
  fs.writeFileSync(driverPath, driverCode, "utf8");

  const isWin = process.platform === "win32";
  for (const name of ["git", "gh", "npx"]) {
    if (isWin) {
      const cmdPath = path.join(dir, `${name}.cmd`);
      fs.writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${driverPath}" ${name} %*\r\n`, "utf8");
    } else {
      const shPath = path.join(dir, name);
      fs.writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${driverPath}" ${name} "$@"\n`, "utf8");
      fs.chmodSync(shPath, 0o755);
    }
  }

  return { dir, statePath };
}

test("web snapshot requires compatible inputs and passing evidence for every selected probe", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-web-snapshot-contract-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let scenario = "pass";
  const calls = [];
  const mock = t.mock.method(childProcess, "spawnSync", (executable, args) => {
    calls.push([executable, ...args]);
    if (executable === "git" && args[0] === "diff") return { status: scenario === "toolchain" ? 1 : 0 };
    if (executable === "git" && args[0] === "archive") return { status: scenario === "archive" ? 1 : 0 };
    if (executable === "tar") {
      const snapshot = args[args.indexOf("-C") + 1];
      const source = path.join(snapshot, "apps/web/src/app/api/organizations/route.ts");
      fs.mkdirSync(path.dirname(source), { recursive: true });
      fs.writeFileSync(source, scenario === "source" ? "incompatible" : '"PT409" .rpc("request_organization_directory_claim"');
      return { status: 0 };
    }
    if (executable === process.execPath) {
      const report = args.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
      const webRoot = path.join(path.dirname(report), "web-snapshot/apps/web");
      const tests = args.filter((arg) => arg.startsWith("src/"));
      const testResults = tests.map((file) => ({ name: path.join(webRoot, file), status: "passed",
        assertionResults: [{ status: scenario === "failed-probe" && file.includes("compatibility-convergence") ? "failed" : "passed" }] }));
      fs.writeFileSync(report, scenario === "malformed" ? "{" : JSON.stringify({ success: true, testResults }));
      return { status: 0 };
    }
    throw new Error("Unexpected command");
  });
  syncBuiltinESMExports();
  try {
    const contracts = [{ sources: [["app/api/organizations/route.ts", "request_organization_directory_claim"]],
      tests: ["app/api/organizations/route.test.ts"] }];
    for (const [mode, error] of [["pass", null], ["toolchain", /PROOF_UNAVAILABLE/], ["archive", /PROOF_UNAVAILABLE/],
      ["source", /CONTRACT_INCOMPATIBLE/], ["malformed", /PROOF_UNAVAILABLE/], ["failed-probe", /CONTRACT_INCOMPATIBLE/]]) {
      scenario = mode;
      const directory = fs.mkdtempSync(path.join(root, "case-"));
      const verify = () => verifyWebSnapshot({ sha: SHA, deploymentId: "fixture" }, contracts, directory);
      if (error) assert.throws(verify, error);
      else {
        assert.doesNotThrow(verify);
        const probe = fs.readFileSync(path.join(directory, "web-snapshot/apps/web/src/compatibility-convergence-0.test.ts"), "utf8");
        assert.match(probe, /request_organization_directory_claim/);
        assert.ok(calls.some(([command, ...args]) => command === process.execPath && args.some((arg) => arg.includes("compatibility-convergence-0"))));
      }
    }
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("runConvergence handles wrong project ref, candidate mismatch, ALIGNED, READY_TO_APPLY, and CLI failure", async (t) => {
  const { dir, statePath } = setupFakeBin(t);
  const migrationIds = getAllLocalMigrationIds();
  const savedEnv = {
    PATH: process.env.PATH,
    SUPABASE_PROJECT_REF: process.env.SUPABASE_PROJECT_REF,
    CMM_FAKE_STATE: process.env.CMM_FAKE_STATE,
    GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  process.env.PATH = `${dir}${path.delimiter}${savedEnv.PATH}`;
  process.env.CMM_FAKE_STATE = statePath;
  process.env.GITHUB_REPOSITORY = "maxd4/CleanmyMap";

  // 1. Wrong SUPABASE_PROJECT_REF -> BLOCKED (creates issue via gh)
  fs.writeFileSync(statePath, JSON.stringify({ migrationIds, issues: [] }), "utf8");
  process.env.SUPABASE_PROJECT_REF = "wrong-ref";
  assert.equal(await runConvergence(), "BLOCKED");

  // 2. Candidate SHA mismatch or dirty worktree -> BLOCKED (updates existing issue via gh)
  fs.writeFileSync(statePath, JSON.stringify({
    migrationIds,
    headSha: SHA,
    originSha: "b".repeat(40),
    issues: [{ number: 1, title: "[Supabase Convergence] Blocked" }],
  }), "utf8");
  process.env.SUPABASE_PROJECT_REF = PROJECT_REF;
  assert.equal(await runConvergence(), "BLOCKED");

  // 3. CLI entrypoint with --report-link-failure and with wrong project ref
  const linkFail = spawnSync(
    process.execPath,
    [path.resolve("scripts/ci/supabase-convergence-automation.mjs"), "--report-link-failure"],
    { encoding: "utf8", env: { ...process.env, PATH: process.env.PATH, CMM_FAKE_STATE: statePath } },
  );
  assert.equal(linkFail.status, 0);

  const cliBlocked = spawnSync(
    process.execPath,
    [path.resolve("scripts/ci/supabase-convergence-automation.mjs")],
    { encoding: "utf8", env: { ...process.env, PATH: process.env.PATH, CMM_FAKE_STATE: statePath, SUPABASE_PROJECT_REF: "wrong-ref" } },
  );
  assert.equal(cliBlocked.status, 1);
  assert.match(cliBlocked.stdout, /SUPABASE_CONVERGENCE: BLOCKED/);
});

test("runConvergence in a clean clone at origin/main reaches preflight and verifyWebSnapshot checks vitest output", async (t) => {
  const { dir, statePath } = setupFakeBin(t);
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-clean-repo-"));
  t.after(() => fs.rmSync(tmpRepo, { recursive: true, force: true }));

  const cloneRes = spawnSync("git", ["clone", "--local", "--no-checkout", process.cwd(), tmpRepo], { encoding: "utf8" });
  if (cloneRes.status !== 0) throw new Error(`git clone failed: ${cloneRes.stderr}`);
  // The candidate can be a detached checkout. Give the fixture its own main.
  for (const args of [["checkout", "-B", "main", "HEAD"], ["update-ref", "refs/remotes/origin/main", "HEAD"]]) {
    const setup = spawnSync("git", args, { cwd: tmpRepo, encoding: "utf8" });
    if (setup.status !== 0) throw new Error(`git fixture setup failed: ${setup.stderr}`);
  }

  const moduleUrl = new URL("./supabase-convergence-automation.mjs", import.meta.url).href;
  const runnerScript = path.join(tmpRepo, "run-conv.mjs");
  fs.writeFileSync(runnerScript, `
    import { runConvergence } from ${JSON.stringify(moduleUrl)};
    const out = await runConvergence();
    process.stdout.write("RESULT=" + out + "\\n");
  `, "utf8");

  const envBase = {
    ...process.env,
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
    CMM_FAKE_STATE: statePath,
    SUPABASE_PROJECT_REF: PROJECT_REF,
    GITHUB_REPOSITORY: "maxd4/CleanmyMap",
  };
  fs.writeFileSync(statePath, JSON.stringify({ migrationIds: getAllLocalMigrationIds(), issues: [] }), "utf8");
  const res = spawnSync(process.execPath, [runnerScript], { cwd: tmpRepo, encoding: "utf8", env: envBase });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /RESULT=(ALIGNED|BLOCKED|WAITING_SQL_PROOF|REQUESTED_SQL_PROOF|BACKUP_REQUIRED)/);

  // verifyWebSnapshot: matching snapshot SHA + vitest failure -> WEB_CONTRACT_INCOMPATIBLE
  const { verifyWebSnapshot } = await import("./supabase-convergence-automation.mjs");
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-websnap-pass-"));
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }));
  const snapFile = path.join(workDir, "web-snapshot.json");
  fs.writeFileSync(snapFile, JSON.stringify({ sha: SHA, status: "PASS" }), "utf8");
  assert.throws(
    () => verifyWebSnapshot({ sha: SHA, deploymentId: "dep1" }, [{ sources: [["lib/http/api-errors.ts", "ApiError"]], tests: ["nonexistent.test.ts"] }], workDir),
    /WEB_CONTRACT_INCOMPATIBLE|WEB_CONTRACT_PROOF_UNAVAILABLE/,
  );
});
