import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runQualityFileIndexCli } from "./quality-index-cli.mjs";

test("la consultation zones lit un index offline, applique les filtres et n'appelle pas le générateur", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-zone-cli-"));
  const indexPath = path.join(dir, "index.json");
  fs.writeFileSync(indexPath, JSON.stringify({ marker: true }));
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(line);
  let generated = false;
  try {
    await runQualityFileIndexCli({
      args: ["--zones", `--index=${indexPath}`, "--runtime=web", "--domain=actions", "--json"],
      generate: () => { generated = true; throw new Error("must not generate"); },
      buildZones: (index, filters) => ({ schemaVersion: 1, candidateSha: index.marker ? "sha" : null, filters }),
    });
  } finally {
    console.log = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(generated, false);
  assert.deepEqual(JSON.parse(lines[0]), { schemaVersion: 1, candidateSha: "sha", filters: { runtime: "web", domain: "actions", subdomain: null, zone: null } });
});
