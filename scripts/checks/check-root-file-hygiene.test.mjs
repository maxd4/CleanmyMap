import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";

import {
  allowedRootDirectories,
  findForbiddenRootDirectories,
  findForbiddenTrackedPaths,
  getTrackedFilesForHygiene,
  validateRootFileHygiene,
  localOnlyRootDirectories,
  localOnlyTrackedPrefixes,
  trackedCanonicalRootDirectories,
  trackedTransitionalRootDirectories,
  versionableRootFiles,
} from "./check-root-file-hygiene.mjs";
import { createFilesystemRepositoryView } from "./repository-view.mjs";

function writeFile(root, relativePath, content) {
  const target = path.join(root, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

test("root directory contract accepts canonical directories", () => {
  assert.deepEqual(findForbiddenRootDirectories(trackedCanonicalRootDirectories), []);
  assert.deepEqual(
    findForbiddenRootDirectories(trackedTransitionalRootDirectories),
    [],
  );
  assert.ok(trackedCanonicalRootDirectories.includes("evals"));
  assert.deepEqual(findForbiddenRootDirectories(["evals", "unknown-root"]), ["unknown-root"]);
  assert.ok(allowedRootDirectories.includes("artifacts"));
  assert.ok(allowedRootDirectories.includes(".bat"));
  assert.ok(allowedRootDirectories.includes(".local"));
  assert.ok(allowedRootDirectories.includes("apps"));
  assert.equal(allowedRootDirectories.includes("companion-app"), false);
});

test("linked worktree metadata file is allowed at the repository root", () => {
  const result = validateRootFileHygiene({
    rootFiles: () => [".git", "LICENSE"],
    rootDirectories: () => [],
  });
  assert.deepEqual(result.forbidden, []);
});

test("the published root skills lock is allowed while unknown root files remain rejected", () => {
  assert.equal(versionableRootFiles.has("skills-lock.json"), true);

  const result = validateRootFileHygiene({
    mode: "git",
    listFiles: () => ["README.md", "skills-lock.json", "unknown-root.txt"],
    rootFiles: () => ["README.md", "skills-lock.json", "unknown-root.txt"],
    rootDirectories: () => [],
  });

  assert.deepEqual(result.forbidden, ["unknown-root.txt"]);
});

test("the root Gitleaks configuration is allowed while unknown root files remain rejected", () => {
  assert.equal(versionableRootFiles.has(".gitleaks.toml"), true);

  const candidateFiles = ["README.md", ".gitleaks.toml", "unknown-root.txt"];
  const result = validateRootFileHygiene({
    mode: "git",
    listFiles: () => candidateFiles,
    rootFiles: () => candidateFiles,
    rootDirectories: () => [],
  });

  assert.deepEqual(result.forbidden, ["unknown-root.txt"]);
});

test("root GEMINI.md entry point is allowed while unknown root files remain rejected", () => {
  assert.equal(versionableRootFiles.has("GEMINI.md"), true);

  const result = validateRootFileHygiene({
    mode: "git",
    listFiles: () => ["README.md", "GEMINI.md", "unknown-root.txt"],
    rootFiles: () => ["README.md", "GEMINI.md", "unknown-root.txt"],
    rootDirectories: () => [],
  });

  assert.deepEqual(result.forbidden, ["unknown-root.txt"]);
});

test("unsupported .codexignore is not an allowed root configuration", () => {
  assert.equal(versionableRootFiles.has(".codexignore"), false);

  const result = validateRootFileHygiene({
    mode: "git",
    listFiles: () => ["README.md", ".codexignore"],
    rootFiles: () => ["README.md", ".codexignore"],
    rootDirectories: () => [],
  });

  assert.deepEqual(result.forbidden, [".codexignore"]);
});

test("SonarQube configuration is allowed while unknown root files remain rejected in Git and filesystem views", (t) => {
  assert.equal(versionableRootFiles.has("sonar-project.properties"), true);

  const candidateFiles = ["README.md", "sonar-project.properties", "unknown-root.txt"];
  const gitResult = validateRootFileHygiene({
    mode: "git",
    listFiles: () => candidateFiles,
    rootFiles: () => candidateFiles,
    rootDirectories: () => [],
  });
  assert.deepEqual(gitResult.forbidden, ["unknown-root.txt"]);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-root-hygiene-sonar-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, "README.md", "fixture\n");
  writeFile(root, "sonar-project.properties", "sonar.projectKey=fixture\n");
  writeFile(root, "unknown-root.txt", "unexpected\n");
  execFileSync("git", ["add", "--", "README.md", "sonar-project.properties", "unknown-root.txt"], {
    cwd: root,
  });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "fixture",
  ], { cwd: root });

  const filesystemResult = validateRootFileHygiene(
    createFilesystemRepositoryView(root),
    { repositoryRoot: root },
  );
  assert.deepEqual(filesystemResult.forbidden, ["unknown-root.txt"]);
  assert.deepEqual(filesystemResult.forbiddenTrackedPaths, []);
});

