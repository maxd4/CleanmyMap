import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { formatLotQualityEvidence, formatLotQualityViolation, identifyNewTopHeavyViolations, lotQualityEvidence, parseLotQualityArguments, runLotQualityDelta } from "./check-lot-quality-delta.mjs";
import { runScriptLint } from "./lot-quality-style.mjs";

const assignedFile = "apps/web/src/assigned.ts";

test("parses the publisher quality exemption CLI shape without shifting fields or losing pipes in its reason", () => {
  const options = parseLotQualityArguments([
    "--quality-exemption=candidate-doc-removed-check-owners|documentation/specs/example/README_CODEX.md|Owner handoff | verified",
  ]);

  assert.deepEqual(options.qualityExemptions, [{
    code: "candidate-doc-removed-check-owners",
    file: "documentation/specs/example/README_CODEX.md",
    reason: "Owner handoff | verified",
  }]);
});

test("coverage is opt-in in the local CLI arguments", () => {
  assert.equal(parseLotQualityArguments([]).withCoverage, false);
  assert.equal(parseLotQualityArguments(["--with-coverage"]).withCoverage, true);
  assert.equal(parseLotQualityArguments(["--strict"]).strict, true);
});

function createRepository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lot-quality-delta-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  fs.mkdirSync(path.dirname(path.join(root, assignedFile)), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  execFileSync("git", ["add", "--", "README.md"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  fs.writeFileSync(path.join(root, assignedFile), "export const value = 1;\n");
  return root;
}

function cleanEngines() {
  return {
    complexityRunner: async ({ files }) => ({ files, metrics: [], result: { failures: [], stale: [] } }),
    topHeavyRunner: async ({ files }) => ({ files, rows: [], beforeRows: [], baseline: {}, evaluation: {} }),
    gamingRunner: async ({ files }) => ({ files, findings: [] }),
    unusedVarsRunner: async () => ({ status: "PASS", findings: [] }),
    lintRunner: async () => ({ status: "PASS", findings: [] }),
    cyclesRunner: async ({ files }) => ({ status: "PASS", findings: [], cycleMeasurements: files
      .filter((file) => /\.(?:[cm]?[jt]sx?)$/i.test(file)).map((file) => ({ file, status: "MEASURED", cyclePath: null })) }),
    deadCodeRunner: async () => ({ status: "NOT_APPLICABLE", findings: [] }),
    coverageRunner: async () => ({ status: "NOT_APPLICABLE", findings: [] }),
    baselineRunner: async () => ({ status: "NOT_APPLICABLE", findings: [] }),
    typeSafetyRunner: async ({ files }) => ({ status: "PASS", findings: [], measurements: files
      .filter((file) => /^apps\/(?:web|mobile)\//.test(file) && /\.(?:[cm]?[jt]sx?)$/i.test(file))
      .map((file) => ({ file, status: "MEASURED", current: { any: 0, doubleAssertion: 0, nonNull: 0 },
        baseline: { any: 0, doubleAssertion: 0, nonNull: 0 }, delta: { any: 0, doubleAssertion: 0, nonNull: 0 } })) }),
  };
}

test("clean attributed lot passes the targeted quality delta", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines() });
  assert.equal(report.status, "PASS");
  assert.deepEqual(report.files, [assignedFile]);
  assert.deepEqual(report.advice, []);
});

test("new complexity violation is advisory by default and blocks in strict mode", async (t) => {
  const root = createRepository(t);
  const options = { root, files: [assignedFile], ...cleanEngines(),
    complexityRunner: async () => ({ metrics: [], result: { failures: [{ path: assignedFile, line: 42,
      metric: "complexity", value: 18, limit: 15, reason: "above blocking threshold" }], stale: [] } }),
  };
  const advisory = await runLotQualityDelta(options);
  assert.equal(advisory.status, "PASS");
  assert.deepEqual(advisory.warnings[0], { family: "complexity", file: assignedFile, line: 42,
    metric: "complexity", value: 18, threshold: 15, reason: "above blocking threshold" });
  const strict = await runLotQualityDelta({ ...options, strict: true });
  assert.equal(strict.status, "FAIL");
  assert.equal(strict.violations[0].family, "complexity");
});

