import { test } from "node:test";
import {
  BASELINE, DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS, DUPLICATION_SCOPES,
  DUPLICATION_TOOL_VERSION, NATIVE_BASELINES,
  assert, buildJscpdArguments,
  canonicalizeJscpdOccurrencePath, canonicalizeJscpdReports,
  duplicationRuntimeForPath, evaluateDuplicationTarget,
  execFileSync, findDuplicationPathMatches,
  formatDuplicationReport, isPathAdmissibleForDuplicationScope,
  listGitCandidateFiles, mkdirSync,
  mkdtempSync, nativeBaselineFingerprintCount,
  os, path,
  readFileSync, readJscpdFingerprints,
  readJscpdOccurrences, resolveDuplicationPath,
  rmSync, runScope,
  validateDuplicationJustificationsRegistry, validateDuplicationMetricsBaseline,
  writeFileSync,
} from "./duplication-policy.test-support.mjs";

test("fixtures/data includes apps/web/src/__tests__/support and apps/mobile/tests/support while e2e is covered across runtime, tests, and sql-tests", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const jscpdRunner = path.join(repoRoot, "node_modules", "jscpd", "run-jscpd.js");
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-support-e2e-"));
  const baselinePath = path.join(root, "baseline.json");
  writeFileSync(baselinePath, JSON.stringify({ version: 1, fingerprints: {} }), "utf8");

  try {
    // 1. Verify support directories in fixtures/data are NOT excluded by TEST_FILE_IGNORES
    const outSupport = path.join(root, "out-support");
    mkdirSync(outSupport, { recursive: true });
    const args = buildJscpdArguments("fixtures/data", baselinePath, outSupport, "json", repoRoot);
    args.splice(0, DUPLICATION_SCOPES["fixtures/data"].paths.length,
      "apps/web/src/__tests__/support",
      "apps/mobile/tests/support",
    );
    execFileSync(process.execPath, [jscpdRunner, ...args], { cwd: repoRoot, stdio: "pipe" });
    const supportReport = JSON.parse(readFileSync(path.join(outSupport, "jscpd-report.json"), "utf8"));
    assert.ok(supportReport.statistics.total.sources >= 4);

    // 2. Verify e2e paths are in runtime, tests, and sql-tests
    assert.ok(DUPLICATION_SCOPES.runtime.paths.includes("e2e"));
    assert.ok(DUPLICATION_SCOPES.tests.paths.includes("e2e"));
    assert.ok(DUPLICATION_SCOPES["sql-tests"].paths.includes("e2e"));
    assert.equal(duplicationRuntimeForPath("e2e/action-buddy-concurrency.mjs"), "node");
    assert.equal(duplicationRuntimeForPath("e2e/action-finalization.test.ts"), "node");
    assert.equal(duplicationRuntimeForPath("e2e/profile-security.sql"), "sql");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resolveDuplicationPath and duplicationRuntimeForPath handle cross-runtime path collisions unambiguously", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-path-collision-"));
  try {
    mkdirSync(path.join(root, "apps/web/src/utils"), { recursive: true });
    mkdirSync(path.join(root, "apps/mobile/utils"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/src/utils/shared.ts"), "export const x = 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/mobile/utils/shared.ts"), "export const x = 2;\n", "utf8");

    // Stripped relative path collides across web and mobile -> must be flagged ambiguous, not silently attributed to web
    const matches = findDuplicationPathMatches("utils/shared.ts", root);
    assert.deepEqual(matches, ["apps/web/src/utils/shared.ts", "apps/mobile/utils/shared.ts"]);
    assert.equal(duplicationRuntimeForPath("utils/shared.ts", root), "ambiguous");
    assert.equal(resolveDuplicationPath("utils/shared.ts", root), "utils/shared.ts");

    // Absolute paths from jscpd --absolute resolve unambiguously to exact runtime
    const absWeb = path.join(root, "apps/web/src/utils/shared.ts");
    const absMobile = path.join(root, "apps/mobile/utils/shared.ts");
    assert.equal(resolveDuplicationPath(absWeb, root), "apps/web/src/utils/shared.ts");
    assert.equal(resolveDuplicationPath(absMobile, root), "apps/mobile/utils/shared.ts");
    assert.equal(duplicationRuntimeForPath(absWeb, root), "web");
    assert.equal(duplicationRuntimeForPath(absMobile, root), "mobile");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("readJscpdOccurrences and canonicalizeJscpdReports are portable across producer and consumer checkouts", () => {
  const posixProducerReport = {
    duplicates: [{
      firstFile: { name: "/producer/repo/apps/web/src/lib/authz.ts", start: 10, end: 20 },
      secondFile: { name: "/producer/repo/apps/web/src/lib/other.ts", start: 30, end: 40 },
    }],
  };
  const posixProducerSarif = {
    runs: [{
      artifacts: [
        { location: { uri: "file:///producer/repo/apps/web/src/lib/authz.ts" } },
        { location: { uri: "/producer/repo/apps/web/src/lib/other.ts" } },
      ],
      results: [{
        message: { text: "Duplicated at [/producer/repo/apps/web/src/lib/other.ts:30](0)" },
        locations: [{ physicalLocation: { artifactLocation: { uri: "file:///producer/repo/apps/web/src/lib/authz.ts" }, region: { startLine: 10, endLine: 20 } } }],
        relatedLocations: [{
          message: { text: "Duplicated at /producer/repo/apps/web/src/lib/other.ts:30" },
          physicalLocation: { artifactLocation: { uri: "/producer/repo/apps/web/src/lib/other.ts" }, region: { startLine: 30, endLine: 40 } },
        }],
        partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
      }],
    }],
  };

  // Producer canonicalizes from its known producerRoot before persistence
  const canonicalizedPosix = canonicalizeJscpdReports(posixProducerReport, posixProducerSarif, "/producer/repo");
  assert.equal(canonicalizedPosix.report.duplicates[0].firstFile.name, "apps/web/src/lib/authz.ts");
  assert.equal(canonicalizedPosix.report.duplicates[0].secondFile.name, "apps/web/src/lib/other.ts");
  assert.equal(canonicalizedPosix.sarifReport.runs[0].artifacts[0].location.uri, "apps/web/src/lib/authz.ts");
  assert.equal(canonicalizedPosix.sarifReport.runs[0].results[0].partialFingerprints["jscpdCloneHash/v1"], "a1b2c3d4e5f60718");
  assert.equal(canonicalizedPosix.sarifReport.runs[0].results[0].relatedLocations[0].message.text, "Duplicated at apps/web/src/lib/other.ts:30");

  // Consumer validates the canonicalized portable report from a completely different checkout root
  const candidateFiles = new Set(["apps/web/src/lib/authz.ts", "apps/web/src/lib/other.ts"]);
  const occurrences = readJscpdOccurrences(canonicalizedPosix.report, canonicalizedPosix.sarifReport, "runtime", {
    repositoryRoot: "/consumer/repo",
    candidateFiles,
  });
  assert.deepEqual(occurrences, [{
    scope: "runtime",
    fingerprint: "a1b2c3d4e5f60718",
    occurrenceA: { path: "apps/web/src/lib/authz.ts", startLine: 10, endLine: 20 },
    occurrenceB: { path: "apps/web/src/lib/other.ts", startLine: 30, endLine: 40 },
  }]);

  // Windows producer -> POSIX consumer portability
  const winProducerReport = {
    duplicates: [{
      firstFile: { name: "\\\\?\\C:\\producer\\repo\\apps\\web\\src\\lib\\authz.ts", start: 10, end: 20 },
      secondFile: { name: "file:///C:/producer/repo/apps/web/src/lib/other.ts", start: 30, end: 40 },
    }],
  };
  const winProducerSarif = {
    runs: [{
      results: [{
        locations: [{ physicalLocation: { artifactLocation: { uri: "c:\\Producer\\Repo\\apps\\web\\src\\lib\\authz.ts" }, region: { startLine: 10, endLine: 20 } } }],
        relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "\\\\?\\C:\\producer\\repo\\apps\\web\\src\\lib\\other.ts" }, region: { startLine: 30, endLine: 40 } } }],
        partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
      }],
    }],
  };
  const canonicalizedWin = canonicalizeJscpdReports(winProducerReport, winProducerSarif, "C:\\producer\\repo");
  assert.deepEqual(
    readJscpdOccurrences(canonicalizedWin.report, canonicalizedWin.sarifReport, "runtime", {
      repositoryRoot: "/consumer/repo",
      candidateFiles,
    }),
    occurrences,
  );
});

