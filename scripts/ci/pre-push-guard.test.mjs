import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const GUARD_PATH = join(REPO_ROOT, "scripts", "ci", "pre_push_guard.ps1");
const GUARD_INPUTS_PATH = join(REPO_ROOT, "scripts", "ci", "pre_push_guard-inputs.ps1");
const GUARD_CHECKS_PATH = join(REPO_ROOT, "scripts", "ci", "pre_push_guard-checks.ps1");
const POLICY_PATH = join(REPO_ROOT, "scripts", "checks", "validation-policy.mjs");
const VALIDATION_PROCESS_PATH = join(REPO_ROOT, "scripts", "ci", "validation-process.mjs");
const GUARD_SOURCE = readFileSync(GUARD_PATH, "utf8");
const GUARD_INPUTS_SOURCE = readFileSync(GUARD_INPUTS_PATH, "utf8");
const GUARD_CHECKS_SOURCE = readFileSync(GUARD_CHECKS_PATH, "utf8");
const GUARD_BUNDLE_SOURCE = [GUARD_SOURCE, GUARD_INPUTS_SOURCE, GUARD_CHECKS_SOURCE].join("\n");
const POLICY_SOURCE = readFileSync(POLICY_PATH, "utf8");
const VALIDATION_PROCESS_SOURCE = readFileSync(VALIDATION_PROCESS_PATH, "utf8");
const POWER_SHELL_COMMAND = process.platform === "win32" ? "powershell.exe" : "pwsh";

function withoutCandidateGitEnvironment(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return env;
}

function writePrePushGuardBundle(scriptsRoot) {
  writeFileSync(join(scriptsRoot, "pre_push_guard.ps1"), GUARD_SOURCE);
  writeFileSync(join(scriptsRoot, "pre_push_guard-inputs.ps1"), GUARD_INPUTS_SOURCE);
  writeFileSync(join(scriptsRoot, "pre_push_guard-checks.ps1"), GUARD_CHECKS_SOURCE);
}

function writeGuardCommandStubs({ binRoot, rangeFiles, manualFiles, ancestorExit, remoteBase, mergeBase, catFileExit, secretAuditExit }) {
  writeCommandStub(binRoot, "npm", ['>>"%GUARD_TEST_LOG%" echo npm %*']);
  writeCommandStub(binRoot, "npx", ['>>"%GUARD_TEST_LOG%" echo npx %*']);
  writeCommandStub(binRoot, "node", [
    'if /I "%~1"=="scripts/ci/behavioral-validation-proof.mjs" (>>"%GUARD_TEST_LOG%" echo node %* & exit /b %GUARD_TEST_BEHAVIOR_PROOF_EXIT%)',
    'if /I "%~1"=="scripts/ci/select-env-contract-candidate.mjs" (echo {"run":false} & exit /b 0)',
    'if /I "%~1"=="scripts/ci/publish-commit-attribution.mjs" (>>"%GUARD_TEST_LOG%" echo node %* & exit /b %GUARD_TEST_ATTRIBUTION_EXIT%)',
    ...(secretAuditExit === 0
      ? []
      : [`if /I "%~1"=="scripts/checks/secret-audit.mjs" exit /b ${secretAuditExit}`]),
    'if /I "%~1"=="scripts/ci/coverage-publication.mjs" (>>"%GUARD_TEST_LOG%" echo node %* & goto :runreal)',
    'if /I "%~1"=="scripts/checks/validation-policy.mjs" goto :runreal',
    'if /I "%~nx1"=="git-test.cjs" goto :runreal',
    '>>"%GUARD_TEST_LOG%" echo node %*',
    'exit /b 0',
    ':runreal',
    '"%ProgramFiles%\\nodejs\\node.exe" %*',
    'exit /b %errorlevel%',
    ':runstub',
    '"%ProgramFiles%\\nodejs\\node.exe" "%~dp0node-stub.cjs" %*',
    'exit /b %errorlevel%',
  ]);
  writeGitStub(binRoot, { rangeFiles, manualFiles, ancestorExit, remoteBase, mergeBase, catFileExit });
}