test("files outside the exact lot list are never passed to any engine", async (t) => {
  const root = createRepository(t);
  const foreignFile = "apps/web/src/foreign.ts";
  fs.writeFileSync(path.join(root, foreignFile), "export const foreign = 1;\n");
  const seen = [];
  const capture = async ({ files }) => { seen.push([...files]); return { files, rows: [], beforeRows: [], baseline: {}, evaluation: {}, metrics: [], result: { failures: [], stale: [] }, findings: [] }; };
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(), complexityRunner: capture,
    topHeavyRunner: capture, gamingRunner: capture, unusedVarsRunner: capture, lintRunner: capture,
    cyclesRunner: capture, deadCodeRunner: capture, baselineRunner: capture, coverageRunner: capture });
  assert.equal(report.status, "PASS");
  assert.ok(seen.every((files) => files.every((file) => file !== foreignFile)));
  assert.equal(report.files.includes(foreignFile), false);
  assert.equal(report.advice.some((item) => item.file === foreignFile), false);
});

test("quality advice includes total function metrics and an attributed clone mirror", async (t) => {
  const root = createRepository(t);
  const mirrorFile = "apps/web/src/mirror.ts";
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    complexityRunner: async () => ({ metrics: [
      { metric: "complexity", path: assignedFile, functionIdentity: "named:flow#1", value: 18, category: "métier/domain pur", key: "complexity:one" },
      { metric: "functionLength", path: assignedFile, functionIdentity: "named:long#1", value: 75, category: "métier/domain pur", key: "length:one" },
      { metric: "complexity", path: mirrorFile, functionIdentity: "named:foreign#1", value: 19, category: "métier/domain pur", key: "complexity:foreign" },
    ], baseline: { entries: [{ key: "complexity:one", ceiling: 18 }] }, result: { failures: [], stale: [] } }),
    gamingRunner: async () => ({ findings: [{ family: "duplication", code: "normalized-added-clone", path: assignedFile,
      evidence: `${mirrorFile} ~= ${assignedFile}; tokens=40` }] }),
  });

  assert.deepEqual(report.advice.map(({ family, file }) => [family, file]), [
    ["complexity", assignedFile],
    ["functionLength", assignedFile],
    ["duplication", assignedFile],
  ]);
  assert.equal(report.advice[0].source, "baseline");
  assert.equal(report.advice[0].current, 18);
  assert.equal(report.advice[1].delta, 15);
  assert.match(report.advice[2].action, /src\/mirror\.ts/);
  assert.equal(report.advice.some((item) => item.file === mirrorFile), false);
  assert.deepEqual(lotQualityEvidence(report).advice, report.advice);
  assert.match(formatLotQualityEvidence(report), /^LOT_QUALITY_EVIDENCE_JSON=.*"advice":\[/);
});

test("quality advice includes four opt-in coverage metrics and preserves missing measurements", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(), withCoverage: true,
    coverageRunner: async () => ({ status: "PASS", findings: [], measurements: [{ file: assignedFile, metrics: {
      statements: { covered: 3, total: 10, pct: 30 },
      branches: null,
      functions: { covered: 5, total: 10, pct: 50 },
      lines: { covered: 2, total: 8, pct: 25 },
    } }] }),
  });
  assert.deepEqual(report.advice.map(({ metric, current }) => [metric, current]), [
    ["branches", null],
    ["lines", 25],
    ["statements", 30],
  ]);
  assert.match(report.advice[0].action, /mesure inconnue/);
});

test("new family advice stays on attributed paths and exposes total rather than added-only measurements", async (t) => {
  const root = createRepository(t);
  const doc = "documentation/current.md";
  fs.mkdirSync(path.dirname(path.join(root, doc)), { recursive: true });
  fs.writeFileSync(path.join(root, doc), `${"line\n".repeat(602)}`);
  const report = await runLotQualityDelta({ root, files: [assignedFile, doc], ...cleanEngines(),
    cyclesRunner: async () => ({ status: "PASS", findings: [], cycleMeasurements: [
      { file: assignedFile, status: "MEASURED", cyclePath: [assignedFile, "apps/web/src/other.ts", assignedFile] },
    ] }),
    typeSafetyRunner: async () => ({ status: "PASS", findings: [], measurements: [
      { file: assignedFile, status: "MEASURED", current: { any: 2, doubleAssertion: 1, nonNull: 1 },
        baseline: { any: 1, doubleAssertion: 0, nonNull: 1 }, delta: { any: 1, doubleAssertion: 1, nonNull: 0 } },
    ] }),
  });
  assert.deepEqual([...new Set(report.advice.map((item) => item.family))].sort(),
    ["cycles", "documentation-maintainability", "type-safety"]);
  assert.ok(report.advice.every((item) => [assignedFile, doc].includes(item.file)));
  const typeAdvice = report.advice.find((item) => item.family === "type-safety");
  assert.equal(typeAdvice.current, 4);
  assert.deepEqual(typeAdvice.details.current, { any: 2, doubleAssertion: 1, nonNull: 1 });
  assert.equal(report.advice.find((item) => item.family === "cycles").current, 2);
  assert.equal(report.advice.find((item) => item.family === "documentation-maintainability").delta, 2);
  assert.deepEqual(lotQualityEvidence(report).advice, report.advice);
});

