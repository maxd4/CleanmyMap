import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("scope installs dependencies before reading coverage policy and detecting changes", () => {
  const checkout = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-quality-bootstrap-"));
  const copied = new Set();
  function copyImports(relative) {
    if (copied.has(relative)) return;
    copied.add(relative);
    const source = fs.readFileSync(path.join(root, relative), "utf8");
    const destination = path.join(checkout, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, source);
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*)["']([^"']+)["']/g)) {
      const specifier = match[1];
      if (specifier.startsWith("node:")) continue;
      if (specifier === "typescript") continue;
      assert.ok(specifier.startsWith("."), `Unexpected bootstrap dependency: ${relative}: ${specifier}`);
      copyImports(path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier)));
    }
  }
  try {
    copyImports("scripts/checks/coverage-policy.mjs");
    copyImports("scripts/ci/detect-scope.mjs");
    copyImports("scripts/checks/validation-policy.mjs");
    const env = { ...process.env, NODE_PATH: "", GIT_OPTIONAL_LOCKS: "0" };
    const run = (args, extra = {}) => spawnSync(process.execPath, args, {
      cwd: checkout, env: { ...env, ...extra }, encoding: "utf8", timeout: 15_000,
    });
    const unavailable = run(["--input-type=module", "-e", "import('typescript')"]);
    assert.notEqual(unavailable.status, 0, "TypeScript must be unavailable in the fixture");
    const workflow = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    const scopeJob = workflow.split("\n  scope:")[1]?.split("\n  secret-audit:")[0];
    assert.ok(scopeJob);
    const install = scopeJob.indexOf("npm ci --ignore-scripts");
    const read = scopeJob.indexOf("import { COVERAGE_ENFORCEMENT_SUSPENDED }");
    const detect = scopeJob.indexOf("node scripts/ci/detect-scope.mjs");
    assert.ok(install >= 0 && read > install && detect > read, "Install must precede both scope imports");
    fs.symlinkSync(path.join(root, "node_modules"), path.join(checkout, "node_modules"), "junction");
    const policy = run(["--input-type=module", "-e",
      "import { COVERAGE_ENFORCEMENT_SUSPENDED } from './scripts/checks/coverage-policy.mjs'; console.log(COVERAGE_ENFORCEMENT_SUSPENDED ? 'true' : 'false')"]);
    assert.equal(policy.status, 0, policy.stderr);
    assert.match(policy.stdout.trim(), /^(true|false)$/);
    const git = (...args) => execFileSync("git", args, { cwd: checkout, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
    git("init");
    fs.appendFileSync(path.join(checkout, ".git/info/exclude"), "\nnode_modules/\n");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "add", ".");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture");
    const sha = git("rev-parse", "HEAD");
    const scope = run(["scripts/ci/detect-scope.mjs"], { EVENT_NAME: "push", EVENT_BEFORE: sha, EVENT_SHA: sha });
    assert.equal(scope.status, 0, scope.stderr);
    assert.match(scope.stdout, /docs_only=/);
  } finally {
    fs.rmSync(checkout, { recursive: true, force: true });
  }
});