function writeCommandStub(binRoot, name, lines) {
  if (process.platform === "win32") {
    writeFileSync(
      join(binRoot, `${name}.cmd`),
      ["@echo off", ...lines, "exit /b 0", ""].join("\r\n"),
    );
    return;
  }

  const stubScript = join(binRoot, `${name}-stub.cjs`);
  writeFileSync(
    stubScript,
    `const { appendFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
const command = ${JSON.stringify(name)};
const logPath = process.env.GUARD_TEST_LOG;
if (command === "node" && args[0] === "scripts/checks/secret-audit.mjs") {
  const exitCode = Number(process.env.GUARD_TEST_SECRET_AUDIT_EXIT ?? 0);
  if (exitCode !== 0) process.exit(exitCode);
}
if (command === "node" && args[0] === "scripts/ci/coverage-publication.mjs" && args.includes("--print-web-runtime-files")) {
  process.stdout.write((process.env.GUARD_TEST_WEB_COVERAGE_FILES ?? "[]") + "\\n");
  process.exit(0);
}
if (command === "node" && args[0] === "scripts/ci/behavioral-validation-proof.mjs") {
  if (logPath) appendFileSync(logPath, command + " " + args.join(" ") + "\\n");
  process.exit(Number(process.env.GUARD_TEST_BEHAVIOR_PROOF_EXIT ?? 1));
}
if (command === "node" && args[0] === "scripts/ci/select-env-contract-candidate.mjs") {
  process.stdout.write('{"run":false}\\n');
  process.exit(0);
}
if (command === "node" && args[0] === "scripts/ci/publish-commit-attribution.mjs") {
  if (logPath) appendFileSync(logPath, command + " " + args.join(" ") + "\\n");
  process.exit(Number(process.env.GUARD_TEST_ATTRIBUTION_EXIT ?? 0));
}
if (command === "node" && (args[0]?.endsWith("scripts/checks/validation-policy.mjs") || args[0]?.endsWith("git-test.cjs"))) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env });
  process.exit(result.status ?? 1);
}
if (logPath) appendFileSync(logPath, command + " " + args.join(" ") + "\\n");
process.exit(0);
`,
  );
  const wrapperPath = join(binRoot, name);
  writeFileSync(wrapperPath, `#!/bin/sh\nexec "${process.execPath}" "${stubScript}" "$@"\n`);
  chmodSync(wrapperPath, 0o755);
}

function writeGitStub(binRoot, config) {
  const gitScript = `
const fs = require("node:fs");
const config = ${JSON.stringify(config)};
const args = process.argv.slice(2);
const logPath = process.env.GUARD_TEST_LOG;
if (process.env.GIT_OPTIONAL_LOCKS !== "0") {
  console.error("GIT_OPTIONAL_LOCKS was not propagated to the pre-push Git client");
  process.exit(97);
}
if (logPath) fs.appendFileSync(logPath, \`git \${args.join(" ")}\\n\`);

if (args[0] === "cat-file") process.exit(config.catFileExit ?? 0);
if (args[0] === "merge-base" && args[1] === "--is-ancestor") {
  process.exit(config.ancestorExit ?? 0);
}
if (args[0] === "merge-base") {
  console.log(config.mergeBase ?? "merge-base-sha");
  process.exit(0);
}
if (args[0] === "rev-parse") {
  console.log(config.remoteBase ?? "remote-main-sha");
  process.exit(0);
}
if (args[0] === "diff" && args[1] === "--check") process.exit(0);
if (args[0] === "diff" && args[1] === "--name-only") {
  const range = args.find((arg) => arg.includes("..") && arg !== "--") ?? "";
  const files = config.rangeFiles?.[range] ?? config.manualFiles ?? [];
  process.stdout.write(files.join("\\n"));
  process.exit(0);
}
process.exit(0);
`;
  writeFileSync(join(binRoot, "git-test.cjs"), gitScript);
  if (process.platform === "win32") {
    writeFileSync(
      join(binRoot, "git.cmd"),
      ["@echo off", 'node "%~dp0git-test.cjs" %*', "exit /b %errorlevel%", ""].join("\r\n"),
    );
  } else {
    const gitPath = join(binRoot, "git");
    writeFileSync(gitPath, `#!/bin/sh\nexec "${process.execPath}" "${join(binRoot, "git-test.cjs")}" "$@"\n`);
    chmodSync(gitPath, 0o755);
  }
}

