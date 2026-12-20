import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { cachedQualityAnalysis, qualityInputIdentity } from "./quality-analysis-cache.mjs";

test("reuse binds working bytes, configuration, dependencies and rejects corrupt entries", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-cache-"));
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), value);
  };
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  try {
    git("init");
    write("src/a.ts", "export const a = 1;");
    write("scripts/knip.json", "{}");
    write("node_modules/tool/index.js", "module.exports = 1;");
    write(".gitignore", "node_modules/\nartifacts/\n");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture");
    let calls = 0;
    const run = () => cachedQualityAnalysis({ root, kind: "knip", calculate: () => ({ count: ++calls }) });
    const first = run();
    assert.equal(first.cache.status, "MISS");
    assert.deepEqual(run().value, first.value);
    assert.equal(calls, 1);
    write("src/a.ts", "export const a = 2;");
    assert.equal(run().cache.status, "MISS");
    write("scripts/knip.json", '{"changed":true}');
    assert.equal(run().cache.status, "MISS");
    write("node_modules/tool/index.js", "module.exports = 2;");
    const changed = run();
    assert.equal(changed.cache.status, "MISS");
    write("artifacts/quality-analysis-cache/knip-" + changed.cache.key + ".json", "broken");
    assert.equal(run().cache.status, "MISS");
    write("src/new.ts", "export const b = 1;");
    assert.equal(run().cache.status, "MISS");
    fs.rmSync(path.join(root, "node_modules"), { recursive: true });
    assert.equal(qualityInputIdentity(root, "knip"), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
