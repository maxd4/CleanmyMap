import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AUDIT_FAMILIES, resolveAuditCommand } from "./audit-family.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cli = path.join(root, "scripts/audits/audit-family.mjs");
const run = (...args) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 30_000 });

test("each family operation resolves to an existing owner and npm entry", () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
  for (const [family, operations] of Object.entries(AUDIT_FAMILIES)) {
    assert.equal(scripts[`audit:${family}`], `node scripts/audits/run-audit-command.mjs audit:${family}`);
    for (const operation of Object.keys(operations)) {
      const command = resolveAuditCommand(family, operation);
      const entry = command.find((argument) => !argument.startsWith("--"));
      assert.ok(fs.existsSync(entry), `${family}/${operation}: ${entry}`);
    }
  }
  for (const family of ["quality", "gitnexus"]) assert.ok(scripts[`audit:${family}`]);
});

test("forwards options and lets an explicit ref replace the default", () => {
  const command = resolveAuditCommand("repository", "architecture", ["--ref=abc", "--require-current"]);
  assert.deepEqual(command.slice(1), ["--ref=abc", "--require-current"]);
  assert.deepEqual(resolveAuditCommand("vercel", "api-routes").slice(1), ["list-api-routes"]);
  assert.deepEqual(resolveAuditCommand("vercel", "quota").slice(1), ["--report-only"]);
  assert.deepEqual(resolveAuditCommand("vercel", "k6-uptime").slice(1), []);
  assert.equal(resolveAuditCommand("repository", "missing"), null);
});

test("Vercel surface CLI preserves the owner output and exit status", () => {
  const direct = run("scripts/audits/audit-vercel-surface.mjs", "list-api-routes");
  const family = run(cli, "vercel", "api-routes");
  assert.equal(direct.status, 0, direct.stderr);
  assert.equal(family.status, direct.status, family.stderr);
  assert.equal(family.stdout, direct.stdout);
});

test("invalid operations and writes fail before starting an audit", () => {
  for (const args of [["vercel", "missing"], ["science", "plastic-origins", "--write"], ["vercel", "quota", "--write-baseline"]]) {
    const result = run(cli, ...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
  const gate = run("scripts/audits/audit-vercel-quota.mjs", "--enforce", "--write-baseline");
  assert.notEqual(gate.status, 0);
  assert.match(gate.stderr, /ne modifie pas la baseline/);
});