test("live lot quality reports a quality-gaming signal in an untracked selected file as advisory", async (t) => {
  const root = createRepository(t);
  const newFile = "scripts/new-module.mjs";
  fs.mkdirSync(path.dirname(path.join(root, newFile)), { recursive: true });
  const compressed = `export const result = 1; ${"const value = result; ".repeat(12)}`;
  fs.writeFileSync(path.join(root, newFile), `${compressed}\n`);
  const engines = cleanEngines();
  delete engines.gamingRunner;

  const report = await runLotQualityDelta({ root, files: [newFile], ...engines });

  assert.equal(report.status, "PASS");
  assert.ok(report.gaming.findings.some((finding) => finding.path === newFile
    && finding.code === "compressed-source-line"));
  assert.ok(report.warnings.some((violation) => violation.family === "quality-gaming/compressed-source-line"
    && violation.file === newFile));
});

test("new top-heavy REVIEW crossing fails on the selected file", () => {
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 599, bytes: 1000 }];
  const afterRows = [{ file: assignedFile, kind: "runtime", lines: 601, bytes: 1000 }];
  const violations = identifyNewTopHeavyViolations({ beforeRows, afterRows });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].metric, "top-heavy REVIEW");
  assert.equal(violations[0].value.lines, 601);
});

test("new top-heavy threshold crossing is advisory by default and blocks in strict mode", async (t) => {
  const root = createRepository(t);
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 599, bytes: 1000 }];
  const afterRows = [{ file: assignedFile, kind: "runtime", lines: 601, bytes: 1000 }];
  const options = { root, files: [assignedFile], ...cleanEngines(),
    topHeavyRunner: async ({ files }) => ({ files, beforeRows, rows: afterRows, baseline: {}, evaluation: {} }),
  };
  const advisory = await runLotQualityDelta(options);
  assert.equal(advisory.status, "PASS");
  assert.equal(advisory.warnings[0].family, "top-heavy");
  assert.match(advisory.warnings[0].threshold, /600 lines/);
  const strict = await runLotQualityDelta({ ...options, strict: true });
  assert.equal(strict.status, "FAIL");
  assert.equal(strict.violations[0].family, "top-heavy");
});

test("refactoring a runtime file already above REVIEW requires the 80 percent margin", () => {
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 720, bytes: 1000 }];
  const near = identifyNewTopHeavyViolations({ beforeRows,
    afterRows: [{ file: assignedFile, kind: "runtime", lines: 599, bytes: 900 }] });
  assert.equal(near.length, 1);
  assert.equal(near[0].metric, "top-heavy REVIEW refactor margin");
  assert.equal(near[0].threshold.lines, 480);

  const withMargin = identifyNewTopHeavyViolations({ beforeRows,
    afterRows: [{ file: assignedFile, kind: "runtime", lines: 480, bytes: 900 }] });
  assert.deepEqual(withMargin, []);

  const testMargin = identifyNewTopHeavyViolations({
    beforeRows: [{ file: assignedFile, kind: "test", lines: 1400, bytes: 1000 }],
    afterRows: [{ file: assignedFile, kind: "test", lines: 960, bytes: 900 }],
  });
  assert.deepEqual(testMargin, []);
  const minorAddition = identifyNewTopHeavyViolations({ beforeRows,
    afterRows: [{ file: assignedFile, kind: "runtime", lines: 721, bytes: 1000 }] });
  assert.deepEqual(minorAddition, []);
});

test("refactor margin ignores files not previously above REVIEW and explicit lot exemptions", () => {
  const row = { file: assignedFile, kind: "runtime", lines: 599, bytes: 1000 };
  assert.deepEqual(identifyNewTopHeavyViolations({ beforeRows: [{ ...row, lines: 599 }],
    afterRows: [{ ...row, lines: 500 }] }), []);
  assert.deepEqual(identifyNewTopHeavyViolations({ beforeRows: [{ ...row, lines: 720 }],
    afterRows: [row], qualityDeltaExemptionReason: "documented compatibility boundary" }), []);
});

