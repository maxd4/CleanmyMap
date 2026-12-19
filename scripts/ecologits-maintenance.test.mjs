import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildNpmInstallArgs, check, classifyMaintenanceState, compareModels, compareNamedRecords, isUnavailableNpmVersion, main, readReceipt, resolveInstalledPackageVersion, resolveOutputPath, validateReleaseTarget, validateSourceUrl, verifyApprovedUpdate, versionFromTag } from "./ecologits-maintenance.mjs";

test("reviewed update data must match the fetched release exactly", () => {
  const expected = { receipt: { version: "1.2.3" }, spec: { cases: [1, 2] } };
  assert.doesNotThrow(() => verifyApprovedUpdate(structuredClone(expected), expected));
  assert.throws(() => verifyApprovedUpdate({ ...expected, spec: { cases: [1, 3] } }, expected), /does not match/);
  assert.throws(() => verifyApprovedUpdate(null, expected), /does not match/);
});

test("rejects untrusted sources and output paths before access", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ecologits-path-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const credentials = new URL("https://api.github.com/x");
  credentials.username = "user";
  for (const url of ["http://api.github.com/x", "https://api.github.com.evil.test/x", credentials.href, "https://api.github.com:8443/x", "file:///tmp/x", "https://pypi.org/other"]) {
    assert.throws(() => validateSourceUrl(url), /Untrusted/);
  }
  assert.equal(validateSourceUrl("https://api.github.com/repos/example"), "https://api.github.com/repos/example");
  assert.equal(validateSourceUrl("https://pypi.org/pypi/ecologits/json"), "https://pypi.org/pypi/ecologits/json");
  assert.equal(resolveOutputPath("reports/result.json", root), path.join(root, "reports", "result.json"));
  for (const output of ["../escape.json", path.resolve(root, "outside.json"), "reports/../../escape.json"]) {
    assert.throws(() => resolveOutputPath(output, root));
  }
});

const state = (overrides = {}) => classifyMaintenanceState({
  installed: "3.1.0", locked: "3.1.0", runtimeInstalled: "3.1.0", receiptVersion: "3.1.0",
  npmLatestStable: "3.1.0", githubLatestJsReleaseVersion: "3.1.0", requestedNpmVersionInstallable: "3.1.0",
  pythonIntegrated: "0.12.0", pythonLatestPublished: "0.12.0", ...overrides,
});

test("maintenance state distinguishes JavaScript release transitions and a Python-only advance", () => {
  assert.equal(state({ installed: "3.0.4", locked: "3.0.4", runtimeInstalled: "3.0.4", receiptVersion: "3.0.4", npmLatestStable: "3.1.0" }).javascriptUpdateAvailable, true);
  const pythonOnly = state({ pythonLatestPublished: "0.13.0" });
  assert.equal(pythonOnly.pythonReferenceNewer, true);
  assert.equal(pythonOnly.javascriptUpdateAvailable, false);
  assert.equal(pythonOnly.attentionRequired, true);
});

test("maintenance state reports an unpublished GitHub release and package-receipt divergence", () => {
  const report = state({ githubLatestJsReleaseVersion: "3.2.0", requestedNpmVersionInstallable: null,
    runtimeInstalled: "3.0.4", receiptVersion: "3.0.4" });
  assert.equal(report.githubReleaseUnavailableOnNpm, true);
  assert.deepEqual(report.versionDivergence, { installedVsLock: true, receiptVsInstalled: true });
  assert.equal(report.localVersionsDiverge, true);
});

test("receipt reads observe the version written after a migration", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ecologits-receipt-"));
  const receiptPath = path.join(directory, "receipt.json");
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(receiptPath, JSON.stringify({ packageVersion: "3.0.4" }));
  assert.equal((await readReceipt(receiptPath)).packageVersion, "3.0.4");
  await fs.writeFile(receiptPath, JSON.stringify({ packageVersion: "3.1.0" }));
  const finalReceipt = await readReceipt(receiptPath);
  assert.equal(finalReceipt.packageVersion, "3.1.0");
  assert.equal(state({ installed: "3.1.0", locked: "3.1.0", runtimeInstalled: "3.1.0", receiptVersion: finalReceipt.packageVersion }).attentionRequired, false);
});

test("release resolution requires an exact npm version and matching GitHub tag", () => {
  assert.equal(versionFromTag("ecologits-v3.1.0"), "3.1.0");
  assert.equal(versionFromTag("main"), null);
  assert.doesNotThrow(() => validateReleaseTarget("3.1.0", "3.1.0", "ecologits-v3.1.0"));
  assert.throws(() => validateReleaseTarget("9.9.9", undefined, "ecologits-v9.9.9"), /not installable/);
  assert.throws(() => validateReleaseTarget("3.1.0", "3.1.0", "ecologits-v3.1.1"), /does not identify/);
  assert.equal(isUnavailableNpmVersion(new Error("GET registry failed with HTTP 404")), true);
  assert.equal(isUnavailableNpmVersion(new Error("network timeout")), false);
  assert.deepEqual(resolveInstalledPackageVersion({ receiptVersion: "3.1.0", lockVersion: "3.1.0", runtimeVersion: "3.1.0" }), {
    effective: "3.1.0", receiptMatches: true, runtimeMatchesLock: true,
  });
  assert.equal(resolveInstalledPackageVersion({ receiptVersion: "3.1.0", lockVersion: "3.1.0", runtimeVersion: "3.0.0" }).runtimeMatchesLock, false);
});

