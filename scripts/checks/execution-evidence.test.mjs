import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runWithExecutionEvidence, verifyExecutionEvidence } from "./execution-evidence.mjs";

test("execution evidence requires the candidate, executed command, successful exit and independent output", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-execution-evidence-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  try {
    git("init");
    fs.writeFileSync(path.join(root, ".gitignore"), "artifacts/\n");
    git("add", ".");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture");
    const sha = git("rev-parse", "HEAD");
    const argv = [process.execPath, "-e", "process.stdout.write('observed')"];
    const result = runWithExecutionEvidence({ repositoryRoot: root, artifactPath: "artifacts/pass.json", argv });
    const record = { argv, command: argv.join(" "), artifactPath: "artifacts/pass.json", artifactSha256: result.artifactSha256 };
    assert.equal(verifyExecutionEvidence(root, record, sha), true);
    assert.equal(verifyExecutionEvidence(root, { ...record, argv: ["node", "--test"] }, sha), false);
    const legacy = { command: record.command, artifactPath: record.artifactPath, artifactSha256: record.artifactSha256 };
    assert.equal(verifyExecutionEvidence(root, legacy, sha), false);
    assert.equal(verifyExecutionEvidence(root, legacy, sha, { expectedArgv: argv }), true);
    assert.equal(verifyExecutionEvidence(root, legacy, sha, { expectedArgv: ["other"] }), false);
    assert.equal(verifyExecutionEvidence(root, record, sha, { expectedArgv: ["other"] }), false);
    assert.equal(verifyExecutionEvidence(root, { ...record, argv: [process.execPath, "-e", "changed"] }, sha), false);
    assert.equal(verifyExecutionEvidence(root, record, null), false);
    assert.equal(verifyExecutionEvidence(root, record, "f".repeat(40)), false);
    const file = path.join(root, record.artifactPath);
    const original = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const change of [
      { status: "FAIL", exitCode: 1 },
      { candidateSha: undefined },
      { candidateTreeSha: "f".repeat(40) },
      { schema: undefined },
      { stdoutSha256: undefined },
    ]) {
      const bytes = Buffer.from(JSON.stringify({ ...original, ...change }));
      fs.writeFileSync(file, bytes);
      assert.equal(verifyExecutionEvidence(root, { ...record, artifactSha256: hash(bytes) }, sha), false);
    }
    const declared = Buffer.from(JSON.stringify({ candidateSha: sha, status: "PASS", exitCode: 0, command: record.command }));
    fs.writeFileSync(file, declared);
    assert.equal(verifyExecutionEvidence(root, { ...record, artifactSha256: hash(declared) }, sha), false);
    const bytes = Buffer.from(JSON.stringify(original));
    fs.writeFileSync(file, bytes);
    fs.writeFileSync(`${file}.stdout`, "tampered");
    assert.equal(verifyExecutionEvidence(root, { ...record, artifactSha256: hash(bytes) }, sha), false);
    const failure = runWithExecutionEvidence({ repositoryRoot: root, artifactPath: "artifacts/fail.json", argv: [process.execPath, "-e", "process.exit(1)"] });
    assert.equal(failure.status, "FAIL");
    assert.equal(verifyExecutionEvidence(root, { command: "failure", artifactPath: "artifacts/fail.json", artifactSha256: failure.artifactSha256 }, sha), false);
    const cli = fileURLToPath(new URL("./execution-evidence.mjs", import.meta.url));
    const invoke = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8", timeout: 15_000 });
    const cliPass = invoke("--artifact", "artifacts/cli.json", "--", process.execPath, "-e", "process.stdout.write('cli')");
    assert.equal(cliPass.status, 0, cliPass.stderr);
    assert.equal(JSON.parse(cliPass.stdout).candidateSha, sha);
    const cliResult = JSON.parse(cliPass.stdout);
    const cliArgv = [process.execPath, "-e", "process.stdout.write('cli')"];
    const verifyArgs = ["--verify", "artifacts/cli.json", "--sha", sha, "--digest", cliResult.artifactSha256, "--argv-json", JSON.stringify(cliArgv)];
    assert.equal(invoke(...verifyArgs).status, 0);
    assert.equal(invoke(...verifyArgs.slice(0, -1), "different command").status, 1);
    assert.notEqual(invoke("--verify", "artifacts/cli.json").status, 0);
    const cliFail = invoke("--artifact", "artifacts/cli-fail.json", "--", process.execPath, "-e", "process.exit(2)");
    assert.equal(cliFail.status, 1);
    assert.equal(JSON.parse(cliFail.stdout).exitCode, 2);
    assert.notEqual(invoke("--invalid").status, 0);
    const spaced = [process.execPath, "-e", "process.stdout.write('ok')", 'C:\\Program Files\\a"b', "two words", ""];
    const collision = [process.execPath, "-e", "process.stdout.write('ok')", 'C:\\Program Files\\a"b', "two", "words", ""];
    assert.equal(spaced.join(" "), collision.join(" "));
    const spacedProof = runWithExecutionEvidence({ repositoryRoot: root, artifactPath: "artifacts/spaced.json", argv: spaced });
    const spacedRecord = { argv: spaced, artifactPath: "artifacts/spaced.json", artifactSha256: spacedProof.artifactSha256 };
    assert.equal(verifyExecutionEvidence(root, spacedRecord, sha), true);
    assert.equal(verifyExecutionEvidence(root, { ...spacedRecord, argv: collision }, sha), false);
    assert.equal(verifyExecutionEvidence(root, { ...spacedRecord, argv: ["different-executable", ...spaced.slice(1)] }, sha), false);
    fs.writeFileSync(path.join(root, "dirty.txt"), "dirty");
    assert.throws(() => runWithExecutionEvidence({ repositoryRoot: root, artifactPath: "artifacts/dirty.json", argv }), /clean candidate/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