test("new top-heavy HARD crossing is reported even when the file was already in REVIEW", () => {
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 700, bytes: 1000 }];
  const afterRows = [{ file: assignedFile, kind: "runtime", lines: 1001, bytes: 1000 }];
  const violations = identifyNewTopHeavyViolations({ beforeRows, afterRows });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].metric, "top-heavy HARD");
});

test("near-threshold quality-gaming findings are consultative warnings", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    gamingRunner: async () => ({ findings: [
      { family: "complexity/functionLength", code: "near-complexity-threshold", path: assignedFile,
        line: 8, message: "near branch threshold" },
      { family: "complexity/functionLength", code: "near-function-length-threshold", path: assignedFile,
        line: 12, message: "near length threshold" },
    ] }),
  });
  assert.equal(report.status, "PASS");
  assert.equal(report.violations.length, 0);
  assert.deepEqual(report.warnings.map(({ family }) => family), [
    "quality-gaming/near-complexity-threshold",
    "quality-gaming/near-function-length-threshold",
  ]);
});

test("quality-gaming maintainability findings are advisory by default and block in strict mode", async (t) => {
  const root = createRepository(t);
  const options = { root, files: [assignedFile], ...cleanEngines(),
    gamingRunner: async () => ({ findings: [{ family: "complexity/functionLength", code: "compressed-source-line", path: assignedFile,
      line: 8, message: "compressed line" }] }),
  };
  const advisory = await runLotQualityDelta(options);
  assert.equal(advisory.status, "PASS");
  assert.match(advisory.warnings[0].reason, /compressed line/);
  const strict = await runLotQualityDelta({ ...options, strict: true });
  assert.equal(strict.status, "FAIL");
  assert.match(strict.violations[0].reason, /compressed line/);
});

test("gate ownership and active documentation exclusions remain blocking without strict mode", async (t) => {
  const root = createRepository(t);
  for (const code of ["gate-owner-modified", "active-doc-exclusion"]) {
    const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
      gamingRunner: async () => ({ findings: [{ family: "integrity-of-quality-gates", code, path: assignedFile,
        line: 8, message: `${code} must stay blocking` }] }),
    });
    assert.equal(report.status, "FAIL", code);
    assert.equal(report.violations[0].family, `quality-gaming/${code}`);
    assert.equal(report.warnings.length, 0);
  }
});

test("documentation maintainability is advisory by default and strict mode blocks it", async (t) => {
  const root = createRepository(t);
  const finding = { family: "documentation-maintainability", code: "large-section-without-visible-move", path: assignedFile,
    line: 8, message: "large section should be reviewed" };
  const options = { root, files: [assignedFile], ...cleanEngines(), gamingRunner: async () => ({ findings: [finding] }) };
  const advisory = await runLotQualityDelta(options);
  assert.equal(advisory.status, "PASS");
  assert.equal(advisory.warnings[0].family, "quality-gaming/large-section-without-visible-move");
  const strict = await runLotQualityDelta({ ...options, strict: true });
  assert.equal(strict.status, "FAIL");
});

test("duplication maintainability signals are retained as advisory and block in strict mode", async (t) => {
  const root = createRepository(t);
  const finding = { family: "duplication", code: "duplicate-structure", path: assignedFile,
    line: 8, message: "duplicate responsibility structure" };
  const options = { root, files: [assignedFile], ...cleanEngines(), gamingRunner: async () => ({ findings: [finding] }) };
  const advisory = await runLotQualityDelta(options);
  assert.equal(advisory.status, "PASS");
  assert.equal(advisory.warnings[0].family, "quality-gaming/duplicate-structure");
  const strict = await runLotQualityDelta({ ...options, strict: true });
  assert.equal(strict.status, "FAIL");
});

test("new type-safety delta blocks with a file, line, delta and correction", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    typeSafetyRunner: async () => ({ status: "FAIL", findings: [{ family: "type-safety-delta", file: assignedFile,
      line: 12, metric: "@typescript-eslint/no-unsafe-assignment", value: "+1 finding(s)", threshold: "no increase versus baseRef",
      reason: "use an explicit type or runtime guard to remove the new unsafe operation" }] }),
  });

  assert.equal(report.status, "FAIL");
  assert.equal(report.typeSafety.findings.length, 1);
  assert.equal(formatLotQualityViolation(report.violations[0]), `${assignedFile}:12 | type-safety-delta: @typescript-eslint/no-unsafe-assignment | +1 finding(s) / no increase versus baseRef | use an explicit type or runtime guard to remove the new unsafe operation`);
});

