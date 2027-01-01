import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { analyzeSources, OVER_FRAGMENTATION_CONFIG } from "./over-fragmentation-diagnostic.mjs";

const find = (report, rule, name) => report.findings.find((finding) => finding.rule === rule && finding.function === name);

test("detects a single-use trivial helper, preserving named business predicates", () => {
  const report = analyzeSources(new Map([["apps/web/src/example.ts", `
    function getUserName(user) { return user.name; }
    function caller(user) { return getUserName(user); }
    function isExpired(expiresAt) { return Date.now() >= expiresAt; }
  `]]));
  assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", "getUserName")?.confidence, "medium");
  assert.equal(find(report, "TRIVIAL_WRAPPER", "getUserName"), undefined);
  assert.equal(find(report, "TRIVIAL_WRAPPER", "isExpired"), undefined);
});

test("detects one complete three-delegation forwarding chain", () => {
  const report = analyzeSources(new Map([["apps/web/src/data.ts", `
    function loadActions(id) { return fetchActions(id); }
    function fetchActions(id) { return retrieveActions(id); }
    function retrieveActions(id) { return repository.findAll(id); }
    function useActions(id) { const result = loadActions(id); return result; }
  `]]));
  const chainFindings = report.findings.filter((finding) => finding.rule === "FORWARDING_CHAIN");
  assert.equal(chainFindings.length, 1);
  assert.deepEqual(find(report, "FORWARDING_CHAIN", "loadActions")?.callChain, ["loadActions", "fetchActions", "retrieveActions", "repository.findAll"]);
});

test("does not mark transformed wrappers as trivial", () => {
  const report = analyzeSources(new Map([["apps/web/src/example.ts", `function withPrefix(value) { return normalize(value.trim()); }`]]));
  assert.equal(find(report, "TRIVIAL_WRAPPER", "withPrefix"), undefined);
});

test("keeps documented no-op implementations excluded", () => {
  const report = analyzeSources(new Map([["apps/web/src/contracts.ts", `/** documented no-op */ function noOp() {}`]]));
  assert.equal(find(report, "EMPTY_IMPLEMENTATION", "noOp")?.status, "excluded");
  assert.match(find(report, "EMPTY_IMPLEMENTATION", "noOp").exclusionReason, /no-op/);
});

test("excludes effect cleanup callbacks", () => {
  const report = analyzeSources(new Map([["apps/web/src/use-cleanup.ts", `function installCleanup() { useEffect(() => () => controller.abort(), []); }`]]));
  const cleanup = report.findings.find((finding) => finding.rule === "TRIVIAL_WRAPPER" && finding.function.startsWith("<anonymous"));
  assert.equal(cleanup?.status, "excluded");
  assert.match(cleanup.exclusionReason, /callback/);
});

test("marks framework, callback, export and security boundaries as excluded", () => {
  const report = analyzeSources(new Map([
    ["apps/web/src/public.ts", `export function publicApi(value) { return format(value); } function simpleHandler(value) { return forward(value); } function register() { useHandler(simpleHandler); } function authGuard(value) { return check(value); }`],
    ["apps/web/src/app/example/route.ts", `export function GET() { return true; }`],
  ]));
  assert.ok(report.findings.some((finding) => finding.function === "publicApi" && finding.status === "excluded"));
  assert.ok(report.findings.some((finding) => finding.function === "simpleHandler" && finding.status === "excluded"));
  assert.ok(report.findings.some((finding) => finding.function === "authGuard" && finding.status === "excluded"));
  assert.ok(report.findings.some((finding) => finding.function === "GET" && finding.status === "excluded"));
});

test("dynamic use lowers confidence, and output is deterministic", () => {
  const sources = new Map([["apps/web/src/dynamic.ts", `function dynamicHandler() { return 1; } const registry = {}; registry[key] = dynamicHandler;`]]);
  const knipFindings = [{ file: "apps/web/src/dynamic.ts", name: "dynamicHandler", type: "exports" }];
  const first = analyzeSources(sources, { knipFindings });
  const second = analyzeSources(sources, { knipFindings });
  assert.equal(find(first, "UNREACHABLE_FUNCTION", "dynamicHandler")?.confidence, "low");
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(OVER_FRAGMENTATION_CONFIG.singleUseMaxStatements, 3);
});

test("homonymous functions in separate files do not share consumers or call chains", () => {
  const report = analyzeSources(new Map([
    ["apps/web/src/first.ts", `function format(value) { return firstTarget(value); }`],
    ["apps/web/src/second.ts", `function format(value) { return secondTarget(value); } function caller(value) { return format(value); }`],
  ]));
  const firstFormat = report.findings.find((finding) => finding.file === "apps/web/src/first.ts" && finding.function === "format");
  const secondCaller = report.findings.find((finding) => finding.file === "apps/web/src/second.ts" && finding.function === "caller");
  assert.equal(firstFormat?.consumerCount, 0);
  assert.deepEqual(secondCaller?.callChain, ["caller", "format", "secondTarget"]);
});

test("reports a Knip export finding for an exported dead function", () => {
  const sources = new Map([["apps/web/src/dead.ts", `export function deadFunction() { return 1; }`]]);
  const report = analyzeSources(sources, {
    deadCodeReport: { currentFindings: [{ file: "apps/web/src/dead.ts", name: "deadFunction", type: "exports" }] },
    duplicationReport: { measurementStatus: "MEASURED" },
  });
  const finding = find(report, "UNREACHABLE_FUNCTION", "deadFunction");
  assert.equal(finding?.confidence, "high");
  assert.equal(finding?.status, undefined);
  assert.match(report.integrations.deadCode, /Knip findings reused/);
  assert.match(report.integrations.duplication, /same-run duplication report reused/);
});

test("CLI writes JSON into a missing parent directory", () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "over fragmentation cli "));
  try {
    const jsonPath = path.join(temporaryDirectory, "missing parent", "report.json");
    const scriptPath = path.resolve("scripts/audits/over-fragmentation-diagnostic.mjs");
    const result = spawnSync(process.execPath, [scriptPath, `--json=${jsonPath}`], {
      cwd: process.cwd(), encoding: "utf8", timeout: 300_000,
    });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(jsonPath), true);
    assert.equal(JSON.parse(fs.readFileSync(jsonPath, "utf8")).schemaVersion, 1);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