function runGuard({
  records = [],
  rangeFiles = {},
  manualFiles = [],
  remoteArgs = ["origin", "https://example.invalid/CleanMyMap.git"],
  ancestorExit = 0,
  remoteBase = "remote-main-sha",
  mergeBase = "merge-base-sha",
  foreignLockfile = false,
  foreignWebWorktree = false,
  secretAuditExit = 0,
  catFileExit = 0,
  full = false,
  behaviorProofExit = 1,
  attributionExit = 0,
} = {}) {
  const testRoot = mkdtempSync(join(tmpdir(), "cleanmymap-pre-push-guard-"));
  const scriptsRoot = join(testRoot, "scripts", "ci");
  const checksRoot = join(testRoot, "scripts", "checks");
  const binRoot = join(testRoot, "bin");
  const logPath = join(testRoot, "commands.log");

  mkdirSync(scriptsRoot, { recursive: true });
  mkdirSync(checksRoot, { recursive: true });
  mkdirSync(binRoot, { recursive: true });
  if (foreignLockfile) {
    mkdirSync(join(testRoot, "artifacts", "foreign"), { recursive: true });
    writeFileSync(join(testRoot, "artifacts", "foreign", "package-lock.json"), "{\"name\":\"foreign\"}\n");
  }
  if (foreignWebWorktree) {
    mkdirSync(join(testRoot, "apps", "web", "src"), { recursive: true });
    writeFileSync(join(testRoot, "apps", "web", "src", "foreign-invalid.test.ts"), "this is not valid TypeScript\n");
  }
  writePrePushGuardBundle(scriptsRoot);
  writeFileSync(join(scriptsRoot, "validation-process.mjs"), VALIDATION_PROCESS_SOURCE);
  writeFileSync(join(scriptsRoot, "coverage-publication.mjs"), 'console.log(process.env.GUARD_TEST_WEB_COVERAGE_FILES ?? "[]");\n');
  writeFileSync(join(checksRoot, "validation-policy.mjs"), POLICY_SOURCE);
  writeGuardCommandStubs({ binRoot, rangeFiles, manualFiles, ancestorExit, remoteBase, mergeBase, catFileExit, secretAuditExit });

  try {
    const result = spawnSync(
      POWER_SHELL_COMMAND,
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(scriptsRoot, "pre_push_guard.ps1"),
        ...remoteArgs,
        ...(full ? ["-Full"] : []),
      ],
      {
        cwd: testRoot,
        input: records.length > 0 ? `${records.join("\n")}\n` : undefined,
        encoding: "utf8",
        env: withoutCandidateGitEnvironment({
          GUARD_TEST_LOG: logPath,
          GUARD_TEST_WEB_COVERAGE_FILES: JSON.stringify([...new Set(Object.values(rangeFiles).flat()
            .filter((file) => /^apps\/web\/src\/.*\.(?:js|jsx|ts|tsx)$/i.test(file) && !/\.test\.(?:js|jsx|ts|tsx)$/i.test(file))
            .map((file) => file.replace(/^apps\/web\//, "")))].sort()),
          PATH: `${binRoot}${delimiter}${process.env.PATH ?? ""}`,
          GUARD_TEST_SECRET_AUDIT_EXIT: String(secretAuditExit),
          GUARD_TEST_BEHAVIOR_PROOF_EXIT: String(behaviorProofExit),
          GUARD_TEST_ATTRIBUTION_EXIT: String(attributionExit),
        }),
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      },
    );

    return {
      status: result.status,
      output: `${result.stdout ?? ""}\n${result.stderr ?? ""}\n${existsSync(logPath) ? readFileSync(logPath, "utf8") : ""}`,
      log: existsSync(logPath) ? readFileSync(logPath, "utf8") : "",
    };
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
}

function assertCommand(log, command) {
  assert.ok(log.split(/\r?\n/).some((line) => line === command), `missing command: ${command}\n${log}`);
}

function assertCommandPrefix(log, prefix) {
  assert.ok(log.split(/\r?\n/).some((line) => line.startsWith(prefix)), `missing command prefix: ${prefix}\n${log}`);
}

function assertCommandCount(log, command, expected) {
  const count = log.split(/\r?\n/).filter((line) => line === command).length;
  assert.equal(count, expected, `expected ${expected} occurrences of ${command}, got ${count}\n${log}`);
}

function assertNoCommand(log, command) {
  assert.ok(!log.split(/\r?\n/).some((line) => line === command), `unexpected command: ${command}\n${log}`);
}

function dynamicCandidateCommand(ref, command, commandArguments = [], dependencyMode = "reuse") {
  return [
    "node scripts/ci/run-dynamic-candidate-check.mjs",
    `--ref=${ref}`,
    `--command=${command}`,
    `--dependency-mode=${dependencyMode}`,
    "--",
    ...commandArguments,
  ].join(" ");
}

test("docs-only push ignores a foreign web commit in HEAD", () => {
  const result = runGuard({
    records: ["refs/heads/docs refs/docs-local refs/heads/main refs/docs-remote"],
    rangeFiles: { "refs/docs-remote..refs/docs-local": ["documentation/development/TESTING.md"] },
  });

  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /mode = push-protocol/);
  assert.match(result.output, /Quick PUSH_CANDIDATE checks/);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
  assertCommand(result.log, "node scripts/checks/secret-audit.mjs --candidate-ref=refs/docs-local --candidate-range=refs/docs-remote..refs/docs-local");
  assertNoCommand(result.log, "npm run lint");
  assertNoCommand(result.log, "npm run typecheck");
  assertNoCommand(result.log, "npm run build");
  assertNoCommand(result.log, "npm run test:scripts");
  assertNoCommand(result.log, "npm run checks:full");
  assertNoCommand(result.log, "npm run check:doc-visuals");
  assertCommand(result.log, "node scripts/ci/check-patch-whitespace.mjs --range=refs/docs-remote..refs/docs-local");
});

test("web push runs essential candidate gates without making behavioral suites or coverage a publication gate", () => {
  const result = runGuard({
    records: ["refs/heads/web refs/web-local refs/heads/main refs/web-remote"],
    rangeFiles: { "refs/web-remote..refs/web-local": ["apps/web/src/lib/example.ts"] },
  });

  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Pre-push essential guardrail passed/);
  assert.match(result.output, /PREPUSH_STATIC_RUNNER_INVOCATIONS: 0/);
  assert.match(result.output, /PREPUSH_TOTAL_SECONDS:/);
  assert.match(result.output, /GUARD_STEP_SECONDS:/);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
  assertCommand(result.log, "node scripts/checks/secret-audit.mjs --candidate-ref=refs/web-local --candidate-range=refs/web-remote..refs/web-local");
  assertCommand(result.log, "node scripts/ci/check-patch-whitespace.mjs --range=refs/web-remote..refs/web-local");
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "lint"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "typecheck"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "build"], "isolated"));
  assertNoCommand(result.log, "npm run test:scripts");
  assertNoCommand(result.log, "scripts/checks/validation-policy.mjs");
  assertNoCommand(result.log, "node scripts/ci/behavioral-validation-proof.mjs --candidate-ref=refs/web-local --base-ref=refs/web-remote");
  assertNoCommand(result.log, "node scripts/ci/coverage-publication.mjs --candidate-ref=refs/web-local --base-ref=refs/web-remote");
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "node", [
    "scripts/ci/run-targeted-web-coverage.mjs",
    "--base-ref=refs/web-remote",
  ]));
  assert.match(result.output, /behavioral suites and coverage .* do not gate Git publication/);
  assert.doesNotMatch(result.output, /PREPUSH_WEB_SCOPE_SELECTION_SECONDS/);
  assertNoCommand(result.log, "node scripts/ci/coverage-publication.mjs --candidate-ref=refs/web-local --base-ref=refs/web-remote");
  assertNoCommand(result.log, "vercel build");
  assert.doesNotMatch(result.log, /duplication-publication\.mjs/);
});

