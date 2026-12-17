import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { tryReuseSqlEvidence, validateReusableSqlEvidence } from "./reuse-supabase-sql-evidence.mjs";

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
  } finally {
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