test("quality exemptions require an exact finding and file and never hide other engines", async (t) => {
  const root = createRepository(t);
  const gamingFinding = { family: "documentation-maintainability", code: "candidate-doc-removed-check-owners", path: assignedFile,
    line: null, message: "candidate owner handoff needs review" };
  const exempted = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    qualityExemptions: [{ code: gamingFinding.code, file: assignedFile, reason: "Transferred ownership and references." }],
    gamingRunner: async () => ({ findings: [gamingFinding] }),
  });
  assert.equal(exempted.status, "PASS");
  assert.deepEqual(exempted.exemptedFindings.map(({ code, file, reason }) => ({ code, file, reason })),
    [{ code: gamingFinding.code, file: assignedFile, reason: "Transferred ownership and references." }]);

  const stillBlocked = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(), strict: true,
    qualityExemptions: [{ code: gamingFinding.code, file: assignedFile, reason: "Explained doc signal." }],
    gamingRunner: async () => ({ findings: [gamingFinding] }),
    complexityRunner: async () => ({ metrics: [], result: { failures: [{ path: assignedFile, metric: "complexity", value: Number("18"), limit: Number("15"), reason: "real complexity regression" }], stale: [] } }),
  });
  assert.equal(stillBlocked.status, "FAIL");
  assert.equal(stillBlocked.violations.some(({ family }) => family === "complexity"), true);
});

test("quality exemptions reject broad, absent and gate-integrity findings", async (t) => {
  const root = createRepository(t);
  for (const exemption of [
    { code: "*", file: assignedFile, reason: "broad" },
    { code: "gate-owner-modified", file: assignedFile, reason: "unsafe" },
    { code: "candidate-doc-removed-check-owners", file: assignedFile, reason: "missing signal" },
  ]) {
    await assert.rejects(runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(), qualityExemptions: [exemption] }), /LOT_QUALITY_EXEMPTION_(?:INVALID|FORBIDDEN|NOT_FOUND)/);
  }
});

test("each new targeted guard blocks a detailed negative result and accepts a clean result", async (t) => {
  const root = createRepository(t);
  const keys = ["unusedVarsRunner", "lintRunner", "cyclesRunner", "deadCodeRunner", "baselineRunner"];
  for (const key of keys) {
    const clean = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines() });
    assert.equal(clean.status, "PASS", `${key} clean result`);
    const blocked = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
      [key]: async () => ({ status: "FAIL", findings: [{ file: assignedFile, line: 7, value: "bad", threshold: "good", reason: "fix this" }] }),
    });
    assert.equal(blocked.status, "FAIL", `${key} negative result`);
    assert.equal(blocked.violations.some((finding) => finding.file === assignedFile && finding.reason === "fix this"), true);
  }
  const coverage = await runLotQualityDelta({ root, files: ["apps/web/src/assigned.ts"], ...cleanEngines(),
    coverageRunner: async () => ({ status: "FAIL", findings: [{ file: "apps/web/src/assigned.ts", value: "49% lines", threshold: ">= 50%", reason: "add a direct test" }] }),
  });
  assert.equal(coverage.status, "FAIL");
  assert.equal(coverage.violations.at(-1).family, "coverage-floor-50");
});

test("coverage is not run after an earlier targeted guard fails", async (t) => {
  const root = createRepository(t);
  let coverageCalled = false;
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    unusedVarsRunner: async () => ({ status: "FAIL", findings: [{ file: assignedFile, value: "unused", reason: "remove it" }] }),
    coverageRunner: async () => { coverageCalled = true; return { status: "PASS", findings: [] }; },
  });
  assert.equal(report.status, "FAIL");
  assert.equal(coverageCalled, false);
  assert.equal(report.coverage.status, "NOT_RUN");
});

test("local coverage skips the default unless explicitly enabled and keeps injected runners compatible", async (t) => {
  const root = createRepository(t);
  const engines = cleanEngines();
  const skipped = await runLotQualityDelta({ root, files: [assignedFile], ...engines, withCoverage: false,
    coverageRunner: async () => { throw new Error("coverage must stay opt-in"); },
  });
  assert.equal(skipped.status, "PASS");
  assert.equal(skipped.coverage.status, "NOT_RUN");

  let injectedCalled = false;
  const injected = await runLotQualityDelta({ root, files: [assignedFile], ...engines,
    coverageRunner: async () => { injectedCalled = true; return { status: "PASS", findings: [] }; },
  });
  assert.equal(injected.status, "PASS");
  assert.equal(injectedCalled, true);

  let optInCalled = false;
  const optIn = await runLotQualityDelta({ root, files: [assignedFile], ...engines, withCoverage: true,
    coverageRunner: async () => { optInCalled = true; return { status: "PASS", findings: [] }; },
  });
  assert.equal(optIn.status, "PASS");
  assert.equal(optInCalled, true);
});

