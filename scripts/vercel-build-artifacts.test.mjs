import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { inspectVercelBuildArtifacts } from "./vercel-build-artifacts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("measures generated routes, artifact classes, source maps and build trace duration", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-vercel-build-audit-"));
  const put = (relative, content) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  try {
    put(".next/app-path-routes-manifest.json", JSON.stringify({ "/": "app/page.js", "/api/health": "app/api/health/route.js" }));
    put(".next/prerender-manifest.json", JSON.stringify({ routes: { "/": {}, "/about": {} }, dynamicRoutes: { "/actions/[id]": {} } }));
    put(".next/server/app/page.js", "server bundle");
    put(".next/static/chunks/app.js", "client chunk");
    put(".next/static/chunks/app.js.map", "source map");
    put("public/logo.svg", "public asset");
    put(".next/trace", `${JSON.stringify([{ startTime: 1000, duration: 5000 }])}\n`);

    const result = inspectVercelBuildArtifacts(path.join(root, ".next"));
    assert.equal(result.generatedRoutes, 2);
    assert.equal(result.prerenderedRoutes, 2);
    assert.equal(result.dynamicRoutes, 1);
    assert.equal(result.server.files, 1);
    assert.equal(result.staticAssets.files, 2);
    assert.equal(result.sourceMaps.files, 1);
    assert.equal(result.deploymentSourceMaps.files, 1);
    assert.equal(result.buildDurationMs, 5);
    assert.equal(result.deploymentStorageEstimateBytes, result.server.bytes + result.staticAssets.bytes + result.publicAssets.bytes - result.deploymentSourceMaps.bytes);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rejects incomplete build output instead of reporting partial metrics as complete", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-vercel-build-audit-incomplete-"));
  try {
    assert.throws(() => inspectVercelBuildArtifacts(root), /Missing Next build manifest/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("runs measurements before source map cleanup and keeps Git deployments disabled", () => {
  const webPackage = JSON.parse(fs.readFileSync(path.join(repoRoot, "apps/web/package.json"), "utf8"));
  const vercelConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, "apps/web/vercel.json"), "utf8"));
  const auditPosition = webPackage.scripts.build.indexOf("check:vercel-build-artifacts");
  const uploadPosition = webPackage.scripts.build.indexOf("upload-sentry-sourcemaps.mjs");

  assert.ok(auditPosition >= 0 && uploadPosition > auditPosition);
  assert.equal(vercelConfig.git?.deploymentEnabled, false);
});
