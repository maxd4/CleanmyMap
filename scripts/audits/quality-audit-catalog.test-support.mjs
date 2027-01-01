import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const expected = {
  architecture: ["architecture-boundary", "public-facades", "scope-integrity", "file-naming", "path-integrity", "cycles", "structure", "modularity", "top-heavy", "over-fragmentation"],
  code: ["file-naming", "cycles", "top-heavy", "dead-code", "over-fragmentation", "duplication", "complexity", "maintainability", "type-safety", "workspace-lint"],
  testing: ["duplication", "coverage", "module-test-metrics", "identical-tests", "mutation", "testability", "coverage-duplication"],
  debt: ["modularity", "hotspots", "testability", "documentation-maintainability", "debt-prioritization"],
  integrity: ["architecture-boundary", "public-facades", "root-hygiene", "stack-doc-drift", "scope-integrity", "file-naming", "path-integrity", "documentation-governance", "reference-drift", "route-drift", "quality-integrity"],
  documentation: ["documentation-maintainability", "documentation-governance", "stack-doc-drift", "reference-drift", "route-drift"],
  ui: ["complexity", "maintainability", "ui-density"],
  "complexity-top-heavy": ["complexity", "top-heavy", "over-fragmentation"],
};

export function createWebSourceFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-type-selection-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: "pipe" }).trim();
  git("init");
  const file = "apps/web/src/example.ts";
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), "export const example = 1;\n");
  git("add", file);
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture");
  return { root, file, sha: git("rev-parse", "HEAD") };
}
