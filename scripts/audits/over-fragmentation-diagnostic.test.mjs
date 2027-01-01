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

test("calibrates single-use helpers around UI contracts, guards, and instruction count", () => {
  const report = analyzeSources(new Map([
    ["apps/web/src/components/example.tsx", `
      function InvitationCard() { return <article>Invite</article>; }
      function createClusterIcon(value) { return makeIcon(value); }
      function campaignStateLabel(value) { return labelFor(value); }
      function preparedCopy(value) { return copyFor(value); }
      function formatCampaign(value) { return String(value); }
      function assertValidRange(value) { return ensureRange(value); }
      function twoInstructions(value) { const result = normalize(value); return result; }
      function threeInstructions(value) { const first = normalize(value); const result = enrich(first); return result; }
      function oneInstruction(value) { return normalize(value); }
      function caller(value) { return InvitationCard() + createClusterIcon(value) + campaignStateLabel(value) + preparedCopy(value) + formatCampaign(value) + assertValidRange(value) + twoInstructions(value) + threeInstructions(value) + oneInstruction(value); }
    `],
    ["apps/web/src/example.controller.ts", `
      function useControllerValue(value) { return normalize(value); }
      function controllerCaller(value) { return useControllerValue(value); }
    `],
  ]));

  for (const name of ["InvitationCard", "useControllerValue", "createClusterIcon", "campaignStateLabel", "preparedCopy", "formatCampaign", "assertValidRange"]) {
    assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", name), undefined, name);
  }
  assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", "twoInstructions")?.confidence, "low");
  assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", "threeInstructions")?.confidence, "low");
  assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", "oneInstruction")?.confidence, "medium");
});

test("reports small named extractions separately at low confidence", () => {
  const report = analyzeSources(new Map([["apps/web/src/small-extractions.ts", `
    function small(value) { if (value) return true; return false; }
    function onlyConsumer(value) { return small(value); }
    function reusedSmall(value) { if (value) return true; return false; }
    function firstReusedConsumer(value) { return reusedSmall(value); }
    function secondReusedConsumer(value) { return reusedSmall(value); }
    function complex(value) { if (value) { if (value.ready) return true; } return false; }
    function complexConsumer(value) { return complex(value); }
    function manyStatements(value) { const first = Boolean(value); if (first) return true; const second = false; return second; }
    function manyStatementsConsumer(value) { return manyStatements(value); }
  `]]));

  const small = find(report, "SINGLE_USE_SMALL_EXTRACTION", "small");
  assert.equal(small?.confidence, "low");
  assert.equal(small?.consumerCount, 1);
  assert.equal(small?.cognitiveComplexity, 1);
  assert.equal(small?.instructionCount, 2);
  assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", "small"), undefined);
  assert.equal(find(report, "SINGLE_USE_SMALL_EXTRACTION", "reusedSmall"), undefined);
  assert.equal(find(report, "SINGLE_USE_SMALL_EXTRACTION", "complex"), undefined);
  assert.equal(find(report, "SINGLE_USE_SMALL_EXTRACTION", "manyStatements"), undefined);
});

