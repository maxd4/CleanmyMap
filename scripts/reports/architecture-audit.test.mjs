import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  assertArchitectureAuditFresh,
  buildFolderMeasures,
  classifySourceRevision,
  collectImportGraph,
  coverageAvailability,
  formatUnresolvedImportSummary,
  readModularitySnapshot,
  writeArchitectureAuditArtifact,
} from "./architecture-audit.mjs";
import { collectArchitectureRows, collectMeasuredRows } from "../checks/top-heavy-measurement.mjs";
import { isAboveReview } from "../checks/top-heavy-policy.mjs";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

function canonicalRegistry(file = "src/deferred.ts") {
  const fields = [
    ["RESPONSIBILITIES", "responsabilité"],
    ["PUBLIC_CONTRACTS", "contrat public"],
    ["SIDE_EFFECTS", "aucun"],
    ["MAIN_CONSUMERS", "consommateurs"],
    ["TEST_BOUNDARY", "tests ciblés"],
    ["COUPLING", "couplage local"],
    ["NATURAL_EXTRACTION_BOUNDARY", "aucune"],
    ["ARCHITECTURE_DECISION", "DEFERRED_SPLIT"],
    ["RATIONALE", "décision justifiée"],
    ["PRIORITY", "LATER"],
    ["DEPENDENCY_OR_BLOCKER", "aucun"],
    ["NEXT_TRIGGER", "évolution"],
  ];
  const tick = String.fromCharCode(96);
  return [
    "<!-- RADAR:HUMAN_DECISIONS:BEGIN -->",
    "| PATH | ARCHITECTURE_DECISION | PRIORITY | DEPENDENCY_OR_BLOCKER | NEXT_TRIGGER |",
    "| --- | --- | --- | --- | --- |",
    "| " + tick + file + tick + " | DEFERRED_SPLIT | LATER | aucun | évolution |",
    "",
    "#### " + tick + file + tick,
    "",
    "| Champ | Valeur |",
    "| --- | --- |",
    ...fields.map(([field, value]) => "| " + field + " | " + value + " |"),
    "<!-- RADAR:HUMAN_DECISIONS:END -->",
  ].join("\n");
}

function metric() {
  return { total: 1, covered: 1, pct: 100 };
}

function coverageSummary() {
  return {
    total: { statements: metric(), branches: metric(), functions: metric(), lines: metric() },
    "src/lib/auth/auth.ts": { statements: metric(), branches: metric(), functions: metric(), lines: metric() },
    "src/lib/actions/actions.ts": { statements: metric(), branches: metric(), functions: metric(), lines: metric() },
    "src/app/api/actions/[actionId]/formalities/index.ts": { statements: metric(), branches: metric(), functions: metric(), lines: metric() },
    "src/lib/route/route.ts": { statements: metric(), branches: metric(), functions: metric(), lines: metric() },
    "src/lib/supabase/client.ts": { statements: metric(), branches: metric(), functions: metric(), lines: metric() },
  };
}

