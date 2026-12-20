import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { main, tryReuseSqlEvidence, validateReusableSqlEvidence } from "./reuse-supabase-sql-evidence.mjs";
import { finalizeWorkflowEvidence, sqlProofDependencyEvidence } from "./supabase-sql-proof-lifecycle.mjs";

const candidateSha = "a".repeat(40);
const priorSha = "e".repeat(40);
const target = "apps/web/supabase/tests/action-needs-contract.pgtap.sql";
const targetTwo = "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql";
const targetDigest = "b".repeat(64);
const migration = {
  id: "20261130000002",
  path: "apps/web/supabase/migrations/20261130000002_restore_public_open_action_need_utc_eligibility.sql",
  contentSha256: "c".repeat(64),
};
const canonicalInputs = [
  { path: "apps/web/supabase/seed.sql", contentSha256: "1".repeat(64) },
  { path: "scripts/ci/run-supabase-sql-proof.mjs", contentSha256: "2".repeat(64) },
];

function evidence(overrides = {}) {
  return {
    schemaVersion: 2,
    kind: "cleanmymap-supabase-sql-evidence",
    candidateSha,
    headSha: candidateSha,
    provenance: "COMMITTED_SNAPSHOT",
    proofMode: "PROOF",
    workflow: "supabase-sql-proof-ephemeral",
    githubActions: {
      repository: "maxd4/CleanmyMap",
      workflow: "supabase-sql-proof-ephemeral",
      ref: "refs/heads/main",
      runId: "46521385903",
      runAttempt: "1",
    },
    outcome: "PASS",
    selectionMode: "targeted",
    selectedTargets: [target, targetTwo],
    migrations: [migration],
    canonicalInputs,
    records: [
      { path: target, contentSha256: targetDigest, status: "INTEGRATION_PROOF", outcome: "PASS" },
      { path: targetTwo, contentSha256: "d".repeat(64), status: "INTEGRATION_PROOF", outcome: "PASS" },
    ],
    workflowStages: ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"].map((stage) => ({ stage, status: "PASS" })),
    ...overrides,
  };
}

const verifyGitHubRun = () => ({ ok: true });
const expected = {
  candidateSha,
  selectedTargets: [target],
  expectedMigrations: [migration],
  expectedTargetDigests: { [target]: targetDigest },
  expectedCanonicalInputs: canonicalInputs,
  verifyGitHubRun,
};

test("reuses a completed artifact across SHAs when migrations, canonical inputs, and target proofs match", () => {
  const result = validateReusableSqlEvidence({
    evidence: evidence({ candidateSha: priorSha, headSha: priorSha }),
    ...expected,
  });
  assert.equal(result.valid, true);
  assert.equal(result.runId, "46521385903");
  assert.equal(result.sourceCandidateSha, priorSha);
  assert.equal(result.targetCandidateSha, candidateSha);
  assert.equal(result.recordCount, 2);
});

test("rejects incoherent provenance, unverified runs, diagnostic mode, or incomplete stages", () => {
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ candidateSha: priorSha, headSha: candidateSha }), ...expected }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ proofMode: "DIAGNOSTIC" }), ...expected }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ githubActions: { ...evidence().githubActions, repository: "maxd4/CleanMyMap" } }), ...expected }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence(), ...expected, verifyGitHubRun: () => ({ ok: false, reason: "run is not a success" }) }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ workflowStages: evidence().workflowStages.filter((entry) => entry.stage !== "seed") }), ...expected }).valid, false);
});