test("pre-push retains candidate security checks for changed workflow configuration", () => {
  const result = runGuard({
    records: ["refs/heads/ci refs/ci-local refs/heads/main refs/ci-remote"],
    rangeFiles: { "refs/ci-remote..refs/ci-local": [".github/workflows/ci.yml"] },
  });

  assert.equal(result.status, 0, result.output);
  assertCommandPrefix(result.log, "node scripts/ci/run-static-candidate-check.mjs --ref=refs/ci-local --script=scripts/checks/check-github-actions-security.mjs -- --ref=refs/ci-local");
  assertNoCommand(result.log, "scripts/checks/check-root-file-hygiene.mjs");
  assertCommand(result.log, "node scripts/checks/secret-audit.mjs --candidate-ref=refs/ci-local --candidate-range=refs/ci-remote..refs/ci-local");
});

test("pre-push stops a direct publication when the required commit attestation is missing", () => {
  const range = "refs/attested-remote..refs/attested-local";
  const result = runGuard({
    attributionExit: 23,
    records: ["refs/heads/main refs/attested-local refs/heads/main refs/attested-remote"],
    rangeFiles: { [range]: ["scripts/ci/publish-main.mjs"] },
  });

  assert.notEqual(result.status, 0, result.output);
  assertCommandPrefix(result.log, `node scripts/ci/publish-commit-attribution.mjs --verify-range=${range}`);
  assertNoCommand(result.log, "node scripts/checks/secret-audit.mjs --candidate-ref=refs/attested-local --candidate-range=refs/attested-remote..refs/attested-local");
});