function coverageFixture({ evidence = null, summary = coverageSummary() } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-architecture-coverage-"));
  fs.mkdirSync(path.join(root, "apps", "web", "coverage"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps", "web", "coverage", "coverage-summary.json"), JSON.stringify(summary), "utf8");
  if (evidence) fs.writeFileSync(path.join(root, "apps", "web", "coverage", "coverage-evidence.json"), JSON.stringify(evidence), "utf8");
  return root;
}

function coverageView() {
  const baseline = JSON.stringify({ sourceCommit: SHA_B });
  return {
    isFile: (file) => file === "scripts/checks/coverage-baseline.json" || file === "scripts/checks/coverage-mobile-baseline.json",
    readText: () => baseline,
  };
}

function coverageArgs(root, overrides = {}) {
  return {
    root,
    view: coverageView(),
    auditedSha: SHA_A,
    auditedHead: SHA_A,
    classify: () => false,
    scope: "web",
    baselineFile: "scripts/checks/coverage-baseline.json",
    worktreeClean: true,
    ...overrides,
  };
}

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test("classifies exact, ancestor, stale, and missing source revisions", () => {
  const head = "a".repeat(40);
  assert.equal(classifySourceRevision({ sourceSha: head, auditedSha: head }), "CURRENT_SHA");
  assert.equal(classifySourceRevision({ sourceSha: "b".repeat(40), auditedSha: head, isAncestor: () => true }), "ANCESTOR_BASELINE");
  assert.equal(classifySourceRevision({ sourceSha: "b".repeat(40), auditedSha: head }), "STALE_SNAPSHOT");
  assert.equal(classifySourceRevision({ sourceSha: null, auditedSha: head }), "MISSING");
});

test("freshness assertion rejects an artifact attached to another SHA", () => {
  const sha = "a".repeat(40);
  const artifact = { sourceSha: sha, freshness: { status: "CURRENT_SHA" } };
  assert.equal(assertArchitectureAuditFresh(artifact, sha), artifact);
  assert.throws(() => assertArchitectureAuditFresh(artifact, "b".repeat(40)), /not current/);
  assert.throws(() => assertArchitectureAuditFresh({ ...artifact, freshness: { status: "HISTORICAL_SNAPSHOT" } }, sha), /not current/);
});

test("architecture audit writes through its canonical reports reservation", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-architecture-output-"));
  const oldShas = ["1", "2", "3"].map((digit) => digit.repeat(40));
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    oldShas.forEach((sha, index) => {
      const directory = path.join(root, "artifacts", "reports", "architecture", sha);
      fs.mkdirSync(directory, { recursive: true });
      const report = path.join(directory, "architecture.json");
      fs.writeFileSync(report, JSON.stringify({ schemaVersion: 3, sourceSha: sha }));
      const old = new Date(Date.now() - (60 - index * 10) * 24 * 60 * 60 * 1000);
      fs.utimesSync(report, old, old);
    });
    const artifact = { sourceSha: SHA_A, schemaVersion: 3, imports: { edges: [] } };
    const output = writeArchitectureAuditArtifact({ root, artifact });
    assert.equal(path.relative(root, output).replaceAll("\\", "/"), `artifacts/reports/architecture/${SHA_A}/architecture.json`);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), artifact);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "reports", "architecture", oldShas[0])), false);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "reports", "architecture", oldShas[1])), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "reports", "architecture", oldShas[2])), true);
    assert.throws(() => writeArchitectureAuditArtifact({ root, artifact, outputPath: "artifacts/architecture/legacy.json" }), /canonical artifacts\/reports path/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("architecture audit reads deferred decisions from the separate registry", () => {
  const radar = "`RADAR_REF=" + SHA_A + "`\n[modularity-decisions.md](./modularity-decisions.md)";
  const registry = canonicalRegistry();
  const view = {
    isFile: (file) => file === "documentation/architecture/monolith-split-plan.md" || file === "documentation/architecture/modularity-decisions.md",
    readText: (file) => file.endsWith("monolith-split-plan.md") ? radar : registry,
  };
  const snapshot = readModularitySnapshot(view, SHA_A);
  assert.equal(snapshot.decisionSource, "documentation/architecture/modularity-decisions.md");
  assert.deepEqual(snapshot.deferredSplit, ["src/deferred.ts"]);
});

test("architecture audit keeps reading legacy integrated decisions for old snapshots", () => {
  const radar = "`RADAR_REF=" + SHA_B + "`\n<!-- RADAR:HUMAN_DECISIONS:BEGIN -->\n| PATH | DECISION | PRIORITY | SIGNALS | BLOCKER / NEXT_TRIGGER |\n| --- | --- | --- | --- | --- |\n| `src/legacy.ts` | DEFERRED_SPLIT | LATER | — | wait |\n<!-- RADAR:HUMAN_DECISIONS:END -->";
  const view = {
    isFile: (file) => file === "documentation/architecture/monolith-split-plan.md",
    readText: () => radar,
  };
  const snapshot = readModularitySnapshot(view, SHA_B);
  assert.equal(snapshot.decisionSource, "documentation/architecture/monolith-split-plan.md");
  assert.deepEqual(snapshot.deferredSplit, ["src/legacy.ts"]);
});

test("architecture audit fails explicitly when a new radar has no registry", () => {
  const view = {
    isFile: (file) => file === "documentation/architecture/monolith-split-plan.md",
    readText: () => "`RADAR_REF=" + SHA_A + "`\n[modularity-decisions.md](./modularity-decisions.md)",
  };
  assert.throws(() => readModularitySnapshot(view, SHA_A), /Registre canonique/);
});

test("import graph reports resolved relative and alias edges without claiming external modules", () => {
  const files = {
    "apps/web/tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
    "apps/web/src/domain/a.ts": "import { b } from './b'; import { c } from '@/domain/c'; import React from 'react';\n",
    "apps/web/src/domain/b.ts": "export const b = 1;\n",
    "apps/web/src/domain/c.ts": "export const c = 1;\n",
  };
  const view = {
    isFile: (file) => Object.hasOwn(files, file),
    readText: (file) => files[file],
  };
  const rows = Object.keys(files).map((file) => ({ file, kind: "runtime", lines: 1, bytes: files[file].length }));
  const graph = collectImportGraph(view, rows);
  assert.equal(graph.available, true);
  assert.equal(graph.unresolvedLocalImports, 0);
  assert.deepEqual(graph.modules.find((entry) => entry.file.endsWith("/a.ts")), {
    file: "apps/web/src/domain/a.ts",
    domain: "web/domain",
    importsOut: 2,
    importsIn: 0,
  });
  assert.equal(graph.modules.find((entry) => entry.file.endsWith("/b.ts")).importsIn, 1);
  assert.equal(graph.modules.find((entry) => entry.file.endsWith("/c.ts")).importsIn, 1);
});

test("classifies unresolved imports by scope, source evidence, assets, generated paths and resolver limits", () => {
  const files = {
    "apps/web/tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
    "apps/web/src/domain/web.ts": [
      "import './resolved';",
      "import '@/domain/resolved';",
      "import './resolved.ts?configuration-test';",
      "import './missing.ts';",
      "import './assets/logo.svg?url';",
      "import './assets/theme';",
      "// import './comment-only.ts';",
      "import '../generated/schema';",
    ].join("\n"),
    "apps/web/src/domain/parse-error.ts": "import './unmeasured.ts';\nconst invalid: = ;\n",
    "apps/web/src/domain/fixture.test.ts": "const fixtureSource = `import './fixture-only.ts';`;\n",
    "apps/web/src/domain/resolved.ts": "export const resolved = true;\n",
    "apps/web/src/domain/assets/logo.svg": "<svg />\n",
    "apps/web/src/domain/assets/theme.css": "body {}\n",
    "apps/mobile/src/mobile.ts": "import '@/screen';\nimport './screen';\n",
    "apps/mobile/src/screen.ios.tsx": "export default function Screen() {}\n",
    "scripts/checks/fixtures/architecture-import-boundary/web/tsconfig.json": JSON.stringify({
      compilerOptions: { baseUrl: "./src", paths: { "@/*": ["*"] } },
    }),
    "scripts/checks/fixtures/architecture-import-boundary/web/src/components/alias.ts": "import '@/lib/domain/contracts';\n",
    "scripts/checks/fixtures/architecture-import-boundary/web/src/lib/domain/contracts.ts": "export const fixtureContract = true;\n",
    "scripts/tool.mjs": "import '@/not-a-configured-alias';\nimport './node-extensionless';\n",
    "scripts/node-extensionless.mjs": "export const nodeTarget = true;\n",
    "scripts/security/semgrep/fixtures/safe-redirect.ts": "import '@/lib/auth/redirect-url';\n",
  };
  const view = {
    isFile: (file) => Object.hasOwn(files, file),
    readText: (file) => files[file],
  };
  const rows = Object.keys(files).map((file) => ({ file, kind: "runtime", lines: 1, bytes: files[file].length }));
  const graph = collectImportGraph(view, rows);
  const bySpecifier = new Map(graph.unresolvedImportAudit.items.map((item) => [`${item.scope}:${item.specifier}`, item]));

  assert.equal(graph.unresolvedLocalImports, 9);
  assert.equal(graph.unresolvedImportAudit.method, "collectImportGraph");
  assert.equal(bySpecifier.get("web:./missing.ts").classification, "BROKEN_REFERENCE");
  assert.equal(bySpecifier.get("web:./missing.ts").reason, "NO_FILE_MATCHES_LOCAL_IMPORT_CANDIDATES");
  assert.equal(bySpecifier.has("web:./resolved.ts?configuration-test"), false);
  assert.equal(bySpecifier.has("web:./assets/logo.svg?url"), false);
  assert.equal(bySpecifier.get("web:./assets/theme").classification, "EXPECTED_EXTERNAL_OR_ASSET");
  assert.equal(bySpecifier.get("web:../generated/schema").classification, "RESOLVER_LIMITATION");
  assert.equal(bySpecifier.get("mobile:@/screen").classification, "RESOLVER_LIMITATION");
  assert.equal(bySpecifier.get("mobile:./screen").classification, "RESOLVER_LIMITATION");
  assert.equal(bySpecifier.get("scripts:@/not-a-configured-alias").classification, "RESOLVER_LIMITATION");
  assert.equal(bySpecifier.get("scripts:./node-extensionless").classification, "BROKEN_REFERENCE");
  assert.equal(bySpecifier.get("scripts:./node-extensionless").reason, "NODE_ESM_REQUIRES_EXPLICIT_EXTENSION");
  assert.equal(bySpecifier.get("web:./unmeasured.ts").classification, "NOT_MEASURED");
  assert.equal(bySpecifier.get("scripts:@/lib/auth/redirect-url").classification, "NOT_MEASURED");
  assert.equal(bySpecifier.get("scripts:@/lib/auth/redirect-url").reason, "FIXTURE_SOURCE_HAS_NO_RUNTIME_IMPORT_RESOLUTION_SCOPE");
  assert.equal(graph.unresolvedImportAudit.summary.total, 9);
  assert.equal(graph.unresolvedImportAudit.items.some((item) => item.specifier.includes("comment-only") || item.specifier.includes("fixture-only")), false);
  assert.deepEqual(graph.unresolvedImportAudit.summary.classifications, {
    BROKEN_REFERENCE: 2,
    EXPECTED_EXTERNAL_OR_ASSET: 1,
    RESOLVER_LIMITATION: 4,
    NOT_MEASURED: 2,
  });
  assert.match(formatUnresolvedImportSummary({ sourceSha: SHA_A, importGraph: graph }), /BROKEN_REFERENCE 2.*NOT_MEASURED 2/);
  assert.match(formatUnresolvedImportSummary({ sourceSha: SHA_A, importGraph: graph }), /web\.ts:L4 \[web\] \.\/missing\.ts/);
});

test("keeps an unavailable import audit explicitly NOT_MEASURED in the human summary", () => {
  const summary = formatUnresolvedImportSummary({
    sourceSha: SHA_B,
    importGraph: { unresolvedImportAudit: { available: false, reason: "SOURCE_UNAVAILABLE" } },
  });
  assert.match(summary, /SHA b{40}.*NOT_MEASURED: SOURCE_UNAVAILABLE/);
});

test("coverage audit accepts only validated web evidence for the exact audited SHA", () => {
  const root = coverageFixture({ evidence: { gitHead: SHA_A, candidateFingerprint: "candidate" } });
  try {
    const result = coverageAvailability(coverageArgs(root, {
      validateEvidence: () => ({ gitHead: SHA_A, candidateFingerprint: "candidate" }),
    }));
    assert.equal(result.available, true);
    assert.equal(result.proofStatus, "VALID");
    assert.equal(result.availabilityReason, null);
    assert.equal(result.metrics.metrics.lines.covered, 1);
  } finally {
    cleanup(root);
  }
});

test("coverage audit distinguishes missing, stale, and incoherent web evidence", () => {
  const missingRoot = coverageFixture();
  try {
    const result = coverageAvailability(coverageArgs(missingRoot));
    assert.equal(result.available, false);
    assert.equal(result.availabilityReason, "EVIDENCE_MISSING");
  } finally {
    cleanup(missingRoot);
  }

  const staleRoot = coverageFixture({ evidence: { gitHead: SHA_B, candidateFingerprint: "old" } });
  try {
    const result = coverageAvailability(coverageArgs(staleRoot));
    assert.equal(result.available, false);
    assert.equal(result.proofStatus, "STALE_OR_INCOHERENT");
    assert.equal(result.availabilityReason, "EVIDENCE_STALE_OR_INCOHERENT");
  } finally {
    cleanup(staleRoot);
  }

  const incoherentRoot = coverageFixture({ evidence: { gitHead: SHA_A, candidateFingerprint: "candidate" } });
  try {
    const result = coverageAvailability(coverageArgs(incoherentRoot, {
      validateEvidence: () => { throw new Error("configuration mismatch"); },
    }));
    assert.equal(result.available, false);
    assert.equal(result.proofStatus, "STALE_OR_INCOHERENT");
    assert.equal(result.availabilityReason, "EVIDENCE_INVALID_OR_INCOHERENT");
  } finally {
    cleanup(incoherentRoot);
  }
});

test("mobile coverage is unavailable without a mobile evidence producer", () => {
  const root = coverageFixture();
  try {
    const result = coverageAvailability(coverageArgs(root, {
      scope: "mobile",
      baselineFile: "scripts/checks/coverage-mobile-baseline.json",
    }));
    assert.equal(result.available, false);
    assert.equal(result.metrics, null);
    assert.equal(result.availabilityReason, "EVIDENCE_NOT_PRODUCED");
  } finally {
    cleanup(root);
  }
});

test("architecture inventory includes first-party MJS and JS, classifies tests, and excludes vendor", () => {
  const files = {
    "scripts/tool.mjs": "import './helper.mjs'; import './helper.js'; import './vendor/third-party.mjs';\n",
    "scripts/helper.mjs": "export const helper = true;\n",
    "scripts/helper.js": "export const helperJs = true;\n",
    "scripts/tool.test.mjs": "export const test = true;\n",
    "scripts/vendor/third-party.mjs": "export const vendor = true;\n",
    "scripts/assets/large-icon.mjs": "export const asset = true;\n" + "x\n".repeat(700),
    "scripts/migrations/20261103000000-large.mjs": "export const migration = true;\n" + "x\n".repeat(700),
    "scripts/generated/large.mjs": "// @generated\nexport const generated = true;\n" + "x\n".repeat(700),
    "scripts/radar.ts": "export const radar = true;\n" + "x\n".repeat(601),
  };
  const view = {
    listFiles: () => Object.keys(files),
    readBinary: (file) => Buffer.from(files[file]),
  };
  const architectureRows = collectArchitectureRows(view, ["scripts"]);
  assert.ok(architectureRows.some((row) => row.file === "scripts/tool.mjs" && row.kind === "runtime"));
  assert.ok(architectureRows.some((row) => row.file === "scripts/tool.test.mjs" && row.kind === "test"));
  assert.equal(architectureRows.some((row) => row.file.includes("vendor")), false);
  assert.equal(architectureRows.some((row) => row.file.includes("assets")), false);
  assert.equal(architectureRows.some((row) => row.file.includes("migrations")), false);
  const generated = architectureRows.find((row) => row.file === "scripts/generated/large.mjs");
  assert.equal(generated?.generated, true);
  assert.equal(isAboveReview(generated), false);

  const radarRows = collectMeasuredRows(view, ["scripts"]);
  assert.deepEqual(radarRows.map((row) => row.file), Object.keys(files));
  assert.equal(isAboveReview(radarRows.find((row) => row.file === "scripts/radar.ts")), true);

  const graph = collectImportGraph(
    { ...view, isFile: (file) => Object.hasOwn(files, file), readText: (file) => files[file] },
    architectureRows,
  );
  assert.equal(graph.unresolvedLocalImports, 0);
  assert.equal(graph.excludedLocalImports, 1);
  assert.equal(graph.modules.find((entry) => entry.file === "scripts/tool.mjs").importsOut, 2);
});

test("counts only immediate subfolders with sources included in the architecture inventory", () => {
  const files = {
    "scripts/root.mjs": "export const root = true;\n",
    "scripts/measured/source.mjs": "export const measured = true;\n",
    "scripts/assets/icon.mjs": "export const asset = true;\n",
    "scripts/migrations/upgrade.mjs": "export const migration = true;\n",
    "scripts/vendor/dependency.mjs": "export const vendor = true;\n",
  };
  const view = {
    listFiles: () => Object.keys(files),
    readBinary: (file) => Buffer.from(files[file]),
  };
  const rows = collectArchitectureRows(view, ["scripts"]);
  const folders = buildFolderMeasures(rows, { scanRoots: ["scripts"] }).folders;
  const scriptsFolder = folders.find((folder) => folder.path === "scripts");

  assert.deepEqual(rows.map((row) => row.file), ["scripts/root.mjs", "scripts/measured/source.mjs"]);
  assert.equal(scriptsFolder?.subfolders.direct, 1);
  assert.equal(folders.some((folder) => folder.path === "scripts/assets"), false);
  assert.equal(folders.some((folder) => folder.path === "scripts/migrations"), false);
  assert.equal(folders.some((folder) => folder.path === "scripts/vendor"), false);
});

test("folder inventory reports direct and recursive composition without inventing a concentration threshold", () => {
  const rows = [
    { file: "apps/web/src/domain/root.ts", kind: "runtime", lines: 10, bytes: 10, generated: false },
    { file: "apps/web/src/domain/config.ts", kind: "data/config", lines: 10, bytes: 10, generated: false },
    { file: "apps/web/src/domain/nested/large.ts", kind: "runtime", lines: 601, bytes: 10, generated: false },
    { file: "apps/web/src/domain/nested/large.test.ts", kind: "test", lines: 20, bytes: 10, generated: false },
  ];

  const inventory = buildFolderMeasures(rows, {
    scanRoots: ["apps/web/src"],
    deferredSplit: ["apps/web/src/domain/root.ts"],
  });

  const domain = inventory.folders.find((folder) => folder.path === "apps/web/src/domain");
  assert.deepEqual(domain?.files, { direct: 2, recursive: 4 });
  assert.deepEqual(domain?.kinds.recursive, { runtime: 2, tests: 1, other: 1 });
  assert.equal(domain?.depth.relative, 1);
  assert.equal(domain?.concentration.directFileShare, 0.5);
  assert.equal(domain?.concentration.dominantKind, "runtime");
  assert.equal(domain?.review.required, true);
  assert.deepEqual(domain?.review.reasons, ["REVIEW_FILE", "DEFERRED_SPLIT"]);

  const nested = inventory.folders.find((folder) => folder.path === "apps/web/src/domain/nested");
  assert.deepEqual(nested?.files, { direct: 2, recursive: 2 });
  assert.deepEqual(nested?.kinds.direct, { runtime: 1, tests: 1, other: 0 });
  assert.equal(nested?.depth.span, 1);
  assert.deepEqual(inventory.foldersRequiringReview.map((folder) => folder.path), [
    "apps/web/src",
    "apps/web/src/domain",
    "apps/web/src/domain/nested",
  ]);
});
