import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const SCRIPT_SOURCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "check-publish-readiness.mjs");

function runGit(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", shell: false, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || `git ${args[0]} failed`);
  return result.stdout.trim();
}

function write(root, relative, content) {
  const destination = path.join(root, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, content, "utf8");
}

function makeRepository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "publish readiness "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  runGit(root, ["init", "-q"]);
  runGit(root, ["config", "user.name", "Readiness Fixture"]);
  runGit(root, ["config", "user.email", "readiness@example.invalid"]);
  const scriptPath = path.join(root, "scripts/checks/check-publish-readiness.mjs");
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.copyFileSync(SCRIPT_SOURCE, scriptPath);
  write(root, "src/fixture.ts", "export const value = 1;\n");
  runGit(root, ["add", "--", "src/fixture.ts", "scripts/checks/check-publish-readiness.mjs"]);
  runGit(root, ["commit", "-qm", "fixture baseline"]);
  runGit(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  return root;
}

function runCheck(root, files = null) {
  const scriptPath = path.join(root, "scripts/checks/check-publish-readiness.mjs");
  const args = [scriptPath, "--json"];
  if (files) args.push(`--files=${files.join(",")}`);
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    timeout: 5000,
  });
  return { ...result, report: JSON.parse(result.stdout) };
}

test("fails fast on a blank line at EOF in an exact tracked file", (t) => {
  const root = makeRepository(t);
  write(root, "src/fixture.ts", "export const value = 1;\n\n");

  const result = runCheck(root, ["src/fixture.ts"]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.report.status, "fail");
  assert.ok(result.report.findings.some((finding) => finding.code === "GIT_DIFF_CHECK"));
});

test("flags secret environment and Supabase temporary paths without staging them", (t) => {
  const root = makeRepository(t);
  write(root, ".env.local", "PRIVATE=test-only\n");
  write(root, "supabase/.temp/project-ref", "fixture-ref\n");

  const result = runCheck(root, [".env.local", "supabase/.temp/project-ref"]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.report.status, "fail");
  assert.deepEqual(result.report.findings.map((finding) => finding.code).sort(), ["SECRET_FILE_PATH", "SUPABASE_TEMP_PATH"]);
  assert.equal(runGit(root, ["diff", "--cached", "--name-only"]), "");
});

test("flags a new API route without direct test, Vercel baseline and authorization contract", (t) => {
  const root = makeRepository(t);
  write(root, "apps/web/src/app/api/fixture/route.ts", "export function GET() { return Response.json({ ok: true }); }\n");
  write(root, "scripts/vercel-api-routes-baseline.json", "[]\n");
  write(root, "apps/web/src/lib/auth/api-authorization-contract.fixture.ts", "export const routes = {};\n");

  const result = runCheck(root, ["apps/web/src/app/api/fixture/route.ts"]);
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.report.findings.map((finding) => finding.code).sort(), [
    "API_AUTH_CONTRACT_MISSING",
    "API_ROUTE_BASELINE_MISSING",
    "API_ROUTE_TEST_MISSING",
  ]);
});

test("passes a clean new API route when its direct test, baseline and contract exist", (t) => {
  const root = makeRepository(t);
  const route = "apps/web/src/app/api/fixture/route.ts";
  write(root, route, "export function GET() { return Response.json({ ok: true }); }\n");
  write(root, "apps/web/src/app/api/fixture/route.test.ts", "import { GET } from './route';\nvoid GET;\n");
  write(root, "scripts/vercel-api-routes-baseline.json", `${JSON.stringify({ routes: [route] })}\n`);
  write(root, "apps/web/src/lib/auth/api-authorization-contract.fixture.ts", 'export const routes = { "fixture": {} };\n');

  const result = runCheck(root, [route]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.report.status, "pass");
  assert.deepEqual(result.report.findings, []);
});

test("default scope uses only changed paths and CLI works from a directory containing spaces", (t) => {
  const root = makeRepository(t);
  write(root, "src/fixture.ts", "export const value = 2;\n");
  const cli = runCheck(root);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.report.status, "pass");
  assert.deepEqual(cli.report.files, ["src/fixture.ts"]);
  assert.match(cli.stderr, /PUBLISH_READINESS PASS/u);
});