test("model comparison reports additions, removals, architecture, warning and deployment changes", () => {
  const before = { aliases: [], models: [
    { provider: "p", name: "old", architecture: { type: "dense" }, warnings: null, deployment: { tps: null } },
    { provider: "p", name: "changed", architecture: { type: "dense" }, warnings: null, deployment: { tps: null } },
  ] };
  const after = { aliases: [{ alias: "new" }], models: [
    { provider: "p", name: "new", architecture: { type: "moe" }, warnings: null, deployment: { tps: 4 } },
    { provider: "p", name: "changed", architecture: { type: "moe" }, warnings: ["model-arch-not-released"], deployment: { tps: 5 } },
  ] };
  const report = compareModels(before, after);
  assert.deepEqual(report.added, ["p/new"]);
  assert.deepEqual(report.removed, ["p/old"]);
  assert.deepEqual(report.modified, ["p/changed"]);
  assert.deepEqual(report.changedFields.map(({ field }) => field), ["architecture", "warnings", "deployment"]);
  assert.equal(report.aliasesBefore, 0);
  assert.equal(report.aliasesAfter, 1);
});

test("factor comparison reports the changed electricity region and exact prior/current value", () => {
  assert.deepEqual(compareNamedRecords(
    { electricity_mixes: [{ name: "CAF", gwp: 0 }, { name: "USA", gwp: 0.4 }] },
    { electricity_mixes: [{ name: "CAF", gwp: 0.024 }, { name: "USA", gwp: 0.4 }] },
    "electricity_mixes",
  ), { added: [], removed: [], modified: [{ name: "CAF", before: { name: "CAF", gwp: 0 }, after: { name: "CAF", gwp: 0.024 } }] });
});

test("network failures remain explicit errors and cannot appear as a successful current check", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => { throw new Error("offline fixture"); };
  await assert.rejects(check(), /offline fixture/);
});

test("release checks use only trusted origins and report scientific changes", async (t) => {
  const receipt = await readReceipt();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const requested = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    requested.push(url);
    assert.equal(options.redirect, "error");
    assert.equal(validateSourceUrl(input), url.href);
    let body;
    if (url.hostname === "registry.npmjs.org") body = { version: receipt.packageVersion };
    else if (url.hostname === "api.github.com") body = { tag_name: `ecologits-v${receipt.packageVersion}`, published_at: "2026-01-01", html_url: "https://github.com/mlco2/ecologits.js" };
    else if (url.hostname === "pypi.org") body = { info: { version: receipt.pythonVersion } };
    else if (url.pathname.endsWith("/manifest.json")) body = { reference: { version: receipt.pythonVersion, commit: receipt.scientificSha }, specVersion: receipt.specificationVersion, vectors: [{ kind: "scalar" }] };
    else if (url.pathname.endsWith("/estimator.json")) body = { cases: [{ name: "scalar", expected: { energy: { value: 1 } } }] };
    else if (url.pathname.endsWith("/models.json")) body = { models: [{ provider: "test", name: "model", architecture: { type: "dense" } }], aliases: [] };
    else if (url.pathname.endsWith("/electricity_mixes.json")) body = { electricity_mixes: [{ name: "FR", gwp: 0.1 }] };
    else if (url.pathname.endsWith("/llm.py")) return new Response("FACTOR = 1\n");
    else throw new Error(`Unexpected fixture URL: ${url}`);
    return Response.json(body);
  };
  const report = await check();
  assert.equal(report.receiptVersion, receipt.packageVersion);
  assert.equal(report.science.sha, receipt.scientificSha);
  assert.equal(report.architecturesFactorsWarnings.sharedScalarVectors, 1);
  assert.equal(report.architecturesFactorsWarnings.numericalResultChanged, false);
  assert.deepEqual(report.architecturesFactorsWarnings.factors.pythonCoefficients, []);
  assert.ok(requested.some(url => url.hostname === "raw.githubusercontent.com"));
});

test("an invalid GitHub release tag fails closed", async (t) => {
  const receipt = await readReceipt();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "registry.npmjs.org") return Response.json({ version: receipt.packageVersion });
    if (url.hostname === "api.github.com") return Response.json({ tag_name: "main" });
    if (url.hostname === "pypi.org") return Response.json({ info: { version: receipt.pythonVersion } });
    throw new Error("Unexpected request after invalid tag");
  };
  await assert.rejects(check(), /not a stable semantic version/);
});

test("update rejects invalid arguments and paths before contacting release services", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => { throw new Error("network must not be reached"); };
  await assert.rejects(main([]), /Use check or update/);
  await assert.rejects(main(["update", "--version=latest"]), /Use --version/);
  await assert.rejects(main(["update", "--version=3.1.0"]), /Use --approved-bundle/);
  await assert.rejects(main(["update", "--version=3.1.0", "--approved-bundle=../outside.json"]), /path|escape|root|within/i);
  await assert.rejects(main(["update", "--version=3.1.0", "--approved-bundle=missing-ecologits-test-bundle.json"]), /ENOENT|not found/i);
});

test("builds exact npm install arguments and rejects shell metacharacters", () => {
  assert.deepEqual(buildNpmInstallArgs("1.2.3", "@scope/pkg", "linux"), ["install", "--workspace=apps/web", "--save-exact", "@scope/pkg@1.2.3"]);
  assert.deepEqual(buildNpmInstallArgs("1.2.3", "@scope/pkg", "win32"), ["/d", "/s", "/c", "npm.cmd install --workspace=apps/web --save-exact @scope/pkg@1.2.3"]);
  assert.throws(() => buildNpmInstallArgs("1.2.3", "pkg & other", "win32"), /Invalid npm/);
  assert.throws(() => buildNpmInstallArgs("1.2.3 & other", "pkg", "win32"), /Invalid npm/);
});