test("Windows launchers are rejected at the root and the canonical .bat directory is local-only", () => {
  const wrappers = [
    ".aLANCER_SITE_LOCAL_ROLE_BENEVOLE.bat",
    ".aLANCER_SITE_LOCAL_ROLE_MAX.bat",
    "LANCER_APP_MOBILE_WEB.bat",
    "LANCER_APP_MOBILE_ANDROID.bat",
    "INSTALLER_APP_MOBILE_ANDROID.bat",
    "TESTER_APP_MOBILE.bat",
  ];
  const gitView = {
    mode: "git",
    listFiles: () => wrappers,
    rootFiles: () => wrappers,
    rootDirectories: () => [],
  };

  const result = validateRootFileHygiene(gitView);
  assert.deepEqual(result.forbidden, wrappers);
  assert.equal(wrappers.every((file) => versionableRootFiles.has(file)), false);
  assert.deepEqual(findForbiddenRootDirectories([".bat", ".local"]), []);
});

test("root directory contract accepts local-only directories when untracked", () => {
  assert.deepEqual(findForbiddenRootDirectories(localOnlyRootDirectories), []);
});

test("root directory contract rejects an unknown directory", () => {
  assert.deepEqual(findForbiddenRootDirectories([".artifacts", "unknown-root"]), [
    ".artifacts",
    "unknown-root",
  ]);
});

test("root directory contract always rejects work", () => {
  assert.deepEqual(findForbiddenRootDirectories(["work"]), ["work"]);
  assert.equal(allowedRootDirectories.includes("work"), false);
  assert.equal(localOnlyRootDirectories.includes("work"), false);

  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const rootIgnoreRules = fs.readFileSync(path.join(repositoryRoot, ".gitignore"), "utf8");
  assert.equal(rootIgnoreRules.split(/\r?\n/).some((line) => /^\s*\/?work\/?\s*$/.test(line)), false);
});

test("local-only tracking guard rejects every local-only root directory", () => {
  assert.deepEqual(
    localOnlyTrackedPrefixes,
    localOnlyRootDirectories.map((directory) => `${directory}/`),
  );

  assert.deepEqual(
    findForbiddenTrackedPaths([
      "README.md",
      "artifacts/validation/report.json",
      ".bat/TESTER_APP_MOBILE.bat",
      ".local/root-wrappers/TESTER_APP_MOBILE.bat",
      "backups/example.json",
      "scratch/tool.py",
      ".codex-remote-attachments/session/image.jpg",
      "artifacts/local-output.log",
      ".gitnexus/index.json",
      ".playwright-mcp/session.json",
      ".vercel/project.json",
      "node_modules/package/index.js",
      "scripts/checks/check-root-file-hygiene.mjs",
    ]),
    [
      "artifacts/validation/report.json",
      ".bat/TESTER_APP_MOBILE.bat",
      ".local/root-wrappers/TESTER_APP_MOBILE.bat",
      "backups/example.json",
      "scratch/tool.py",
      ".codex-remote-attachments/session/image.jpg",
      "artifacts/local-output.log",
      ".gitnexus/index.json",
      ".playwright-mcp/session.json",
      ".vercel/project.json",
      "node_modules/package/index.js",
    ],
  );
});