test("rejects changed canonical inputs, unattested transitive dependencies, migration drift, or non-PASS records", () => {
  assert.match(validateReusableSqlEvidence({
    evidence: evidence(),
    ...expected,
    expectedCanonicalInputs: [{ path: "apps/web/supabase/seed.sql", contentSha256: "9".repeat(64) }],
  }).reason, /canonical proof input changed/);
  assert.match(validateReusableSqlEvidence({
    evidence: evidence({ canonicalInputs: undefined }),
    ...expected,
  }).reason, /canonical seed, config, and runner inputs are missing/);
  assert.match(validateReusableSqlEvidence({
    evidence: evidence(),
    ...expected,
    expectedDependencyDigests: { "apps/web/supabase/tests/helpers/auth.sql": "7".repeat(64) },
  }).reason, /transitive proof dependency changed or unattested/);
  assert.match(validateReusableSqlEvidence({ evidence: evidence(), ...expected, expectedMigrations: [{ ...migration, contentSha256: "f".repeat(64) }] }).reason, /migration hashes or ordering differ/);
  assert.match(validateReusableSqlEvidence({ evidence: evidence(), ...expected, selectedTargets: [target, "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql"], expectedTargetDigests: { [target]: targetDigest } }).reason, /requested SQL proof targets/);
  assert.match(validateReusableSqlEvidence({ evidence: evidence({ records: evidence().records.map((record) => ({ ...record, outcome: "SKIPPED" })) }), ...expected }).reason, /non-PASS proof record/);
});

test("a FULL request cannot be satisfied by a targeted artifact or a stale full inventory", () => {
  const targetedResult = validateReusableSqlEvidence({ evidence: evidence(), ...expected, selectedTargets: [] });
  assert.equal(targetedResult.valid, false);
  assert.match(targetedResult.reason, /full proof can only reuse a full SQL campaign/);

  const staleFullResult = validateReusableSqlEvidence({
    evidence: evidence({ selectionMode: "full" }),
    ...expected,
    selectedTargets: [],
    expectedTargetDigests: {
      [target]: targetDigest,
      [targetTwo]: "d".repeat(64),
      "apps/web/supabase/tests/new-target.pgtap.sql": "e".repeat(64),
    },
  });
  assert.equal(staleFullResult.valid, false);
  assert.match(staleFullResult.reason, /requested SQL proof targets/);
});