test("targeted script lint selects only changed script and screen mjs files and skips Markdown", async (t) => {
  const root = createRepository(t);
  const selectedFiles = [
    "scripts/ci/changed.mjs",
    "documentation/pages_site/screen/route/changed.mjs",
    "documentation/pages_site/screen/route/README.md",
  ];
  for (const file of selectedFiles) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "export const value = 1;\n");
  }
  let linted = [];
  const result = await runScriptLint({
    root,
    files: selectedFiles,
    eslintFactory: () => ({
      lintFiles: async (files) => {
        linted = files;
        return files.map((file) => ({ filePath: path.join(root, file), messages: [] }));
      },
    }),
  });

  assert.equal(result.status, "PASS");
  assert.deepEqual(linted, selectedFiles.slice(0, 2));
  assert.deepEqual(result.measuredFiles, selectedFiles.slice(0, 2));

  let markdownLintInvoked = false;
  const markdown = await runScriptLint({
    root,
    files: ["README.md"],
    eslintFactory: () => { markdownLintInvoked = true; throw new Error("must not initialize ESLint"); },
  });
  assert.equal(markdown.status, "NOT_APPLICABLE");
  assert.equal(markdownLintInvoked, false);
});

test("targeted script lint reports no-unused-vars from scripts config", async (t) => {
  const root = createRepository(t);
  const scriptFile = "scripts/ci/unused.mjs";
  fs.mkdirSync(path.dirname(path.join(root, scriptFile)), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts/eslint.scripts.config.mjs"), `export default [{\n  files: ["scripts/**/*.mjs"],\n  languageOptions: { ecmaVersion: 2025, sourceType: "module" },\n  rules: { "no-unused-vars": "error" },\n}];\n`);
  fs.writeFileSync(path.join(root, scriptFile), "const unusedValue = 1;\nexport const usedValue = 2;\n");

  const result = await runScriptLint({ root, files: [scriptFile] });

  assert.equal(result.status, "FAIL");
  assert.equal(result.findings.some((finding) => finding.threshold === "no-unused-vars"), true);
});

test("formats a finding on one actionable line", () => {
  const line = formatLotQualityViolation({ file: "src/value.ts", line: 9, family: "lint", metric: "max-lines",
    value: 191, threshold: "180", reason: "split the helper\nwithout changing behavior" });
  assert.equal(line, "src/value.ts:9 | lint: max-lines | 191 / 180 | split the helper without changing behavior");
});

test("the lot gate reports a compressed line in the current worktree against its base", async (t) => {
  const root = createRepository(t);
  execFileSync("git", ["add", "--", assignedFile], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "tracked file"], { cwd: root });
  const baseRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const line = `export const node = <Panel ${Array.from({ length: 16 }, (_, index) => `data-property-${index}="x"`).join(" ")} />;`;
  fs.writeFileSync(path.join(root, assignedFile), `${line}\n`);

  const report = await runLotQualityDelta({ root, baseRef, files: [assignedFile],
    complexityRunner: async ({ files }) => ({ files, metrics: [], result: { failures: [], stale: [] } }),
    topHeavyRunner: async ({ files }) => ({ files, rows: [], beforeRows: [], baseline: {}, evaluation: {} }),
    unusedVarsRunner: async () => ({ status: "PASS", findings: [] }),
    lintRunner: async () => ({ status: "PASS", findings: [] }),
    cyclesRunner: async () => ({ status: "PASS", findings: [] }),
    deadCodeRunner: async () => ({ status: "NOT_APPLICABLE", findings: [] }),
    baselineRunner: async () => ({ status: "NOT_APPLICABLE", findings: [] }),
    coverageRunner: async () => ({ status: "NOT_APPLICABLE", findings: [] }),
    typeSafetyRunner: async () => ({ status: "PASS", findings: [] }),
  });
  assert.equal(report.status, "PASS");
  assert.equal(report.warnings[0].family, "quality-gaming/compressed-source-line");
});