test("applies UI, hook, guard, public, security, and callback exclusions to small extractions", () => {
  const report = analyzeSources(new Map([
    ["apps/web/src/components/small-extractions.tsx", `
      function InfoCard(value) { if (value) return <article />; return <section />; }
      function componentCaller() { return InfoCard(true); }
      function assertValidRange(value) { if (value) return true; return false; }
      function guardCaller() { return assertValidRange(true); }
    `],
    ["apps/web/src/hooks/small-extractions.controller.ts", `
      function useSmallExtraction(value) { if (value) return true; return false; }
      function hookCaller() { return useSmallExtraction(true); }
    `],
    ["apps/web/src/contracts/small-extractions.ts", `
      export function publicSmallExtraction(value) { if (value) return true; return false; }
      function publicCaller() { return publicSmallExtraction(true); }
      function authorizationSmallExtraction(value) { if (value) return true; return false; }
      function authorizationCaller() { return authorizationSmallExtraction(true); }
      function callbackSmallExtraction(value) { if (value) return true; return false; }
      function registerCallback() { registerHandler(callbackSmallExtraction); }
    `],
  ]));

  for (const name of ["InfoCard", "assertValidRange", "useSmallExtraction"]) {
    assert.equal(find(report, "SINGLE_USE_SMALL_EXTRACTION", name), undefined, name);
  }
  for (const name of ["publicSmallExtraction", "authorizationSmallExtraction", "callbackSmallExtraction"]) {
    const finding = find(report, "SINGLE_USE_SMALL_EXTRACTION", name);
    assert.equal(finding?.status, "excluded", name);
    assert.ok(finding.exclusionReason, name);
  }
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

test("does not double count a trivial wrapper as a redundant abstraction", () => {
  const report = analyzeSources(new Map([["apps/web/src/example.ts", `function forward(value) { return target(value); } function caller(value) { return forward(value); }`]]));
  assert.ok(find(report, "TRIVIAL_WRAPPER", "forward"));
  assert.equal(find(report, "REDUNDANT_ABSTRACTION", "forward"), undefined);
});

test("does not capture chained multiline method calls in forwarding chains", () => {
  const report = analyzeSources(new Map([["apps/web/src/markdown.ts", `
    function escapeMarkdownTableCell(value) { return escapeMarkdownInline(value); }
    function escapeMarkdownInline(value) { return value.replace(/\\s+/g, " ").trim().replace(/\\|/g, "\\\\|"); }
  `]]));
  assert.equal(find(report, "FORWARDING_CHAIN", "escapeMarkdownTableCell"), undefined);
  assert.ok(report.findings.every((finding) => finding.callChain.every((entry) => !entry.includes("\n"))));
});

test("excludes reused and Intl format wrappers from trivial wrapper signals", () => {
  const report = analyzeSources(new Map([["apps/web/src/formatters.ts", `
    function reused(value) { return normalize(value); }
    function first(value) { return reused(value); }
    function second(value) { return reused(value); }
    function formatCount(value) { return new Intl.NumberFormat("fr-FR").format(value); }
  `]]));
  assert.equal(report.findings.filter((finding) => finding.rule === "TRIVIAL_WRAPPER" && finding.function === "reused").length, 0);
  assert.equal(find(report, "TRIVIAL_WRAPPER", "formatCount"), undefined);
  assert.equal(find(report, "SINGLE_USE_TRIVIAL_HELPER", "formatCount"), undefined);
});

test("excludes methods returned by hooks and React Context default no-op functions", () => {
  const report = analyzeSources(new Map([["apps/web/src/hooks/use-creator-inbox.ts", `
    function useCreatorInbox() {
      const acceptPartner = (value) => delegate(value);
      return { acceptPartner, inlineAction: (value) => delegate(value) };
    }
    const DEFAULT_ACTION_CONTEXT = { reload: () => {} };
    createContext(DEFAULT_ACTION_CONTEXT);
  `]]));
  assert.equal(find(report, "TRIVIAL_WRAPPER", "acceptPartner"), undefined);
  assert.equal(find(report, "TRIVIAL_WRAPPER", "inlineAction"), undefined);
  assert.equal(find(report, "EMPTY_IMPLEMENTATION", "reload")?.status, "excluded");
});

test("does not report helpers that return CSS strings or business constants as empty", () => {
  const report = analyzeSources(new Map([["apps/web/src/rules.ts", `
    function buildInputClass() { return "input-base focus:ring"; }
    function minCollectiveEvents() { return 12; }
    class Store { constructor(private readonly client: unknown) {} }
  `]]));
  assert.equal(find(report, "EMPTY_IMPLEMENTATION", "buildInputClass"), undefined);
  assert.equal(find(report, "EMPTY_IMPLEMENTATION", "minCollectiveEvents"), undefined);
  assert.equal(report.findings.some((finding) => finding.rule === "EMPTY_IMPLEMENTATION" && finding.function.startsWith("<anonymous@")), false);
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
    ["apps/web/src/app/example/route.ts", `export function GET() { return forward(); }`],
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

test("consumer integration text reports the per-file counting scope", () => {
  const report = analyzeSources(new Map([["apps/web/src/example.ts", "function helper() { return 1; }"]]));
  assert.equal(report.integrations.consumers, "static identifier and call references within the same source file");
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