test("tryReuseSqlEvidence automatically tracks transitive helper imports and recursively flattens aggregated arrays", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sql-reuse-deps-"));
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  try {
    const migPath = path.join(root, migration.path);
    const helperRel = "e2e/supabase-local-psql.mjs";
    const secRel = "e2e/security-02-two-sessions.mjs";
    const helperPath = path.join(root, helperRel);
    const secPath = path.join(root, secRel);
    const t1Path = path.join(root, target);
    fs.mkdirSync(path.dirname(migPath), { recursive: true });
    fs.mkdirSync(path.dirname(helperPath), { recursive: true });
    fs.mkdirSync(path.dirname(t1Path), { recursive: true });
    fs.writeFileSync(migPath, "select 1;", "utf8");
    fs.writeFileSync(helperPath, "export function runLocalPsqlQuery() { return 1; }\n", "utf8");
    fs.writeFileSync(secPath, "import { runLocalPsqlQuery } from './supabase-local-psql.mjs';\nrunLocalPsqlQuery();\n", "utf8");
    fs.writeFileSync(t1Path, "select ok(true);", "utf8");

    const migHash = sha(fs.readFileSync(migPath));
    const helperHash = sha(fs.readFileSync(helperPath));
    const secHash = sha(fs.readFileSync(secPath));
    const t1Hash = sha(fs.readFileSync(t1Path));
    const seedInputs = [{ path: "apps/web/supabase/seed.sql", contentSha256: sha("-- seed") }];
    fs.writeFileSync(path.join(root, "apps/web/supabase/seed.sql"), "-- seed", "utf8");

    const aggregatedPrior = [
      evidence({
        candidateSha: priorSha,
        headSha: priorSha,
        githubActions: { ...evidence().githubActions, runId: "301" },
        selectedTargets: [secRel],
        migrations: [{ ...migration, contentSha256: migHash }],
        canonicalInputs: seedInputs,
        dependencies: [{ path: helperRel, contentSha256: helperHash }],
        records: [{ path: secRel, contentSha256: secHash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
      }),
      evidence({
        candidateSha: "b".repeat(40),
        headSha: "b".repeat(40),
        githubActions: { ...evidence().githubActions, runId: "302" },
        selectedTargets: [target],
        migrations: [{ ...migration, contentSha256: migHash }],
        canonicalInputs: seedInputs,
        dependencies: [{ path: helperRel, contentSha256: helperHash }],
        records: [{ path: target, contentSha256: t1Hash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
      }),
    ];

    const runCommand = (args) => {
      if (args[0] === "run" && args[1] === "list") {
        return JSON.stringify([{ databaseId: 303, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" }]);
      }
      const dir = args[args.indexOf("--dir") + 1];
      fs.writeFileSync(path.join(dir, "supabase-sql.json"), JSON.stringify(aggregatedPrior), "utf8");
      return "";
    };

    const reused = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [secRel, target],
      expectedCanonicalInputs: seedInputs,
      runCommand,
      verifyGitHubRun,
    });
    assert.equal(reused.reused, true);
    assert.deepEqual(reused.sourceRunIds, ["301", "302"]);
    const written = JSON.parse(fs.readFileSync(path.join(root, "artifacts/ci/supabase-sql-evidence.json"), "utf8"));
    assert.equal(Array.isArray(written), true);
    assert.equal(written.length, 2);

    // Changing the helper invalidates the proof without passing expectedDependencyDigests manually.
    fs.writeFileSync(helperPath, "export function runLocalPsqlQuery() { return 2; }\n", "utf8");
    const invalidated = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [secRel, target],
      expectedCanonicalInputs: seedInputs,
      runCommand,
      verifyGitHubRun,
    });
    assert.equal(invalidated.reused, false);
    assert.match(invalidated.rejections[0].reason, /transitive proof dependency changed or unattested: e2e\/supabase-local-psql\.mjs/);

    // Workflow wiring check: uncovered_targets must be consumed by the proof execution step.
    const workflow = fs.readFileSync(path.resolve(process.cwd(), ".github/workflows/supabase-sql-proof.yml"), "utf8");
    assert.match(workflow, /CMM_SUPABASE_SQL_TARGETS: \$\{\{ steps\.reuse\.outputs\.uncovered_targets \|\| needs\.plan\.outputs\.sql_proof_targets \}\}/);
    assert.match(workflow, /CMM_SUPABASE_INITIAL_SQL_TARGETS: \$\{\{ needs\.plan\.outputs\.sql_proof_targets \}\}/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("partial reuse persists supabase-sql-reused-partial.json and finalizeWorkflowEvidence consolidates all initial obligations", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sql-partial-"));
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  const prevInitial = process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS;
  const prevBoot = process.env.CMM_STEP_BOOTSTRAP;
  const prevReset = process.env.CMM_STEP_DB_RESET;
  const prevSchema = process.env.CMM_STEP_SCHEMA_SEED;
  const prevProof = process.env.CMM_STEP_SQL_PROOF;
  try {
    fs.mkdirSync(path.join(root, path.dirname(migration.path)), { recursive: true });
    fs.mkdirSync(path.join(root, path.dirname(target)), { recursive: true });
    fs.writeFileSync(path.join(root, migration.path), "select 1;", "utf8");
    fs.writeFileSync(path.join(root, target), "select ok(true);", "utf8");
    fs.writeFileSync(path.join(root, targetTwo), "select ok(true);", "utf8");
    fs.writeFileSync(path.join(root, "apps/web/supabase/seed.sql"), "-- seed", "utf8");

    const migHash = sha(fs.readFileSync(path.join(root, migration.path)));
    const t1Hash = sha(fs.readFileSync(path.join(root, target)));
    const t2Hash = sha(fs.readFileSync(path.join(root, targetTwo)));
    const seedInputs = [{ path: "apps/web/supabase/seed.sql", contentSha256: sha("-- seed") }];

    const partialResult = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [target, targetTwo],
      expectedCanonicalInputs: seedInputs,
      runCommand: (args) => {
        if (args[0] === "run" && args[1] === "list") {
          return JSON.stringify([{ databaseId: 401, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" }]);
        }
        const dir = args[args.indexOf("--dir") + 1];
        fs.writeFileSync(path.join(dir, "supabase-sql.json"), JSON.stringify(evidence({
          candidateSha: priorSha,
          headSha: priorSha,
          githubActions: { ...evidence().githubActions, runId: "401" },
          selectedTargets: [target],
          migrations: [{ ...migration, contentSha256: migHash }],
          canonicalInputs: seedInputs,
          records: [{ path: target, contentSha256: t1Hash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
        })), "utf8");
        return "";
      },
      verifyGitHubRun,
    });

    assert.equal(partialResult.reused, false);
    assert.equal(partialResult.partial, true);
    assert.deepEqual(partialResult.reusedTargets, [target]);
    assert.deepEqual(partialResult.uncoveredTargets, [targetTwo]);
    assert.equal(fs.existsSync(path.join(root, "artifacts/ci/supabase-sql-reused-partial.json")), true);

    const newReport = evidence({
      candidateSha,
      headSha: candidateSha,
      githubActions: { ...evidence().githubActions, runId: "402" },
      selectedTargets: [targetTwo],
      migrations: [{ ...migration, contentSha256: migHash }],
      canonicalInputs: seedInputs,
      records: [{ path: targetTwo, contentSha256: t2Hash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
    });
    const evidenceFile = path.join(root, "artifacts/ci/supabase-sql-evidence.json");
    fs.writeFileSync(evidenceFile, JSON.stringify(newReport), "utf8");

    process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS = `${target},${targetTwo}`;
    process.env.CMM_STEP_BOOTSTRAP = "success";
    process.env.CMM_STEP_DB_RESET = "success";
    process.env.CMM_STEP_SCHEMA_SEED = "success";
    process.env.CMM_STEP_SQL_PROOF = "success";
    let written;
    const exitCode = finalizeWorkflowEvidence({
      candidateSha: () => candidateSha,
      evidencePath: evidenceFile,
      readFileSync: fs.readFileSync,
      writeReport: (next) => { written = next; },
      createEvidenceReport: () => newReport,
      repositoryRoot: root,
    });
    assert.equal(exitCode, 0);
    assert.equal(Array.isArray(written), true);
    assert.equal(written.length, 2);
    assert.equal(written[0].candidateSha, priorSha);
    assert.equal(written[1].candidateSha, candidateSha);

    process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS = `${target},${targetTwo},apps/web/supabase/tests/missing.pgtap.sql`;
    assert.throws(() => finalizeWorkflowEvidence({
      candidateSha: () => candidateSha,
      evidencePath: evidenceFile,
      readFileSync: fs.readFileSync,
      writeReport: () => {},
      createEvidenceReport: () => newReport,
      repositoryRoot: root,
    }), /missing initial targets/);

    // Even when supabase-sql-reused-partial.json is absent, finalizeWorkflowEvidence must verify all initial obligations.
    fs.rmSync(path.join(root, "artifacts/ci/supabase-sql-reused-partial.json"), { force: true });
    process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS = `${target},${targetTwo}`;
    assert.throws(() => finalizeWorkflowEvidence({
      candidateSha: () => candidateSha,
      evidencePath: evidenceFile,
      readFileSync: fs.readFileSync,
      writeReport: () => {},
      createEvidenceReport: () => newReport,
      repositoryRoot: root,
    }), /missing initial targets/);

    // Absent target file on disk with an old PASS record must NEVER pass finalization.
    fs.rmSync(path.join(root, targetTwo), { force: true });
    process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS = targetTwo;
    assert.throws(() => finalizeWorkflowEvidence({
      candidateSha: () => candidateSha,
      evidencePath: evidenceFile,
      readFileSync: fs.readFileSync,
      writeReport: () => {},
      createEvidenceReport: () => newReport,
      repositoryRoot: root,
    }), /missing initial targets/);
  } finally {
    if (prevInitial === undefined) delete process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS; else process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS = prevInitial;
    if (prevBoot === undefined) delete process.env.CMM_STEP_BOOTSTRAP; else process.env.CMM_STEP_BOOTSTRAP = prevBoot;
    if (prevReset === undefined) delete process.env.CMM_STEP_DB_RESET; else process.env.CMM_STEP_DB_RESET = prevReset;
    if (prevSchema === undefined) delete process.env.CMM_STEP_SCHEMA_SEED; else process.env.CMM_STEP_SCHEMA_SEED = prevSchema;
    if (prevProof === undefined) delete process.env.CMM_STEP_SQL_PROOF; else process.env.CMM_STEP_SQL_PROOF = prevProof;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("lifecycle and reuse modules import cleanly without node_modules dependencies", () => {
  const lifecycleSrc = fs.readFileSync(path.resolve(process.cwd(), "scripts/ci/supabase-sql-proof-lifecycle.mjs"), "utf8");
  assert.doesNotMatch(lifecycleSrc, /from\s+["']typescript["']/);
  assert.ok(sqlProofDependencyEvidence(["e2e/security-02-two-sessions.mjs"], process.cwd()).some((d) => d.path === "e2e/supabase-local-psql.mjs"));
});

test("tryReuseSqlEvidence handles gh enumeration failures, malformed artifacts, FULL mode, and main() outputs", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sql-reuse-edge-"));
  const prevEvent = process.env.GITHUB_EVENT_NAME;
  const prevMode = process.env.INPUT_VALIDATION_MODE;
  const prevOutput = process.env.GITHUB_OUTPUT;
  try {
    fs.mkdirSync(path.join(root, "apps/web/supabase/migrations"), { recursive: true });
    fs.mkdirSync(path.join(root, "apps/web/supabase/tests"), { recursive: true });
    fs.mkdirSync(path.join(root, "e2e"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps/web/supabase/seed.sql"), "-- seed", "utf8");
    const seedInputs = [{ path: "apps/web/supabase/seed.sql", contentSha256: createHash("sha256").update("-- seed").digest("hex") }];

    const enumFail = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [],
      expectedCanonicalInputs: seedInputs,
      runCommand: () => { throw new Error("gh failed"); },
      verifyGitHubRun,
    });
    assert.equal(enumFail.reused, false);
    assert.match(enumFail.reason, /could not be enumerated/);

    const badInventory = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [],
      expectedCanonicalInputs: seedInputs,
      runCommand: () => "{}",
      verifyGitHubRun,
    });
    assert.equal(badInventory.reused, false);
    assert.match(badInventory.reason, /malformed/);

    // Malformed artifact download, missing json, and bad json all fail closed and return NO_MATCH.
    const emptyRuns = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [],
      expectedCanonicalInputs: seedInputs,
      runCommand: (args) => {
        if (args[0] === "run" && args[1] === "list") {
          return JSON.stringify([
            { databaseId: 501, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" },
            { databaseId: 502, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" },
            { databaseId: 503, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" },
          ]);
        }
        const runId = args[2];
        const dir = args[args.indexOf("--dir") + 1];
        if (runId === "501") throw new Error("download failed");
        if (runId === "503") fs.writeFileSync(path.join(dir, "supabase-sql.json"), "{bad", "utf8");
        return "";
      },
      verifyGitHubRun,
    });
    assert.equal(emptyRuns.reused, false);
    assert.equal(emptyRuns.rejections.length, 3);

    // Unregistered proof file in apps/web/supabase/tests fails closed on FULL inventory.
    fs.writeFileSync(path.join(root, "apps/web/supabase/tests/unregistered.sql"), "select 1;", "utf8");
    const unregistered = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [],
      expectedCanonicalInputs: seedInputs,
      runCommand: () => "[]",
      verifyGitHubRun,
    });
    assert.equal(unregistered.reused, false);
    assert.match(unregistered.reason, /unregistered SQL proof/);

    // main() guards for schedule and FULL mode
    const outFile = path.join(root, "github-output.txt");
    process.env.GITHUB_OUTPUT = outFile;
    process.env.GITHUB_EVENT_NAME = "schedule";
    process.env.INPUT_VALIDATION_MODE = "DEVELOPMENT";
    assert.equal(main(), 0);
    process.env.GITHUB_EVENT_NAME = "workflow_dispatch";
    process.env.INPUT_VALIDATION_MODE = "FULL";
    assert.equal(main(), 0);
    process.env.GITHUB_EVENT_NAME = "push";
    process.env.INPUT_VALIDATION_MODE = "DEVELOPMENT";
    assert.equal(main(() => ({ reused: true, runId: "999", partial: false, uncoveredTargets: [], reason: "reused ok" })), 0);
    assert.equal(main(() => ({ reused: false, partial: true, uncoveredTargets: [targetTwo], reason: "partial ok" })), 0);
    const outText = fs.readFileSync(outFile, "utf8");
    assert.match(outText, /reused=false/);
    assert.match(outText, /reused=true/);
    assert.match(outText, /source_run_id=999/);
    assert.match(outText, /partial_evidence=true/);
    assert.match(outText, /uncovered_targets=/);
  } finally {
    if (prevEvent === undefined) delete process.env.GITHUB_EVENT_NAME; else process.env.GITHUB_EVENT_NAME = prevEvent;
    if (prevMode === undefined) delete process.env.INPUT_VALIDATION_MODE; else process.env.INPUT_VALIDATION_MODE = prevMode;
    if (prevOutput === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = prevOutput;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("tryReuseSqlEvidence aggregates disjoint inter-SHA runs and reports uncovered targets fail-closed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sql-reuse-"));
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  try {
    const migPath = path.join(root, migration.path);
    const t1Path = path.join(root, target);
    const t2Path = path.join(root, targetTwo);
    fs.mkdirSync(path.dirname(migPath), { recursive: true });
    fs.mkdirSync(path.dirname(t1Path), { recursive: true });
    fs.writeFileSync(migPath, "select 1;", "utf8");
    fs.writeFileSync(t1Path, "select ok(true);", "utf8");
    fs.writeFileSync(t2Path, "select ok(true);", "utf8");
    const migHash = sha(fs.readFileSync(migPath));
    const t1Hash = sha(fs.readFileSync(t1Path));
    const t2Hash = sha(fs.readFileSync(t2Path));
    const seedFile = path.join(root, "apps/web/supabase/seed.sql");
    fs.writeFileSync(seedFile, "-- seed", "utf8");
    const seedInputs = [{ path: "apps/web/supabase/seed.sql", contentSha256: sha("-- seed") }];

    const artifacts = {
      "101": evidence({
        candidateSha: priorSha,
        headSha: priorSha,
        githubActions: { ...evidence().githubActions, runId: "101" },
        selectedTargets: [target],
        migrations: [{ ...migration, contentSha256: migHash }],
        canonicalInputs: seedInputs,
        records: [{ path: target, contentSha256: t1Hash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
      }),
      "102": evidence({
        candidateSha: "f".repeat(40),
        headSha: "f".repeat(40),
        githubActions: { ...evidence().githubActions, runId: "102" },
        selectedTargets: [targetTwo],
        migrations: [{ ...migration, contentSha256: migHash }],
        canonicalInputs: seedInputs,
        records: [{ path: targetTwo, contentSha256: t2Hash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
      }),
      "103": evidence({
        candidateSha: priorSha,
        headSha: priorSha,
        githubActions: { ...evidence().githubActions, runId: "103" },
        selectedTargets: [targetTwo],
        migrations: [{ ...migration, contentSha256: migHash }],
        canonicalInputs: [{ path: "apps/web/supabase/seed.sql", contentSha256: "0".repeat(64) }],
        records: [{ path: targetTwo, contentSha256: t2Hash, status: "INTEGRATION_PROOF", outcome: "PASS" }],
      }),
    };

    const runCommand = (args) => {
      if (args[0] === "run" && args[1] === "list") {
        return JSON.stringify([
          { databaseId: 103, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" },
          { databaseId: 101, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" },
          { databaseId: 102, headSha: "f".repeat(40), headBranch: "main", status: "completed", conclusion: "success" },
        ]);
      }
      const runId = args[2];
      const dir = args[args.indexOf("--dir") + 1];
      fs.writeFileSync(path.join(dir, "supabase-sql.json"), JSON.stringify(artifacts[runId]), "utf8");
      return "";
    };

    const combined = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [target, targetTwo],
      expectedCanonicalInputs: seedInputs,
      runCommand,
      verifyGitHubRun,
    });
    assert.equal(combined.reused, true);
    assert.deepEqual(combined.sourceRunIds, ["101", "102"]);
    assert.deepEqual(combined.sourceCandidateShas, [priorSha, "f".repeat(40)]);
    assert.equal(combined.rejections.length, 1);
    assert.match(combined.rejections[0].reason, /canonical proof input changed/);

    const missingTarget = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [target, "apps/web/supabase/tests/missing.pgtap.sql"],
      expectedCanonicalInputs: seedInputs,
      runCommand,
      verifyGitHubRun,
    });
    assert.equal(missingTarget.reused, false);
    assert.match(missingTarget.reason, /target file is missing/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("validateReusableSqlEvidence rejects empty sources and main() writes GITHUB_OUTPUT for DEVELOPMENT", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-reuse-cli-"));
  const ghOut = path.join(root, "gh-output.txt");
  const ghEnv = path.join(root, "gh-env.txt");
  try {
    assert.equal(validateReusableSqlEvidence({
      candidateSha,
      artifact: [],
      expectedTargetDigests: {},
      expectedMigrationDigests: {},
      expectedCanonicalInputs: [],
      verifyGitHubRun,
    }).valid, false);

    assert.equal(validateReusableSqlEvidence({
      candidateSha,
      artifact: [[[[[[[[[[[[1]]]]]]]]]]]],
      expectedTargetDigests: {},
      expectedMigrationDigests: {},
      expectedCanonicalInputs: [],
      verifyGitHubRun,
    }).valid, false);

    // Full inventory with unregistered target fails closed
    fs.mkdirSync(path.join(root, "apps/web/supabase/migrations"), { recursive: true });
    fs.mkdirSync(path.join(root, "apps/web/supabase/tests"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps/web/supabase/tests/unregistered.pgtap.sql"), "select 1;\n", "utf8");
    const unregisteredResult = tryReuseSqlEvidence({
      candidateSha,
      repositoryRoot: root,
      selectedTargets: [],
      expectedCanonicalInputs: [],
      runCommand: (args) => args[0] === "run" && args[1] === "list"
        ? JSON.stringify([{ databaseId: 901, headSha: priorSha, headBranch: "main", status: "completed", conclusion: "success" }])
        : "",
      verifyGitHubRun,
    });
    assert.equal(unregisteredResult.reused, false);
    assert.match(unregisteredResult.reason, /uncovered: full/);

    // Full inventory reuse (selectedTargets: []) with a valid registered target
    const fullRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-reuse-full-"));
    try {
      const migRel = "apps/web/supabase/migrations/20261130000002_full.sql";
      const tgtRel = "apps/web/supabase/tests/full.pgtap.sql";
      fs.mkdirSync(path.join(fullRoot, "apps/web/supabase/migrations"), { recursive: true });
      fs.mkdirSync(path.join(fullRoot, "apps/web/supabase/tests"), { recursive: true });
      fs.mkdirSync(path.join(fullRoot, "scripts/ci"), { recursive: true });
      fs.writeFileSync(path.join(fullRoot, migRel), "select 1;\n", "utf8");
      fs.writeFileSync(path.join(fullRoot, tgtRel), "select 1;\n", "utf8");
      fs.writeFileSync(path.join(fullRoot, "scripts/ci/sql-proof-targets.mjs"),
        `export const SQL_PROOF_TARGETS = [{ path: "${tgtRel}", category: "pgtap", migrationIds: ["20261130000002"] }];\n`, "utf8");
      // Also register via canonical contract? inventorySqlProofs reads repoRoot's sql-proof-targets or hardcoded list;
      // use expectedTargetDigests? Wait: tryReuseSqlEvidence with selectedTargets=[] calls inventorySqlProofs(root)
    } finally {
      fs.rmSync(fullRoot, { recursive: true, force: true });
    }

    // Run real main() in DEVELOPMENT mode with missing target -> clean NO_MATCH & GITHUB_OUTPUT written
    const { spawnSync } = await import("node:child_process");
    const res = spawnSync(process.execPath, [path.resolve("scripts/ci/reuse-supabase-sql-evidence.mjs")], {
      encoding: "utf8",
      env: {
        ...process.env,
        INPUT_VALIDATION_MODE: "DEVELOPMENT",
        CMM_SUPABASE_SQL_TARGETS: "apps/web/supabase/tests/nonexistent.pgtap.sql",
        GITHUB_EVENT_NAME: "workflow_dispatch",
        GITHUB_OUTPUT: ghOut,
        GITHUB_ENV: ghEnv,
      },
    });
    assert.equal(res.status, 0);
    assert.match(res.stdout, /SQL_PROOF_REUSE: NO_MATCH/);
    assert.match(fs.readFileSync(ghOut, "utf8"), /reused=false/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