test("pre-push leaves behavioral and coverage validation to CI even when a prior proof exists", () => {
  const result = runGuard({
    behaviorProofExit: 0,
    records: ["refs/heads/web refs/web-local refs/heads/main refs/web-remote"],
    rangeFiles: { "refs/web-remote..refs/web-local": ["apps/web/src/lib/example.ts"] },
  });

  assert.equal(result.status, 0, result.output);
  assertNoCommand(result.log, "node scripts/ci/behavioral-validation-proof.mjs --candidate-ref=refs/web-local --base-ref=refs/web-remote");
  assertNoCommand(result.log, "node scripts/ci/coverage-publication.mjs --candidate-ref=refs/web-local --base-ref=refs/web-remote");
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "node", [
    "scripts/ci/run-targeted-web-coverage.mjs",
    "--base-ref=refs/web-remote",
  ]));
  assert.match(result.output, /behavioral suites and coverage .* do not gate Git publication/);
});

test("web candidate ignores a foreign artifact lockfile during quick checks", () => {
  const result = runGuard({
    foreignLockfile: true,
    foreignWebWorktree: true,
    records: ["refs/heads/web refs/web-local refs/heads/main refs/web-remote"],
    rangeFiles: { "refs/web-remote..refs/web-local": ["apps/web/src/lib/example.ts"] },
  });

  assert.equal(result.status, 0, result.output);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "lint"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "typecheck"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "build"], "isolated"));
  assert.doesNotMatch(result.output, /foreign-invalid\.test\.ts|artifacts[\\/]foreign[\\/]package-lock\.json/);
});

test("explicit full candidate validation retains the heavy gates", () => {
  const result = runGuard({
    full: true,
    records: ["refs/heads/web refs/web-local refs/heads/main refs/web-remote"],
    rangeFiles: { "refs/web-remote..refs/web-local": ["apps/web/src/lib/example.ts"] },
  });

  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Full PUSH_CANDIDATE checks \(-Full\)/);
  assertCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "lint"]));
  assertCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "typecheck"]));
  assertCommand(result.log, dynamicCandidateCommand("refs/web-local", "npm", ["run", "build"], "isolated"));
  assertCommandPrefix(result.log, dynamicCandidateCommand("refs/web-local", "node", [
    "scripts/checks/validation-policy.mjs",
    "--run-vitest",
    "--groups",
    "security,regression",
  ]));
});

