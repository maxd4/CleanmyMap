import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AUDIT_COMMANDS } from "../audits/audit-command-registry.mjs";

const packageJson = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

test("npm entry points route PowerShell through the platform-aware Node owner", () => {
  for (const name of [
    "audit:repository-tree:self-test",
    "precommit:guard",
    "prepush:guard",
    "hooks:install",
    "checks:changed:quick",
    "checks:staged:quick",
    "checks:changed:quick:build",
    "checks:maintenance:changed",
    "checks:maintenance",
    "checks:maintenance:full",
    "checks:global:e2e",
    "checks:changed:e2e",
    "checks:full:e2e",
  ]) {
    assert.match(packageJson.scripts[name], /run-powershell\.mjs/, `${name} must use the portable runner`);
    assert.doesNotMatch(packageJson.scripts[name], /(?:^|\s)(?:pwsh|powershell)(?:\.exe)?\s/);
  }
  assert.equal(packageJson.scripts["audit:repository-tree"], "node scripts/audits/run-audit-command.mjs audit:repository-tree");
  assert.deepEqual(AUDIT_COMMANDS["audit:repository-tree"], [
    "scripts/ci/run-powershell.mjs", "--core", "scripts/audits/audit-repository-tree.ps1",
  ]);
});

test("Git hooks use POSIX PIDs outside Git for Windows and preserve its PID mapping", () => {
  for (const hookPath of ["../../.githooks/pre-commit", "../../.githooks/pre-push", "../../.githooks/post-commit"]) {
    const hook = readFileSync(new URL(hookPath, import.meta.url), "utf8");
    assert.match(hook, /hook_shell_pid=\$\$/);
    assert.match(hook, /MINGW\*\|MSYS\*\|CYGWIN\*/);
    assert.match(hook, /ps -W \| awk/);
    assert.match(hook, /CMM_GIT_HOOK_SHELL_PID=/);
    assert.doesNotMatch(hook, /exec powershell(?:\.exe)?\b/);
  }
});