test("filesystem mode distinguishes physical artifacts from tracked artifacts", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-root-hygiene-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, ".gitignore", "artifacts/\n");
  writeFile(root, "README.md", "fixture\n");
  writeFile(root, "artifacts/local-output.json", "ignored local output\n");
  execFileSync("git", ["add", "--", ".gitignore", "README.md"], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "fixture",
  ], { cwd: root });

  const view = createFilesystemRepositoryView(root);
  const allowed = validateRootFileHygiene(view, { repositoryRoot: root });
  assert.deepEqual(allowed.forbiddenTrackedPaths, []);
  assert.deepEqual(getTrackedFilesForHygiene(view, root), [".gitignore", "README.md"]);

  writeFile(root, "artifacts/tracked-output.json", "tracked output\n");
  execFileSync("git", ["add", "-f", "--", "artifacts/tracked-output.json"], { cwd: root });
  const blocked = validateRootFileHygiene(
    createFilesystemRepositoryView(root),
    { repositoryRoot: root },
  );
  assert.deepEqual(blocked.forbiddenTrackedPaths, ["artifacts/tracked-output.json"]);
});

test("filesystem mode still reports unknown root directories", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-root-hygiene-roots-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, ".gitignore", "artifacts/\n");
  writeFile(root, "README.md", "fixture\n");
  writeFile(root, "artifacts/local-output.json", "ignored local output\n");
  writeFile(root, "reports/local-report.json", "local report\n");
  writeFile(root, "work/local-work.txt", "local work\n");
  execFileSync("git", ["add", "--", ".gitignore", "README.md"], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "fixture",
  ], { cwd: root });

  const result = validateRootFileHygiene(
    createFilesystemRepositoryView(root),
    { repositoryRoot: root },
  );
  assert.deepEqual(result.forbiddenTrackedPaths, []);
  assert.deepEqual(result.forbiddenRootDirectories, ["reports", "work"]);
});

test("filesystem mode detects an ignored, untracked root work directory", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-root-hygiene-work-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, ".gitignore", "/work/\n/artifacts/\n");
  writeFile(root, "README.md", "fixture\n");
  writeFile(root, "work/local-work.txt", "ignored local work\n");
  execFileSync("git", ["add", "--", ".gitignore", "README.md"], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "fixture",
  ], { cwd: root });

  const result = validateRootFileHygiene(
    createFilesystemRepositoryView(root),
    { repositoryRoot: root },
  );
  assert.deepEqual(result.forbiddenRootDirectories, ["work"]);
  assert.deepEqual(result.forbiddenTrackedPaths, []);
});

test("Git ref mode keeps every file in the candidate tree tracked", () => {
  const gitView = {
    mode: "git",
    listFiles: () => ["artifacts/from-candidate.json"],
    rootFiles: () => [],
    rootDirectories: () => ["artifacts"],
  };
  const result = validateRootFileHygiene(gitView);
  assert.deepEqual(result.forbiddenTrackedPaths, ["artifacts/from-candidate.json"]);
});

test("Ruff cache directory is local-only and forbidden if tracked by Git", () => {
  assert.ok(localOnlyRootDirectories.includes(".ruff_cache"));
  assert.ok(allowedRootDirectories.includes(".ruff_cache"));
  assert.deepEqual(findForbiddenRootDirectories([".ruff_cache"]), []);
  assert.deepEqual(
    findForbiddenTrackedPaths([".ruff_cache/0.17.8/cache"]),
    [".ruff_cache/0.17.8/cache"],
  );
});