test("real jscpd --absolute report produced under one root validates under a different consumer root", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const jscpdRunner = path.join(repoRoot, "node_modules", "jscpd", "run-jscpd.js");
  const producerRoot = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-producer-"));
  const consumerRoot = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-consumer-"));
  const baselinePath = path.join(producerRoot, "baseline.json");
  const outDir = path.join(producerRoot, "out");
  try {
    mkdirSync(path.join(producerRoot, "apps/web/src/lib"), { recursive: true });
    mkdirSync(path.join(consumerRoot, "apps/web/src/lib"), { recursive: true });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(baselinePath, JSON.stringify({ version: 1, fingerprints: {} }), "utf8");
    const block = [
      "export function portableClone(alpha: number, beta: number, gamma: number) {",
      "  const stepOne = alpha + beta + 10;",
      "  const stepTwo = stepOne * gamma + 20;",
      "  const stepThree = stepTwo - alpha + beta + 30;",
      "  const stepFour = stepThree * 2 + alpha - gamma;",
      "  return [stepOne, stepTwo, stepThree, stepFour, alpha, beta, gamma].join(':');",
      "}",
    ].join("\n");
    writeFileSync(path.join(producerRoot, "apps/web/src/lib/a.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(producerRoot, "apps/web/src/lib/b.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(consumerRoot, "apps/web/src/lib/a.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(consumerRoot, "apps/web/src/lib/b.ts"), `${block}\n`, "utf8");

    execFileSync(process.execPath, [
      jscpdRunner,
      "apps/web/src",
      "--pattern", DUPLICATION_SCOPES.runtime.pattern,
      "--ignore", DUPLICATION_SCOPES.runtime.ignores.join(","),
      "--baseline", baselinePath,
      "--min-lines", String(DUPLICATION_MIN_LINES),
      "--min-tokens", String(DUPLICATION_MIN_TOKENS),
      "--reporters", "json,sarif",
      "--output", outDir,
      "--absolute",
      "--silent",
    ], { cwd: producerRoot, stdio: "pipe" });

    const rawJson = JSON.parse(readFileSync(path.join(outDir, "jscpd-report.json"), "utf8"));
    const rawSarif = JSON.parse(readFileSync(path.join(outDir, "jscpd-report.sarif"), "utf8"));
    // Raw uncanonicalized report from producerRoot MUST NOT be accepted under a different consumerRoot
    assert.throws(
      () => readJscpdOccurrences(rawJson, rawSarif, "runtime", { repositoryRoot: consumerRoot }),
      /invalid JSON source location/,
    );

    // Canonicalizing at producerRoot yields a portable report accepted under consumerRoot
    const { report: canonicalJson, sarifReport: canonicalSarif } = canonicalizeJscpdReports(rawJson, rawSarif, producerRoot);
    const occurrencesFromCanonical = readJscpdOccurrences(canonicalJson, canonicalSarif, "runtime", {
      repositoryRoot: consumerRoot,
      candidateFiles: new Set(["apps/web/src/lib/a.ts", "apps/web/src/lib/b.ts"]),
    });
    assert.equal(occurrencesFromCanonical.length, 1);
    const pathsCanonical = [occurrencesFromCanonical[0].occurrenceA.path, occurrencesFromCanonical[0].occurrenceB.path].sort();
    assert.deepEqual(pathsCanonical, ["apps/web/src/lib/a.ts", "apps/web/src/lib/b.ts"]);
  } finally {
    rmSync(producerRoot, { recursive: true, force: true });
    rmSync(consumerRoot, { recursive: true, force: true });
  }
});

test("runtime projection retains scanned standalone e2e support occurrences", () => {
  const first = "e2e/action-buddy-concurrency.mjs";
  const second = "e2e/community-helper-skills-concurrency.mjs";
  const candidateFiles = new Set([first, second, "e2e/example.test.mjs", "e2e/fixtures/example.mjs"]);
  const root = process.cwd();
  const report = { duplicates: [{
    firstFile: { name: first, start: 159, end: 167 },
    secondFile: { name: second, start: 94, end: 102 },
  }] };
  const sarif = { runs: [{ results: [{
    locations: [{ physicalLocation: { artifactLocation: { uri: first }, region: { startLine: 159, endLine: 167 } } }],
    relatedLocations: [{ physicalLocation: { artifactLocation: { uri: second }, region: { startLine: 94, endLine: 102 } } }],
    partialFingerprints: { "jscpdCloneHash/v1": "fixture-498" },
  }] }] };
  const occurrences = readJscpdOccurrences(report, sarif, "runtime", { repositoryRoot: root, candidateFiles });
  assert.equal(occurrences[0].occurrenceB.path, second);
  assert.equal(occurrences[0].fingerprint, "fixture-498");
  assert.equal(isPathAdmissibleForDuplicationScope(second, "tests"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("e2e/example.test.mjs", "runtime"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("e2e/fixtures/example.mjs", "runtime"), false);
  assert.throws(() => readJscpdOccurrences(report, sarif, "runtime", {
    repositoryRoot: root, candidateFiles: new Set([first]),
  }), /invalid JSON source location/);
  assert.throws(() => readJscpdOccurrences(report, sarif, "tests", { repositoryRoot: root, candidateFiles }), /invalid JSON source location/);
});

test("runtime duplication retains executable data modules and Web instrumentation while keeping tests and static data scoped", () => {
  for (const file of [
    "apps/web/data/environmental-quiz-bank.ts",
    "apps/web/data/environmental-quiz-bank/ai-impact-r4.ts",
    "apps/web/src/lib/data/local-store.ts",
    "apps/web/instrumentation.ts",
    "apps/web/instrumentation-client.ts",
  ]) {
    assert.equal(isPathAdmissibleForDuplicationScope(file, "runtime"), true, file);
  }
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/data/catalog.json", "runtime"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/data/catalog.json", "fixtures/data"), false);
  for (const file of ["apps/web/src/data/content/giec-reports.ts", "apps/web/src/data/content/sustainable-goals.ts"]) {
    assert.equal(isPathAdmissibleForDuplicationScope(file, "runtime"), true, file);
    assert.equal(isPathAdmissibleForDuplicationScope(file, "fixtures/data"), false, file);
  }
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/fixtures/example.ts", "fixtures/data"), true);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/fixtures/example.ts", "runtime"), false);
  for (const file of ["apps/web/src/lib/data/local-store.ts", "scripts/data/summarize-jsonl.mjs"]) {
    assert.equal(isPathAdmissibleForDuplicationScope(file, "runtime"), true, file);
    assert.equal(isPathAdmissibleForDuplicationScope(file, "fixtures/data"), false, file);
  }
  assert.equal(isPathAdmissibleForDuplicationScope("apps/mobile/data/catalog.ts", "fixtures/data"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/supabase/migration-contracts/community-subscriptions-migration.test.ts", "tests"), true);
});

test("canonicalizeJscpdOccurrencePath and readJscpdOccurrences reject external, nonexistent, malformed, cross-root, and ambiguous paths", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-path-reject-"));
  try {
    mkdirSync(path.join(root, "apps/web/src/utils"), { recursive: true });
    mkdirSync(path.join(root, "apps/mobile/utils"), { recursive: true });
    mkdirSync(path.join(root, "apps/mobile/scripts"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/src/utils/shared.ts"), "export const x = 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/mobile/utils/shared.ts"), "export const x = 2;\n", "utf8");
    writeFileSync(path.join(root, "apps/mobile/scripts/preflight.mjs"), "export const y = 1;\n", "utf8");

    const candidateFiles = new Set([
      "apps/web/src/utils/shared.ts",
      "apps/mobile/utils/shared.ts",
      "apps/mobile/scripts/preflight.mjs",
      "apps/web/src/lib/authz.ts",
    ]);

    // Legitimate path under repositoryRoot passes
    assert.equal(
      canonicalizeJscpdOccurrencePath(path.join(root, "apps/mobile/scripts/preflight.mjs"), root, { candidateFiles, scopeName: "runtime" }),
      "apps/mobile/scripts/preflight.mjs",
    );

    // Specific counter-examples from QUAL-DUP-001 residual defect: MUST ALL BE REJECTED
    assert.equal(canonicalizeJscpdOccurrencePath("/outside/apps/web/src/lib/nonexistent.ts", root, { candidateFiles }), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/consumer/repo-backup/apps/web/src/lib/nonexistent.ts", "/consumer/repo", { candidateFiles }), null);
    assert.equal(canonicalizeJscpdOccurrencePath("apps/web/src/lib/nonexistent.ts", root, { candidateFiles }), null);
    assert.equal(canonicalizeJscpdOccurrencePath("C:relative.ts", root), null);
    assert.equal(canonicalizeJscpdOccurrencePath("https://host/foo.ts", root), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/outside/apps/web/src/lib/authz.ts", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/etc/passwd", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("C:/Windows/System32/drivers/etc/hosts", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("../outside.ts", root), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/consumer/repo/apps/web/src/../../outside.ts", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("utils/shared.ts", root), null);

    // Scope admissibility checks
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.ts", "runtime"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.ts", "tests"), false);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.test.ts", "tests"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.test.ts", "runtime"), false);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/__tests__/support/helper.ts", "fixtures/data"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/supabase/tests/rls.sql", "sql-tests"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/node_modules/pkg/index.ts", "runtime"), false);

    const makeSarif = (uriA, uriB) => ({
      runs: [{
        results: [{
          locations: [{ physicalLocation: { artifactLocation: { uri: uriA }, region: { startLine: 1, endLine: 5 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: uriB }, region: { startLine: 1, endLine: 5 } } }],
          partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
        }],
      }],
    });
    const makeJson = (nameA, nameB) => ({
      duplicates: [{
        firstFile: { name: nameA, start: 1, end: 5 },
        secondFile: { name: nameB, start: 1, end: 5 },
      }],
    });

    // Cross-root mismatch between JSON and SARIF MUST be rejected
    assert.throws(
      () => readJscpdOccurrences(
        makeJson("/producerA/apps/web/src/lib/authz.ts", "/producerA/apps/web/src/utils/shared.ts"),
        makeSarif("/producerB/apps/web/src/lib/authz.ts", "/producerB/apps/web/src/utils/shared.ts"),
        "runtime",
        { repositoryRoot: "/producerA" },
      ),
      /invalid SARIF source location/,
    );
    assert.throws(
      () => readJscpdOccurrences(
        makeJson("apps/web/src/lib/nonexistent.ts", "apps/web/src/lib/authz.ts"),
        makeSarif("apps/web/src/lib/nonexistent.ts", "apps/web/src/lib/authz.ts"),
        "runtime",
        { repositoryRoot: root, candidateFiles },
      ),
      /invalid JSON source location/,
    );
    assert.throws(
      () => canonicalizeJscpdReports(makeJson("/outside/apps/web/src/a.ts", "apps/web/src/b.ts"), makeSarif("apps/web/src/a.ts", "apps/web/src/b.ts"), root),
      /external or ambiguous path/,
    );
    assert.throws(
      () => canonicalizeJscpdReports(makeJson("apps/web/src/a.ts", "apps/web/src/b.ts"), makeSarif("https://host/foo.ts", "apps/web/src/b.ts"), root),
      /external or ambiguous path/,
    );

    // listGitCandidateFiles on real repo HEAD
    const realRepoRoot = path.resolve(import.meta.dirname, "../..");
    const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: realRepoRoot, encoding: "utf8" }).trim();
    const realFiles = listGitCandidateFiles(realRepoRoot, headSha);
    assert.ok(realFiles.has("scripts/checks/duplication-policy.mjs"));
    assert.throws(() => listGitCandidateFiles(realRepoRoot, "short"), /full candidateSha/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check-duplication runScope produces portable canonical reports and formatDuplicationReport renders breakdown and justifications", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-check-dup-runscope-"));
  const reportOut = path.join(root, "persisted");
  try {
    mkdirSync(path.join(root, "scripts/checks"), { recursive: true });
    for (const scopeDir of DUPLICATION_SCOPES.runtime.paths) {
      mkdirSync(path.join(root, scopeDir), { recursive: true });
    }
    mkdirSync(path.join(root, "apps/web/src/lib"), { recursive: true });
    writeFileSync(path.join(root, "scripts/checks/duplication-runtime-baseline.json"), JSON.stringify({ version: 1, fingerprints: {} }), "utf8");
    const block = [
      "export function dupRunScope(alpha: number, beta: number, gamma: number) {",
      "  const stepOne = alpha + beta + 10;",
      "  const stepTwo = stepOne * gamma + 20;",
      "  const stepThree = stepTwo - alpha + beta + 30;",
      "  const stepFour = stepThree * 2 + alpha - gamma;",
      "  return [stepOne, stepTwo, stepThree, stepFour, alpha, beta, gamma].join(':');",
      "}",
    ].join("\n");
    writeFileSync(path.join(root, "apps/web/src/lib/one.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(root, "apps/web/src/lib/two.ts"), `${block}\n`, "utf8");

    const baseline = {
      scopes: {
        runtime: { files: 2, lines: 20, tokens: 200, clones: 1, fingerprints: 1, duplicatedLines: 7, duplicatedTokens: 71, percentage: 35, percentageTokens: 35.5 },
      },
    };
    const scopeResult = runScope("runtime", baseline, {
      reportDirectory: reportOut,
      rootDir: root,
      candidateFiles: new Set(["apps/web/src/lib/one.ts", "apps/web/src/lib/two.ts"]),
    });
    assert.equal(scopeResult.occurrences.length, 1);
    const persisted = JSON.parse(readFileSync(scopeResult.reportArtifacts.jsonPath, "utf8"));
    assert.deepEqual(
      [persisted.duplicates[0].firstFile.name, persisted.duplicates[0].secondFile.name].sort(),
      ["apps/web/src/lib/one.ts", "apps/web/src/lib/two.ts"],
    );

    const formatted = formatDuplicationReport({
      results: [scopeResult],
      toolVersion: { actual: DUPLICATION_TOOL_VERSION, expected: DUPLICATION_TOOL_VERSION },
      justificationReport: {
        keepIntentional: 1,
        noActionNoise: 0,
        staleKeepIntentional: ["runtime:aaaa1111bbbb2222"],
        staleNoActionNoise: [],
      },
      scope: "all",
    });
    assert.match(formatted, /RUNTIME_BREAKDOWN:/);
    assert.match(formatted, /STALE_KEEP_INTENTIONAL: runtime:aaaa1111bbbb2222/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("duplication-policy error and edge branches fail closed or classify deterministically", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-policy-branches-"));
  try {
    mkdirSync(path.join(root, "apps/web/src/dup"), { recursive: true });
    mkdirSync(path.join(root, "apps/web/data/dup"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/src/dup/item.ts"), "export const a = 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/web/data/dup/item.ts"), "export const b = 2;\n", "utf8");
    writeFileSync(path.join(root, "root-level.ts"), "export const c = 3;\n", "utf8");

    assert.deepEqual(findDuplicationPathMatches("", root), []);
    assert.deepEqual(findDuplicationPathMatches("apps/web/src/dup/item.ts", root), ["apps/web/src/dup/item.ts"]);
    assert.deepEqual(findDuplicationPathMatches("root-level.ts", root), ["root-level.ts"]);
    assert.equal(duplicationRuntimeForPath("dup/item.ts", root), "web");
    assert.equal(duplicationRuntimeForPath("root-level.ts", root), "unknown");
    assert.equal(duplicationRuntimeForPath("helper.py", root), "python");
    assert.equal(duplicationRuntimeForPath("query.sql", root), "sql");
    assert.equal(duplicationRuntimeForPath("", root), "unknown");

    assert.throws(() => buildJscpdArguments("runtime", "b.json", "out", ""), /non-empty string/);
    assert.throws(() => validateDuplicationMetricsBaseline({ schemaVersion: 1 }), /schemaVersion 2/);
    assert.throws(() => validateDuplicationMetricsBaseline({ schemaVersion: 2, sourceCommit: "bad" }), /full sourceCommit/);
    assert.throws(() => validateDuplicationMetricsBaseline({
      ...BASELINE,
      minLines: 99,
    }), /detector thresholds mismatch/);
    assert.throws(() => validateDuplicationMetricsBaseline({
      ...BASELINE,
      scopes: { ...BASELINE.scopes, runtime: { ...BASELINE.scopes.runtime, clones: -1 } },
    }), /invalid runtime\.clones/);

    assert.throws(() => evaluateDuplicationTarget({ lines: -1, tokens: 10, duplicatedLines: 0, duplicatedTokens: 0 }), /non-negative integer/);
    assert.throws(() => evaluateDuplicationTarget({ lines: 0, tokens: 10, duplicatedLines: 0, duplicatedTokens: 0 }), /positive totals/);
    assert.throws(() => nativeBaselineFingerprintCount({ version: 2 }), /version 1/);
    assert.throws(() => readJscpdFingerprints({ runs: [{ results: [{}] }] }), /jscpdCloneHash\/v1/);

    assert.throws(() => readJscpdOccurrences({ duplicates: [] }, { runs: [{ results: [] }] }, ""), /scope name/);
    assert.throws(() => readJscpdOccurrences({}, { runs: [{ results: [] }] }, "runtime"), /duplicates is required/);
    assert.throws(() => readJscpdOccurrences({ duplicates: [] }, {}, "runtime"), /runs\[0\]\.results/);
    assert.throws(() => readJscpdOccurrences({ duplicates: [{}] }, { runs: [{ results: [{}] }] }, "runtime"), /jscpdCloneHash\/v1/);
    assert.throws(() => readJscpdOccurrences({
      duplicates: [{
        firstFile: { name: "apps/web/src/a.ts", start: 1, end: 5 },
        secondFile: { name: "apps/web/src/b.ts", start: 1, end: 5 },
      }],
    }, {
      runs: [{
        results: [{
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/other.ts" }, region: { startLine: 1, endLine: 5 } } }],
          partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
        }],
      }],
    }, "runtime"), /second source location differs/);
    assert.throws(() => readJscpdOccurrences({
      duplicates: [{ firstFile: { name: "apps/web/src/a.ts", start: 1, end: 5 } }],
    }, {
      runs: [{
        results: [{
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
          partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
        }],
      }],
    }, "runtime"), /two source locations are required/);

    const baseReg = (justifications) => ({ schemaVersion: 1, justifications });
    const validEntry = {
      scope: "runtime",
      fingerprint: "a1b2c3d4e5f60718",
      classification: "KEEP_INTENTIONAL",
      reason: "Valid reason.",
      evidence: "apps/web/src/a.ts:1-5 et apps/web/src/b.ts:1-5",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    };
    const opts = { nativeBaselines: { runtime: { version: 1, fingerprints: { a1b2c3d4e5f60718: {} } } } };
    assert.throws(() => validateDuplicationJustificationsRegistry({ schemaVersion: 2 }, opts), /schemaVersion 1/);
    assert.throws(() => validateDuplicationJustificationsRegistry({ schemaVersion: 1, justifications: null }, opts), /justifications array/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([null]), opts), /must be an object/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, scope: "nope" }]), opts), /unknown scope/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, fingerprint: "bad" }]), opts), /invalid fingerprint/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([validEntry, validEntry]), opts), /duplicate entry/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, reason: "  " }]), opts), /non-empty reason/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, evidence: "" }]), opts), /non-empty evidence/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, reviewedRef: "short" }]), opts), /full reviewedRef SHA/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([validEntry]), {
      ...opts,
      reviewedRefValidation: { auditedSha: "short", gitRunner: () => {} },
    }), /full audited SHA/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([validEntry]), {
      ...opts,
      reviewedRefValidation: { auditedSha: "21c83ff399cb812c1dba18b1f19411b5fc7833e4", gitRunner: null },
    }), /Git runner/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("current occurrence evidence accepts paths relative to their scope and rejects different files", () => {
  const registry = {
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint: "a1b2c3d4e5f60718",
      classification: "KEEP_INTENTIONAL",
      reason: "Independent boundaries.",
      evidence: "app/server-translation-boundary.test.ts:9-25 et components/client-boundary.test.ts:8-24",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  };
  const options = {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { tests: new Set(["a1b2c3d4e5f60718"]) },
    currentOccurrencesByScope: { tests: [{
      fingerprint: "a1b2c3d4e5f60718",
      occurrenceA: { path: "apps/web/src/app/server-translation-boundary.test.ts", startLine: 9, endLine: 25 },
      occurrenceB: { path: "apps/web/src/components/client-boundary.test.ts", startLine: 8, endLine: 24 },
    }] },
  };
  assert.equal(validateDuplicationJustificationsRegistry(registry, options).keepIntentional, 1);
  const entry = registry.justifications[0];
  for (const evidence of [
    "(app/server-translation-boundary.test.ts:9-25), et `components/client-boundary.test.ts:8-24`",
    "[app/server-translation-boundary.test.ts], {components/client-boundary.test.ts}.",
    "(app\\server-translation-boundary.test.ts:9-25), et components/client-boundary.test.ts:8-24,",
  ]) {
    entry.evidence = evidence;
    assert.equal(validateDuplicationJustificationsRegistry(registry, options).keepIntentional, 1);
  }
  const occurrence = options.currentOccurrencesByScope.tests[0].occurrenceA;
  for (const wrongPath of [
    "apps/web/src/other/server-translation-boundary.test.ts",
    "apps/web/src/app/server-translation-boundary.test.tsx",
    "apps/web/src/app/server-translation-boundary.test.ts-extra",
  ]) {
    const original = occurrence.path;
    occurrence.path = wrongPath;
    assert.throws(() => validateDuplicationJustificationsRegistry(registry, options), /CURRENT occurrence pair/);
    occurrence.path = original;
  }
  options.currentOccurrencesByScope.tests[0].occurrenceB.path = "apps/web/src/other/client-boundary.test.ts";
  assert.throws(() => validateDuplicationJustificationsRegistry(registry, options), /CURRENT occurrence pair/);
});

test("duplication selection respects native language and corpus boundaries", () => {
  for (const [file, scope, expected] of [
    ["apps/web/instrumentation.ts", "runtime", true],
    ["apps/web/instrumentation-client.ts", "runtime", true],
    ["apps/web/supabase/migration-contracts/example.test.ts", "tests", true],
    ["e2e/example.sql", "runtime", false],
    ["e2e/example.sql", "sql-tests", true],
    ["e2e/example.test.ts", "sql-tests", false],
    ["scripts/data/example.mjs", "runtime", true],
    ["scripts/data/example.mjs", "fixtures/data", false],
  ]) assert.equal(isPathAdmissibleForDuplicationScope(file, scope), expected, `${file}: ${scope}`);
});
