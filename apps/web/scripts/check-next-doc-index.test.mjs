import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { inspectNextDocIndex } from "./check-next-doc-index.mjs";

const agentText = `## Next.js local docs index\nApp: \`app/index.md\`\nSecurity: \`app/guides/data-security.md\`\n\n## Other section\nNot indexed: \`app/missing.md\`\n`;

function withFixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "next-doc-index-"));
  try { run(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test("accepts indexed installed docs and resolves from the repository root", () => {
  withFixture((root) => {
    for (const file of ["app/index.md", "app/guides/data-security.md"]) {
      const target = path.join(root, "node_modules/next/dist/docs", file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "fixture");
    }
    const result = inspectNextDocIndex(root, agentText);
    assert.equal(result.count, 2);
    assert.deepEqual(result.outsideDocs, []);
    assert.deepEqual(result.missing, []);
    assert.equal(
      path.resolve(root, "apps/web", "../../node_modules/next/dist/docs/app/index.md"),
      path.resolve(root, "node_modules/next/dist/docs/app/index.md"),
    );
  });
});

test("reports missing indexed docs and rejects paths outside the installed docs", () => {
  withFixture((root) => {
    const text = "## Next.js local docs index\nMissing: `app/missing.md`\nEscape: `app/../../../apps/mobile/AGENTS.md`\n";
    const result = inspectNextDocIndex(root, text);
    assert.deepEqual(result.missing.map(({ target }) => target), ["app/missing.md"]);
    assert.deepEqual(result.outsideDocs.map(({ target }) => target), ["app/../../../apps/mobile/AGENTS.md"]);
  });
});
