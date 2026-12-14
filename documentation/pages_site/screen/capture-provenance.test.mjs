import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fingerprintCandidateTree, materializeCandidate } from "../../../scripts/ci/run-static-candidate-check.mjs";
import { hashCaptureSource } from "./capture-provenance.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

test("capture provenance hashes exact LF/CRLF blobs from a historical materialized SHA", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "capture-provenance-"));
  const relative = "fixtures/runtime-source.ts";
  const source = path.join(root, relative);
  let firstMaterialization;
  let secondMaterialization;
  try {
    git(root, "init", "--quiet");
    git(root, "config", "user.name", "Capture provenance test");
    git(root, "config", "user.email", "capture-provenance@example.invalid");
    git(root, "config", "core.autocrlf", "false");
    await fs.mkdir(path.dirname(source), { recursive: true });
    const lf = Buffer.from("export const runtime = 1;\n");
    await fs.writeFile(source, lf);
    git(root, "add", relative);
    git(root, "commit", "--quiet", "-m", "LF source");
    const lfSha = git(root, "rev-parse", "HEAD");

    const crlf = Buffer.from("export const runtime = 2;\r\n");
    await fs.writeFile(source, crlf);
    git(root, "add", relative);
    git(root, "commit", "--quiet", "-m", "CRLF source");
    const crlfSha = git(root, "rev-parse", "HEAD");

    await fs.writeFile(source, Buffer.from("uncommitted worktree edit\n"));
    firstMaterialization = materializeCandidate(root, lfSha, [relative]);
    const firstCandidateFile = path.join(firstMaterialization.candidateTreeRoot, relative);
    const candidateFingerprint = fingerprintCandidateTree(firstMaterialization.candidateTreeRoot, firstMaterialization.trackedPaths);
    assert.equal(await hashCaptureSource(root, relative, { sourceRoot: firstMaterialization.candidateTreeRoot, expectedRuntimeSha: lfSha }), digest(lf));
    assert.notEqual(await hashCaptureSource(root, relative, { sourceRoot: firstMaterialization.candidateTreeRoot, expectedRuntimeSha: lfSha }), digest(crlf));
    assert.equal(await hashCaptureSource(root, relative, { expectedRuntimeSha: lfSha }), null, "dirty worktree bytes must not pass historical SHA provenance");

    secondMaterialization = materializeCandidate(root, crlfSha, [relative]);
    assert.equal(await hashCaptureSource(root, relative, { sourceRoot: secondMaterialization.candidateTreeRoot, expectedRuntimeSha: crlfSha }), digest(crlf));
    assert.notEqual(digest(lf), digest(crlf), "LF and CRLF bytes remain distinct");

    await fs.writeFile(firstCandidateFile, Buffer.from("tampered candidate\n"));
    assert.equal(await hashCaptureSource(root, relative, { sourceRoot: firstMaterialization.candidateTreeRoot, expectedRuntimeSha: lfSha }), null, "altered candidate bytes must fail Git blob verification");
    assert.notEqual(fingerprintCandidateTree(firstMaterialization.candidateTreeRoot, firstMaterialization.trackedPaths), candidateFingerprint, "candidate mutation is detected by the materialization fingerprint");
  } finally {
    secondMaterialization?.cleanup();
    firstMaterialization?.cleanup();
    await fs.rm(root, { recursive: true, force: true });
  }
});
