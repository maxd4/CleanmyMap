import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findRetainedTargetedCoverage, validateTargetedRuntimeCoverage } from "./targeted-runtime-coverage.mjs";

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Copy the actual module dependency graph into an independent Git fixture.
function copyModule(relative, destination, seen = new Set()) {
  if (seen.has(relative)) return;
  seen.add(relative);
  const source = path.join(sourceRoot, relative);
  const output = path.join(destination, relative);
  const contents = fs.readFileSync(source, "utf8");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, contents);
  for (const match of contents.matchAll(/(?:\bfrom\s*|\bimport\s*)["'](\.[^"']+)["']/g)) {
    const dependency = path.relative(sourceRoot, path.resolve(path.dirname(source), match[1]));
    if (!dependency.startsWith("..") && dependency.endsWith(".mjs")) copyModule(dependency, destination, seen);
  }
}

test("retained targeted evidence survives removal, supports partial reuse and rejects altered or changed inputs", async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-retained-coverage-"));
  const canonical = path.join(temporary, "canonical");
  const git = (root, args) => execFileSync("git", args, {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  try {
    fs.mkdirSync(canonical);
    copyModule("scripts/ci/targeted-runtime-coverage.mjs", canonical);
    fs.mkdirSync(path.join(canonical, "scripts/checks"), { recursive: true });
    fs.mkdirSync(path.join(canonical, "apps/web/scripts"), { recursive: true });
    fs.writeFileSync(path.join(canonical, ".gitignore"), "artifacts/\nnode_modules/\n");
    fs.symlinkSync(path.join(sourceRoot, "node_modules"), path.join(canonical, "node_modules"), "junction");
    for (const name of ["first", "second"]) {
      fs.writeFileSync(path.join(canonical, `scripts/checks/${name}.mjs`), "export const value = () => 1;\n");
      fs.writeFileSync(path.join(canonical, `scripts/checks/${name}.test.mjs`),
        `import { value } from './${name}.mjs'; import assert from 'node:assert/strict'; assert.equal(value(), 1);\n`);
    }
    git(canonical, ["init", "-q"]);
    git(canonical, ["config", "user.name", "Fixture"]);
    git(canonical, ["config", "user.email", "fixture@localhost"]);
    git(canonical, ["add", "."]);
    git(canonical, ["commit", "-qm", "base"]);
    const base = git(canonical, ["rev-parse", "HEAD"]);
    git(canonical, ["commit", "--allow-empty", "-qm", "fixture"]);
    const sha = git(canonical, ["rev-parse", "HEAD"]);
    const treeSha = git(canonical, ["rev-parse", "HEAD^{tree}"]);
    const equivalent = git(canonical, ["commit-tree", treeSha, "-p", base, "-m", "equivalent"]);
    const parent = path.join(temporary, "materialized", sha, "run-fixture");
    const tree = path.join(parent, "tree");
    fs.mkdirSync(parent, { recursive: true });
    fs.cpSync(canonical, tree, { recursive: true, filter: (source) =>
      source !== path.join(canonical, "artifacts") && source !== path.join(canonical, "node_modules") });
    fs.symlinkSync(path.join(sourceRoot, "node_modules"), path.join(tree, "node_modules"), "junction");
    fs.writeFileSync(path.join(parent, ".cleanmymap-candidate.json"), JSON.stringify({
      generated: true, cleanupRequired: true, family: "prepush-candidate", purpose: "dynamic-validation",
      key: sha, repositoryRoot: canonical, materializedRoot: parent,
    }));
    const engine = await import(pathToFileURL(path.join(tree, "scripts/ci/targeted-runtime-coverage.mjs")).href);
    const first = ["scripts/checks/first.mjs"];
    const second = ["scripts/checks/second.mjs"];
    const dynamicEnvironment = ["CMM_VALIDATION_SCOPE", "CMM_CANONICAL_REPO_ROOT", "CMM_DYNAMIC_CANDIDATE_ROOT"];
    const savedDynamicEnvironment = dynamicEnvironment.map((key) => process.env[key]);
    try {
      Object.assign(process.env, { CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE",
        CMM_CANONICAL_REPO_ROOT: canonical, CMM_DYNAMIC_CANDIDATE_ROOT: tree });
      for (const files of [first, second]) {
        engine.runTargetedRuntimeCoverage({ repositoryRoot: tree, scope: "node", files });
      }
    } finally {
      dynamicEnvironment.forEach((key, index) => {
        if (savedDynamicEnvironment[index] === undefined) delete process.env[key];
        else process.env[key] = savedDynamicEnvironment[index];
      });
    }
    fs.rmSync(parent, { recursive: true, force: true });
    const options = { repositoryRoot: canonical, evidenceRoot: canonical, candidateSha: sha, scope: "node" };
    assert.equal(validateTargetedRuntimeCoverage({ ...options, files: first }).status, "PASS");
    git(canonical, ["checkout", "--detach", equivalent]);
    const reused = validateTargetedRuntimeCoverage({ ...options, candidateSha: equivalent, files: first });
    assert.equal(reused.attestedCandidateSha, sha);
    git(canonical, ["checkout", "--detach", sha]);
    const partial = findRetainedTargetedCoverage({ ...options, files: [...first, ...second, "scripts/checks/missing.mjs"] });
    assert.equal(partial.proofs.length, 2);
    assert.deepEqual(partial.missing, ["scripts/checks/missing.mjs"]);
    const proof = validateTargetedRuntimeCoverage({ ...options, files: first });
    fs.appendFileSync(path.join(proof.root, "scripts/coverage/coverage-summary.json"), " ");
    assert.throws(() => validateTargetedRuntimeCoverage({ ...options, files: first }), /REPORT_MISMATCH/);
    const rejected = findRetainedTargetedCoverage({ ...options, files: [...first, ...second] });
    assert.deepEqual(rejected.missing, first);
    assert.ok(rejected.rejected.some((reason) => reason.includes("REPORT_MISMATCH")));
    fs.writeFileSync(path.join(canonical, "package.json"), '{"type":"module"}\n');
    git(canonical, ["add", "package.json"]);
    git(canonical, ["commit", "-qm", "configuration changed"]);
    const configured = git(canonical, ["rev-parse", "HEAD"]);
    assert.throws(() => validateTargetedRuntimeCoverage({ ...options, candidateSha: configured, files: second }), /NOT_MEASURED/);
    git(canonical, ["checkout", "--detach", sha]);
    fs.writeFileSync(path.join(canonical, "scripts/checks/first.mjs"), "export const value = () => 2;\n");
    assert.throws(() => validateTargetedRuntimeCoverage({ ...options, files: first }), /NOT_CLEAN/);
    fs.writeFileSync(path.join(canonical, "scripts/checks/first.mjs"), "export const value = () => 1;\n");
    fs.writeFileSync(path.join(canonical, "scripts/checks/first.test.mjs"),
      "import { value } from './first.mjs'; import assert from 'node:assert/strict'; assert.equal(value(), 2);\n");
    git(canonical, ["add", "scripts/checks/first.test.mjs"]);
    git(canonical, ["commit", "-qm", "failing test"]);
    const failingSha = git(canonical, ["rev-parse", "HEAD"]);
    const failingParent = path.join(temporary, "materialized", failingSha, "run-fixture");
    const failingTree = path.join(failingParent, "tree");
    fs.mkdirSync(failingParent, { recursive: true });
    fs.cpSync(canonical, failingTree, { recursive: true, filter: (source) =>
      source !== path.join(canonical, "artifacts") && source !== path.join(canonical, "node_modules") });
    fs.symlinkSync(path.join(sourceRoot, "node_modules"), path.join(failingTree, "node_modules"), "junction");
    fs.writeFileSync(path.join(failingParent, ".cleanmymap-candidate.json"), JSON.stringify({
      generated: true, cleanupRequired: true, family: "prepush-candidate", purpose: "dynamic-validation",
      key: failingSha, repositoryRoot: canonical, materializedRoot: failingParent,
    }));
    const failingEngine = await import(pathToFileURL(path.join(failingTree, "scripts/ci/targeted-runtime-coverage.mjs")).href);
    const environment = ["CMM_VALIDATION_SCOPE", "CMM_CANONICAL_REPO_ROOT", "CMM_DYNAMIC_CANDIDATE_ROOT"];
    const saved = environment.map((key) => process.env[key]);
    try {
      Object.assign(process.env, { CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE",
        CMM_CANONICAL_REPO_ROOT: canonical, CMM_DYNAMIC_CANDIDATE_ROOT: failingTree });
      assert.throws(() => failingEngine.runTargetedRuntimeCoverage({ repositoryRoot: failingTree, scope: "node", files: first }),
        /EXECUTION_FAILED:diagnostic=/);
    } finally {
      environment.forEach((key, index) => {
        if (saved[index] === undefined) delete process.env[key];
        else process.env[key] = saved[index];
      });
    }
    fs.rmSync(failingParent, { recursive: true, force: true });
    const failureDirectory = path.join(canonical, "artifacts/coverage-publication", failingSha);
    const [failure] = fs.readdirSync(failureDirectory);
    assert.match(failure, /^targeted-failure-/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(failureDirectory, failure, "diagnostic.json"))).status, "FAIL");
    assert.throws(() => validateTargetedRuntimeCoverage({ ...options, candidateSha: failingSha, files: first }), /NOT_MEASURED/);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});
