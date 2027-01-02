import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { analyzeBundleHotspots } from "./check-bundle-hotspots.mjs";

const SCRIPT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "check-bundle-hotspots.mjs");

function makeFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bundle hotspots "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (relative, content) => {
    const destination = path.join(root, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, content, "utf8");
  };
  return { root, write };
}

test("flags server and heavy imports only in use-client modules", (t) => {
  const fixture = makeFixture(t);
  fixture.write("apps/web/src/components/client.tsx", `
    "use client";
    import { readFileSync } from "node:fs";
    import "server-only";
    import { getSupabaseServerClient } from "@/lib/supabase/server";
    import * as z from "zod";
    import data from "./large.json";
    export const view = [readFileSync, getSupabaseServerClient, z, data];
  `);
  fixture.write("apps/web/src/components/server.tsx", `
    import { readFileSync } from "node:fs";
    import "server-only";
    export const view = readFileSync;
  `);
  fixture.write("apps/web/src/components/large.json", JSON.stringify({ payload: "x".repeat(2048) }));
  fixture.write("apps/web/src/components/safe-client.tsx", `
    "use client";
    import { z } from "zod";
    import data from "./small.json";
    export const view = [z, data];
  `);
  fixture.write("apps/web/src/components/small.json", "{\"ok\":true}\n");

  const report = analyzeBundleHotspots(fixture.root, { jsonThresholdKb: 1 });
  assert.equal(report.scannedFiles, 2);
  assert.deepEqual(report.findings.map((finding) => finding.rule).sort(), [
    "LARGE_JSON_IN_CLIENT",
    "NODE_BUILTIN_IN_CLIENT",
    "SERVER_ONLY_IN_CLIENT",
    "SUPABASE_SERVER_IN_CLIENT",
    "ZOD_NAMESPACE_IMPORT",
  ]);
  assert.ok(report.findings.every((finding) => finding.file === "apps/web/src/components/client.tsx"));
});

test("supports a JSON CLI report from the repository path containing spaces", () => {
  const cli = spawnSync(process.execPath, [SCRIPT_PATH, "--json", "--json-threshold-kb=64"], {
    cwd: path.dirname(SCRIPT_PATH),
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    timeout: 15000,
  });
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  const report = JSON.parse(cli.stdout);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.jsonThresholdKb, 64);
  assert.match(cli.stderr, /BUNDLE_HOTSPOTS/u);
});
