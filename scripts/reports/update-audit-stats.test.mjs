import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";

function createFixture(t) {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "audit-stats-test-")));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const reports = path.join(root, "scripts", "reports");
    const ci = path.join(root, "scripts", "ci");
    for (const dir of [reports, ci, path.join(root, "apps", "web", "src"), path.join(root, "apps", "web", "public")]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const sourceReports = path.dirname(fileURLToPath(import.meta.url));
    fs.copyFileSync(path.join(sourceReports, "update-audit-stats.mjs"), path.join(reports, "update-audit-stats.mjs"));
    fs.copyFileSync(path.join(sourceReports, "../ci/git-executable.mjs"), path.join(ci, "git-executable.mjs"));
    fs.copyFileSync(path.join(sourceReports, "../ci/safe-paths.mjs"), path.join(ci, "safe-paths.mjs"));
    fs.writeFileSync(path.join(reports, "impact-report-files.mjs"), "export const readImpactReportDocuments = () => [];\n");
    const git = gitExecutable();
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    const gitEnv = { ...cleanEnv, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(root, "no-global-config") };
    const runGit = (args) => execFileSync(git, args, { cwd: root, env: gitEnv, stdio: "pipe" });
    runGit(["init", "--quiet", "--template="]);
    fs.writeFileSync(path.join(root, "fixture.txt"), "fixture\n");
    runGit(["add", "fixture.txt"]);
    runGit(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "fixture"]);
    const stats = () => JSON.parse(execFileSync(process.execPath, [path.join(reports, "update-audit-stats.mjs")], {
      cwd: root, env: gitEnv, encoding: "utf8", timeout: 15000,
    }));
    return { root, stats };
}

test("reports audit statistics without obsolete time estimates", (t) => {
    const fixture = createFixture(t);
    const stats = fixture.stats();
    assert.equal(stats.git.commitCount, 1);
    assert.equal(stats.git.insertions, 1);
    assert.equal(Object.hasOwn(stats, "weeks"), false);
});

test("counts untracked regular files in the checkout and excludes generated directories", (t) => {
  const { root, stats } = createFixture(t);
  const before = stats();
  fs.writeFileSync(path.join(root, "untracked.ts"), "const value = 1;\n");
  fs.mkdirSync(path.join(root, "build"));
  fs.writeFileSync(path.join(root, "build", "ignored.ts"), "ignored\n");
  const after = stats();
  assert.equal(after.repo.files, before.repo.files + 1);
  assert.equal(after.repo.grouped["TypeScript / React"].files, before.repo.grouped["TypeScript / React"].files + 1);
  assert.deepEqual(after.git, before.git);
});

test("counts regular checkout files while excluding directories and symbolic links", (t) => {
  const { root, stats } = createFixture(t);
  const web = path.join(root, "apps/web/src");
  const publicDir = path.join(root, "apps/web/public");
  fs.writeFileSync(path.join(web, "page.tsx"), '"use client";\nfetch("/api");\n');
  fs.writeFileSync(path.join(publicDir, "image.png"), Buffer.alloc(20, 1));
  const before = stats();
  assert.equal(before.webSrc.files, 1);
  assert.equal(before.webSrc.useClientFiles, 1);
  assert.equal(before.webSrc.fetchUsages, 1);
  assert.equal(before.raster.png, 1);
  assert.equal(before.raster.maxSizeBytes, 20);
  for (const dir of [path.join(root, "node_modules"), path.join(web, "dist")]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "ignored.ts"), '"use client"; fetch("/ignored");');
  }
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "audit-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, "external.ts"), '"use client"; fetch("/external");');
  fs.writeFileSync(path.join(outside, "external.png"), Buffer.alloc(1000));
  try {
    fs.symlinkSync(path.join(web, "page.tsx"), path.join(web, "internal.tsx"), "file");
    fs.symlinkSync(path.join(outside, "external.ts"), path.join(web, "external.ts"), "file");
    fs.symlinkSync(outside, path.join(web, "linked-directory"), "dir");
    fs.symlinkSync(path.join(outside, "missing.ts"), path.join(web, "broken.ts"), "file");
    fs.symlinkSync(path.join(outside, "external.png"), path.join(publicDir, "linked.png"), "file");
  } catch (error) {
    if (["EPERM", "EACCES", "ENOTSUP"].includes(error.code)) {
      t.skip("Symbolic links unavailable on this filesystem");
      return;
    }
    throw error;
  }
  assert.deepEqual(stats(), before);
});

test("ignores special files without opening them", (t) => {
  if (process.platform === "win32") {
    t.skip("Named pipes cannot be created as filesystem FIFOs on Windows");
    return;
  }
  const { root, stats } = createFixture(t);
  const before = stats();
  try {
    execFileSync("mkfifo", [path.join(root, "apps/web/src/pipe.ts")]);
    execFileSync("mkfifo", [path.join(root, "apps/web/public/pipe.png")]);
  } catch (error) {
    if (error.code === "ENOENT") {
      t.skip("mkfifo unavailable");
      return;
    }
    throw error;
  }
  assert.deepEqual(stats(), before);
});
