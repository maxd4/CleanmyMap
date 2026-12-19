import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";

test("reports audit statistics without obsolete time estimates", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-stats-test-"));
  try {
    const reports = path.join(root, "scripts", "reports");
    const ci = path.join(root, "scripts", "ci");
    for (const dir of [reports, ci, path.join(root, "apps", "web", "src"), path.join(root, "apps", "web", "public")]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const sourceReports = path.dirname(fileURLToPath(import.meta.url));
    fs.copyFileSync(path.join(sourceReports, "update-audit-stats.mjs"), path.join(reports, "update-audit-stats.mjs"));
    fs.copyFileSync(path.join(sourceReports, "../ci/git-executable.mjs"), path.join(ci, "git-executable.mjs"));
    fs.writeFileSync(path.join(reports, "impact-report-files.mjs"), "export const readImpactReportDocuments = () => [];\n");
    const git = gitExecutable();
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    const gitEnv = { ...cleanEnv, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(root, "no-global-config") };
    const runGit = (args) => execFileSync(git, args, { cwd: root, env: gitEnv, stdio: "pipe" });
    runGit(["init", "--quiet", "--template="]);
    fs.writeFileSync(path.join(root, "fixture.txt"), "fixture\n");
    runGit(["add", "fixture.txt"]);
    runGit(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "fixture"]);
    const output = execFileSync(process.execPath, [path.join(reports, "update-audit-stats.mjs")], {
      cwd: root, env: gitEnv, encoding: "utf8",
    });
    const stats = JSON.parse(output);
    assert.equal(stats.git.commitCount, 1);
    assert.equal(stats.git.insertions, 1);
    assert.equal(Object.hasOwn(stats, "weeks"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
