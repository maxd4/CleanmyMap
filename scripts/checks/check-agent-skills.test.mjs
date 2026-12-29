import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { describe, it } from "node:test";
import os from "node:os";
import path from "node:path";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-agent-skills-"));
  const dir = path.join(root, ".agents", "skills", "fixture-skill");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: fixture-skill\ndescription: Use for a representative trigger when a CleanMyMap repository task needs a focused, repeatable workflow with verified owners.\ncategory: workflow\nrisk: low\nsource: local\n---\n\nRead [owner](OWNER.md) when needed.\n");
  fs.writeFileSync(path.join(dir, "OWNER.md"), "canonical\n");
  return root;
}
function run(root) {
  try { return { status: 0, output: execFileSync(process.execPath, [path.join(process.cwd(), "scripts/checks/check-agent-skills.mjs")], { cwd: root, encoding: "utf8" }) }; }
  catch (error) { return { status: error.status ?? 1, output: `${error.stdout ?? ""}${error.stderr ?? ""}` }; }
}
function readPrePushGuardBundle(root) {
  return [
    "pre_push_guard.ps1",
    "pre_push_guard-inputs.ps1",
    "pre_push_guard-checks.ps1",
  ].map((file) => fs.readFileSync(path.join(root, "scripts/ci", file), "utf8")).join("\n");
}
describe("canonical agent skill catalog", () => {
  it("accepts one native .agents/skills catalog and resolved references", () => {
    const root = fixture();
    try { const result = run(root); assert.equal(result.status, 0); assert.match(result.output, /1 skills; \.agents\/skills/); }
    finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("rejects malformed or mismatched manifests and out-of-range descriptions", () => {
    const root = fixture();
    try { fs.writeFileSync(path.join(root, ".agents/skills/fixture-skill/SKILL.md"), "---\nname: wrong\ndescription: too short\n---\n"); const result = run(root); assert.notEqual(result.status, 0); assert.match(result.output, /manifest name must match/); assert.match(result.output, /15–30 words/); }
    finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("rejects unresolved local references", () => {
    const root = fixture();
    try { fs.writeFileSync(path.join(root, ".agents/skills/fixture-skill/SKILL.md"), fs.readFileSync(path.join(root, ".agents/skills/fixture-skill/SKILL.md"), "utf8").replace("OWNER.md", "MISSING.md")); const result = run(root); assert.notEqual(result.status, 0); assert.match(result.output, /unresolved local reference/); }
    finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("rejects obsolete mirrors, nested skills and nested lock files", () => {
    const root = fixture();
    try { fs.mkdirSync(path.join(root, ".codex/skills/legacy"), { recursive: true }); fs.writeFileSync(path.join(root, ".codex/skills/legacy/SKILL.md"), "legacy"); fs.mkdirSync(path.join(root, "apps/web/.agents/skills/vendor"), { recursive: true }); fs.writeFileSync(path.join(root, "apps/web/.agents/skills/vendor/SKILL.md"), "vendor"); fs.writeFileSync(path.join(root, "apps/web/skills-lock.json"), "{}"); const result = run(root); assert.notEqual(result.status, 0); assert.match(result.output, /obsolete \.codex\/skills/i); assert.match(result.output, /Nested agent skill/); assert.match(result.output, /Nested skills-lock/); }
    finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("keeps active CI, package, and pre-push consumers on the canonical checker", () => {
    const root = path.resolve(process.cwd());
    const legacy = "check-agent-skill-" + "mirrors.mjs";
    const consumers = [
      ".github/workflows/ci.yml",
      "package.json",
      "scripts/ci/pre_push_guard.ps1",
    ];
    for (const relativePath of consumers) {
      const source = relativePath === "scripts/ci/pre_push_guard.ps1"
        ? readPrePushGuardBundle(root)
        : fs.readFileSync(path.join(root, relativePath), "utf8");
      assert.equal(source.includes(legacy), false, `${relativePath} must not call the removed mirror checker`);
      assert.match(source, /check-agent-skills\.mjs/, `${relativePath} must call the canonical catalog checker`);
    }
  });
  it("keeps distinct discovery triggers for security, Supabase, architecture, UI, mobile, and publication", () => {
    const root = path.resolve(process.cwd());
    const triggers = {
      "cleanmymap-security": /secrets|security threat analysis/i,
      "cleanmymap-supabase": /Supabase, PostgreSQL, migrations, RLS/i,
      "cleanmymap-architecture": /architecture and refactoring|architecture and refactoring/i,
      "cleanmymap-ui-testing": /browser interaction, Playwright, visual evidence/i,
      "cleanmymap-mobile": /Expo app, GPS missions, Clerk identity/i,
      "cleanmymap-release-ci": /CI, hooks, canonical Git publication/i,
    };
    for (const [name, trigger] of Object.entries(triggers)) {
      const source = fs.readFileSync(path.join(root, ".agents/skills", name, "SKILL.md"), "utf8");
      const description = source.match(/^description:\s*(.+)$/m)?.[1] ?? "";
      assert.match(description, trigger, `${name} must remain discoverable for its representative request`);
    }
  });
});