test("script push remains quick without dynamic script tests", () => {
  const result = runGuard({
    records: ["refs/heads/scripts refs/scripts-local refs/heads/main refs/scripts-remote"],
    rangeFiles: { "refs/scripts-remote..refs/scripts-local": ["scripts/ci/example.mjs"] },
  });

  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Pre-push essential guardrail passed/);
  assertNoCommand(result.log, dynamicCandidateCommand("refs/scripts-local", "npm", ["run", "test:scripts"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/scripts-local", "npm", ["run", "lint"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/scripts-local", "npm", ["run", "typecheck"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/scripts-local", "npm", ["run", "build"]));
});

test("Supabase push keeps the quick candidate path", () => {
  const result = runGuard({
    records: ["refs/heads/db refs/db-local refs/heads/main refs/db-remote"],
    rangeFiles: { "refs/db-remote..refs/db-local": ["apps/web/supabase/migrations/20260901000000_example.sql"] },
  });

  assert.equal(result.status, 0, result.output);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
  assertNoCommand(result.log, dynamicCandidateCommand("refs/db-local", "npm", ["run", "lint"]));
  assertNoCommand(result.log, dynamicCandidateCommand("refs/db-local", "npm", ["run", "typecheck"]));
  assertNoCommand(result.log, "audit-supabase-migration-trees.mjs");
});

test("multi-ref push validates each exact candidate without heavy gates", () => {
  const result = runGuard({
    records: [
      "refs/heads/docs refs/docs-local refs/heads/main refs/docs-remote",
      "refs/heads/scripts refs/scripts-local refs/heads/main refs/scripts-remote",
    ],
    rangeFiles: {
      "refs/docs-remote..refs/docs-local": ["documentation/development/TESTING.md"],
      "refs/scripts-remote..refs/scripts-local": ["scripts/ci/example.mjs"],
    },
  });

  assert.equal(result.status, 0, result.output);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
  assertCommandCount(result.log, "node scripts/checks/secret-audit.mjs --candidate-ref=refs/docs-local --candidate-range=refs/docs-remote..refs/docs-local --candidate-ref=refs/scripts-local --candidate-range=refs/scripts-remote..refs/scripts-local", 1);
  assertNoCommand(result.log, "npm run test:scripts");
  assertNoCommand(result.log, "scripts/checks/check-doc-visuals.mjs");
  assertNoCommand(result.log, dynamicCandidateCommand("refs/scripts-local", "npm", ["run", "lint"]));
});

test("ref deletion skips tree validation", () => {
  const result = runGuard({
    records: ["refs/heads/old 0000000000000000000000000000000000000000 refs/heads/main refs/old-remote"],
  });

  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /ref delete/);
  assert.match(result.output, /ref deletions only/);
  assertNoCommand(result.log, "npm run checks:full");
});

test("new ref uses an explicit remote-history fallback", () => {
  const result = runGuard({
    records: ["refs/heads/new refs/new-local refs/heads/new 0000000000000000000000000000000000000000"],
    remoteBase: "remote-base",
    mergeBase: "common-base",
    rangeFiles: { "common-base..refs/new-local": ["documentation/development/TESTING.md"] },
  });

  assert.equal(result.status, 0, result.output);
  assertCommand(result.log, "node scripts/ci/check-patch-whitespace.mjs --range=common-base..refs/new-local");
  assertNoCommand(result.log, "npm run checks:full");
});

test("non-fast-forward push stops explicitly", () => {
  const result = runGuard({
    records: ["refs/heads/bad refs/bad-local refs/heads/main refs/bad-remote"],
    ancestorExit: 1,
  });

  assert.notEqual(result.status, 0);
  assert.match(result.output, /PUSH_CANDIDATE non-fast-forward/);
  assertNoCommand(result.log, "npm run lint");
});

test("invalid push candidate stops before static checks", () => {
  const result = runGuard({
    catFileExit: 1,
    records: ["refs/heads/bad refs/bad-local refs/heads/main refs/bad-remote"],
  });

  assert.notEqual(result.status, 0);
  assert.match(result.output, /Local push candidate is not a commit/);
  assertNoCommand(result.log, "node scripts/checks/secret-audit.mjs");
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
});

test("secret detection remains blocking on the quick path", () => {
  const result = runGuard({
    secretAuditExit: 23,
    records: ["refs/heads/secret refs/secret-local refs/heads/main refs/secret-remote"],
    rangeFiles: { "refs/secret-remote..refs/secret-local": ["apps/web/src/lib/example.ts"] },
  });

  assert.notEqual(result.status, 0);
  assert.match(result.output, /secret audit failed with exit code 23/);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
});

test("manual invocation keeps the documented fallback visible", () => {
  const result = runGuard({
    remoteArgs: [],
    manualFiles: ["documentation/development/TESTING.md"],
  });

  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /mode = manual-fallback/);
  assert.match(result.output, /Pre-push essential guardrail passed/);
  assertNoCommand(result.log, "run-static-candidate-check.mjs");
  assertCommand(result.log, "node scripts/checks/secret-audit.mjs --candidate-ref=HEAD --candidate-range=remote-main-sha...HEAD");
  assertNoCommand(result.log, "npm run lint");
});

test("coverage publication receives Git refs and derives its own exact file set", () => {
  assert.match(GUARD_BUNDLE_SOURCE, /"--candidate-ref=\$CandidateRef"/);
  assert.match(GUARD_BUNDLE_SOURCE, /"--base-ref=\$BaseRef"/);
  assert.doesNotMatch(GUARD_BUNDLE_SOURCE, /changed-files-file/);
});

test("test-only Web changes leave behavioral and coverage proofs to CI", () => {
  const result = runGuard({
    records: ["refs/heads/web refs/web-local refs/heads/main refs/web-remote"],
    rangeFiles: { "refs/web-remote..refs/web-local": ["apps/web/src/lib/example.test.ts"] },
  });

  assert.equal(result.status, 0, result.output);
  assertNoCommand(result.log, "node scripts/ci/run-dynamic-candidate-check.mjs --ref=refs/web-local --command=node --dependency-mode=reuse -- scripts/ci/run-targeted-web-coverage.mjs --base-ref=refs/web-remote");
  assert.match(result.output, /behavioral suites and coverage .* do not gate Git publication/);
});
