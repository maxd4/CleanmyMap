import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { evaluateSupabasePostflight, validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const workflowPath = path.join(repositoryRoot, ".github", "workflows", "supabase-convergence.yml");
const workflow = fs.readFileSync(workflowPath, "utf8");

const candidateSha = "b".repeat(40);

function passingEvidence(overrides = {}) {
  return {
    schemaVersion: 2,
    kind: "cleanmymap-supabase-sql-evidence",
    workflow: "supabase-sql-proof-ephemeral",
    githubActions: {
      repository: "maxd4/CleanmyMap",
      workflow: "supabase-sql-proof-ephemeral",
      ref: "refs/heads/main",
      runId: "45578866716",
      runAttempt: "1",
    },
    candidateSha,
    headSha: candidateSha,
    provenance: "COMMITTED_SNAPSHOT",
    outcome: "PASS",
    workflowStages: [
      { stage: "bootstrap", status: "PASS", origin: "SUPABASE_START" },
      { stage: "dbReset", status: "PASS", origin: "CANONICAL_DB_RESET" },
      { stage: "migrations", status: "PASS", origin: "CANONICAL_DB_RESET" },
      { stage: "seed", status: "PASS", origin: "CANONICAL_DB_RESET" },
      { stage: "schemaSeedValidation", status: "PASS", origin: "POST_RESET_SQL_CHECK" },
      { stage: "sqlProofRunner", status: "PASS", origin: "CANONICAL_SQL_PROOF_RUNNER" },
    ],
    migrations: [
      { id: "20261122000004", path: "apps/web/supabase/migrations/20261122000004_action_accessibility_welcome_contact_role.sql", contentSha256: "852da682aaccb16f639f2c46f162ec7a6ffb1fc5af4840df5be32ec4400e2e11" },
      { id: "20261122000014", path: "apps/web/supabase/migrations/20261122000014_private_action_attendance_registry.sql", contentSha256: "2f4b4ea37497fa05d67b3566a78b57ef927644c70b41a2983b2487958d885234" },
    ],
    records: [{
      path: "apps/web/supabase/tests/gamification-progression-boundary.pgtap.sql",
      status: "INTEGRATION_PROOF",
      outcome: "PASS",
      expectedAssertions: 56,
      contentSha256: "c".repeat(64),
    }, {
      path: "apps/web/supabase/tests/action-accessibility-support.pgtap.sql",
      status: "INTEGRATION_PROOF",
      outcome: "PASS",
      contentSha256: "57c02a5f0aa8ba2c27449deb613b3e5b1d10c845b9d06da56b952d452a040013",
    }, {
      path: "apps/web/supabase/tests/action-attendance-registry.pgtap.sql",
      status: "INTEGRATION_PROOF",
      outcome: "PASS",
      contentSha256: "2b3c0db2ce830b823c8659f78eeeb4b9d4ba15e011dad0567d9cc74b32404691",
    }, {
      path: "e2e/action-attendance-registry-concurrency.mjs",
      status: "INTEGRATION_PROOF",
      outcome: "PASS",
      contentSha256: "c7b8f2f44964473d1ded9573b7e80b1aec32e17e2edcd6c6f0ebdf63364f2f61",
    }],
    ...overrides,
  };
}

function digestValidationFixture() {
  const approvalManifest = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "scripts/ci/supabase-migration-approvals.json"), "utf8"));
  const attendanceApproval = approvalManifest.approvals.find(({ id }) => id === "20261122000014");
  const registryProof = attendanceApproval?.proofs.find(({ path: proofPath }) => proofPath === "apps/web/supabase/tests/action-attendance-registry.pgtap.sql");
  assert.ok(registryProof, "attendance registry migration must require its canonical pgTAP proof");
  return {
    validateFixtureEvidence: (options) => validateEphemeralEvidence({
      ...options,
      expectedDependenciesByTarget: { "e2e/action-attendance-registry-concurrency.mjs": [] },
    }),
    olderShaEvidence: passingEvidence({ candidateSha: "a".repeat(40), headSha: "a".repeat(40) }),
    expectedDigests: {
      "apps/web/supabase/migrations/20261122000014_private_action_attendance_registry.sql": "2f4b4ea37497fa05d67b3566a78b57ef927644c70b41a2983b2487958d885234",
      "apps/web/supabase/tests/action-attendance-registry.pgtap.sql": registryProof.sha256,
      "e2e/action-attendance-registry-concurrency.mjs": "c7b8f2f44964473d1ded9573b7e80b1aec32e17e2edcd6c6f0ebdf63364f2f61",
    },
    verifyOk: () => ({ ok: true }),
  };
}

test("Supabase convergence is serialized and restricted to trusted main", () => {
  const config = yaml.load(workflow);
  assert.deepEqual(config.concurrency, { group: "supabase-production-migrations", "cancel-in-progress": false });
  assert.deepEqual(config.on.push.branches, ["main"]);
  assert.ok(config.on.push.paths.includes("apps/web/supabase/migrations/**"));
  assert.deepEqual(config.on.workflow_run.workflows, ["supabase-sql-proof-ephemeral", "Supabase encrypted backup"]);
  assert.ok(config.on.schedule && Object.hasOwn(config.on, "workflow_dispatch"));
  assert.equal(config.on.pull_request, undefined);
  assert.equal(config.jobs.converge.environment, "supabase-production");
  assert.match(config.jobs.converge.if, /refs\/heads\/main/);
  assert.match(config.jobs.converge.if, /head_repository.full_name == github.repository/);
  assert.match(workflow, /ref: main/);
  assert.doesNotMatch(workflow, /migration repair|db reset|CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION/i);
});

test("manual ephemeral E2E is restricted to the current main SHA before any credentials run", () => {
  const e2eWorkflow = fs.readFileSync(path.join(repositoryRoot, ".github", "workflows", "e2e-supabase.yml"), "utf8");
  assert.match(e2eWorkflow, /workflow_dispatch:/);
  assert.match(e2eWorkflow, /if: github\.event_name != 'workflow_dispatch' \|\| github\.ref == 'refs\/heads\/main'/);
  assert.match(e2eWorkflow, /Verify manual run targets current main[\s\S]*?if: github\.event_name == 'workflow_dispatch'[\s\S]*?git ls-remote origin refs\/heads\/main[\s\S]*?current_main_sha.*GITHUB_SHA/);
  assert.ok(e2eWorkflow.indexOf("Verify manual run targets current main") < e2eWorkflow.indexOf("Run SPOGOMI Cachan mixed integration on ephemeral Supabase"));
});

test("SQL proof is an independent serialized lane and application E2E no longer runs pgTAP proofs", () => {
  const sqlWorkflow = fs.readFileSync(path.join(repositoryRoot, ".github", "workflows", "supabase-sql-proof.yml"), "utf8");
  const e2eWorkflow = fs.readFileSync(path.join(repositoryRoot, ".github", "workflows", "e2e-supabase.yml"), "utf8");
  const startScript = fs.readFileSync(path.join(repositoryRoot, "scripts", "ci", "start-supabase-ephemeral.sh"), "utf8");
  assert.match(sqlWorkflow, /name: supabase-sql-proof-ephemeral/);
  assert.match(sqlWorkflow, /cancel-in-progress:\s*false/);
  assert.match(sqlWorkflow, /find apps\/web\/supabase\/migrations apps\/web\/supabase\/tests e2e -type f -name '\*\.sql'/);
  assert.match(sqlWorkflow, /npm run audit:supabase-migration-trees/);
  assert.match(sqlWorkflow, /CMM_SUPABASE_TEST_ENVIRONMENT:\s*ephemeral/);
  assert.match(sqlWorkflow, /CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION:/);
  assert.match(sqlWorkflow, /actions:\s*read[\s\S]*?contents:\s*read/);
  assert.match(sqlWorkflow, /Reuse an exact-candidate SQL proof when available[\s\S]*?reuse-supabase-sql-evidence\.mjs/);
  assert.match(sqlWorkflow, /steps\.reuse\.outputs\.reused != 'true'[\s\S]*?Prepare isolated Supabase Docker network/);
  assert.match(sqlWorkflow, /Restore Node modules cache[\s\S]*?Install Node dependencies[\s\S]*?steps\.node_modules_cache\.outputs\.cache-hit != 'true'/);
  assert.match(sqlWorkflow, /inputs\.validation_mode == 'DEVELOPMENT'/);
  assert.doesNotMatch(sqlWorkflow, /^\s+schedule:/m, "SQL replay is no longer scheduled as a recurring full campaign");
  assert.match(sqlWorkflow, /run-supabase-sql-proof\.mjs/);
  assert.match(sqlWorkflow, /cleanmymap-supabase-sql-evidence/);
  assert.match(sqlWorkflow, /scripts\/ci\/supabase-config\.mjs/);
  assert.match(sqlWorkflow, /scripts\/ci\/isolate-supabase-migration-failure\.mjs/);
  assert.match(sqlWorkflow, /steps\.stage_sql_evidence\.outputs\.sql_evidence_available/);
  assert.match(sqlWorkflow, /steps\.validate_evidence\.outcome/);
  assert.match(sqlWorkflow, /--initialize-workflow-evidence/);
  assert.match(sqlWorkflow, /--reset-canonical-db/);
  assert.match(sqlWorkflow, /--verify-canonical-schema-seed/);
  assert.match(sqlWorkflow, /--finalize-workflow-evidence/);
  assert.doesNotMatch(sqlWorkflow, /CMM_E2E_CLERK_DEV_BACKEND_TOKEN|CMM_E2E_CLERK_DEV_PUBLISHABLE_KEY/);
  assert.doesNotMatch(e2eWorkflow, /run-supabase-sql-proof\.mjs/);
  assert.match(e2eWorkflow, /Run SPOGOMI Cachan mixed integration on ephemeral Supabase/);
  assert.match(e2eWorkflow, /Run persistent E2E/);
  assert.match(startScript, /supabase-config\.mjs/);
  assert.match(startScript, /timeout --signal=TERM --kill-after=15s "\$start_timeout_seconds" "\$root\/node_modules\/\.bin\/supabase" start --debug --workdir "\$bootstrap_workdir/);
  assert.match(startScript, /capture-bounded-log\.mjs" "\$start_log" 8388608/);
  for (const workflowText of [sqlWorkflow, e2eWorkflow]) {
    const bootstrapIndex = workflowText.indexOf("name: Start ephemeral Supabase");
    const resetIndex = workflowText.indexOf("name: Apply canonical migrations and seed");
    assert.ok(bootstrapIndex >= 0 && resetIndex > bootstrapIndex, "the canonical reset must follow bootstrap");
    assert.match(workflowText.slice(bootstrapIndex, resetIndex), /start-supabase-ephemeral\.sh/);
    if (workflowText === sqlWorkflow) {
      assert.match(workflowText.slice(resetIndex, resetIndex + 600), /--reset-canonical-db/);
    } else {
      assert.match(workflowText.slice(resetIndex, resetIndex + 600), /supabase db reset --local --workdir apps\/web --yes/);
    }
  }
});

test("manual migration isolation is read-only and cannot attest convergence", () => {
  const sqlWorkflow = yaml.load(fs.readFileSync(path.join(repositoryRoot, ".github", "workflows", "supabase-sql-proof.yml"), "utf8"));
  assert.equal(sqlWorkflow.jobs["isolate-replay"].permissions.contents, "read");
  assert.match(sqlWorkflow.jobs["isolate-replay"].if, /inputs\.mode == 'isolate-replay'/);
  assert.match(sqlWorkflow.jobs["sql-proof"].if, /inputs\.mode != 'isolate-replay'/);
  assert.doesNotMatch(JSON.stringify(sqlWorkflow.jobs["isolate-replay"]), /SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD|service_role/i);
  assert.ok(sqlWorkflow.jobs["isolate-replay"].steps.some(({ name }) => name === "Verify manual run targets current main"));
  assert.ok(sqlWorkflow.jobs["isolate-replay"].steps.some(({ name }) => name === "Upload sanitized isolation evidence"));
  assert.match(fs.readFileSync(path.join(repositoryRoot, "scripts", "ci", "isolate-supabase-migration-failure.mjs"), "utf8"), /proofMode:\s*"DIAGNOSTIC"/);
  assert.match(fs.readFileSync(path.join(repositoryRoot, "scripts", "ci", "supabase-convergence-gate.mjs"), "utf8"), /proofMode === "DIAGNOSTIC"/);
});

test("protected job delegates application to the canonical guarded automation", () => {
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.match(workflow, /SUPABASE_DB_PASSWORD: \$\{\{ secrets\.SUPABASE_DB_PASSWORD \}\}/);
  assert.match(workflow, /node scripts\/ci\/supabase-convergence-automation\.mjs/);
  assert.match(workflow, /issues: write/);
  assert.match(workflow, /actions: write/);
  assert.match(workflow, /VERCEL_TOKEN: \$\{\{ secrets\.VERCEL_TOKEN \}\}/);
  assert.doesNotMatch(workflow, /resolve-vercel-runtime-proof|--runtime-proof=|vercel deploy/i);
  const automation = fs.readFileSync(path.join(repositoryRoot, "scripts/ci/supabase-convergence-automation.mjs"), "utf8");
  assert.match(automation, /fetch\(url, \{ headers: \{ Authorization:/);
  assert.doesNotMatch(automation, /vercel\s+(?:deploy|promote)|fetch\(url,\s*\{\s*method:/i);
});

test("read-only convergence monitoring accepts ALIGNED and READY_TO_APPLY while blocking BLOCKED and DIVERGED", () => {
  for (const eventName of ["schedule", "workflow_dispatch"]) {
    assert.equal(evaluateSupabasePostflight({ eventName, status: "ALIGNED", exitCode: 0 }).pass, true);
    assert.equal(evaluateSupabasePostflight({ eventName, status: "READY_TO_APPLY", exitCode: 0 }).mode, "READ_ONLY_PENDING");
    for (const status of ["BLOCKED", "DIVERGED"]) {
      assert.equal(evaluateSupabasePostflight({ eventName, status, exitCode: 0 }).pass, false, `${eventName} ${status}`);
    }
    assert.equal(evaluateSupabasePostflight({ eventName, status: "READY_TO_APPLY", exitCode: 2 }).pass, false);
  }
});

test("ephemeral SQL evidence is validated by exact input digests rather than current main SHA equality", () => {
  // This fixture tests input digests independently of the checkout's SQL helper imports.
  const { validateFixtureEvidence, olderShaEvidence, expectedDigests, verifyOk } = digestValidationFixture();
  const staleRegistryDigest = "3b3d5bfec34afd22791042476c57bae958efadb5ea26249a4893998ba2df203b";
  const staleConcurrencyDigest = "0b76640cec8f646fe13692775eae136dd3529ff11ad854753b0ce030a56ef161";
  assert.equal(validateFixtureEvidence({
    evidence: olderShaEvidence,
    expectedDigests: { ...expectedDigests, "apps/web/supabase/tests/action-attendance-registry.pgtap.sql": staleRegistryDigest },
    verifyGitHubRun: verifyOk,
  }).mode, "BLOCKED");
  assert.equal(validateFixtureEvidence({
    evidence: olderShaEvidence,
    expectedDigests: { ...expectedDigests, "e2e/action-attendance-registry-concurrency.mjs": staleConcurrencyDigest },
    verifyGitHubRun: verifyOk,
  }).mode, "BLOCKED");
  const validEvidence = validateFixtureEvidence({ evidence: olderShaEvidence, expectedDigests, verifyGitHubRun: verifyOk });
  assert.equal(validEvidence.valid, true, validEvidence.reason);
  assert.equal(validateFixtureEvidence({ evidence: olderShaEvidence, verifyGitHubRun: verifyOk }).mode, "BLOCKED");
  assert.equal(validateFixtureEvidence({ evidence: olderShaEvidence, expectedDigests: {}, verifyGitHubRun: verifyOk }).mode, "BLOCKED");

  // Declarative COMMITTED_SNAPSHOT without verified GitHub Actions origin is rejected
  assert.equal(validateFixtureEvidence({
    evidence: passingEvidence({ githubActions: undefined }),
    expectedDigests,
    verifyGitHubRun: verifyOk,
  }).mode, "BLOCKED");
  assert.equal(validateFixtureEvidence({
    evidence: olderShaEvidence,
    expectedDigests,
    verifyGitHubRun: () => ({ ok: false, reason: "GitHub Actions run headSha mismatch" }),
  }).mode, "BLOCKED");
  assert.equal(validateFixtureEvidence({
    evidence: passingEvidence({ githubActions: { repository: "fork/CleanmyMap", workflow: "supabase-sql-proof-ephemeral", ref: "refs/heads/main", runId: "123", runAttempt: "1" } }),
    expectedDigests,
    verifyGitHubRun: verifyOk,
  }).mode, "BLOCKED");
});

test("compatible SQL evidence remains scoped and incomplete or failed artifacts are blocked", () => {
  const { validateFixtureEvidence, olderShaEvidence, expectedDigests, verifyOk } = digestValidationFixture();
  // Historical approvals not in pendingIds are not required
  const scopedEvidence = passingEvidence({
    migrations: [{ id: "20261122000014", path: "apps/web/supabase/migrations/20261122000014_private_action_attendance_registry.sql", contentSha256: "2f4b4ea37497fa05d67b3566a78b57ef927644c70b41a2983b2487958d885234" }],
    records: passingEvidence().records.filter((r) => r.path !== "apps/web/supabase/tests/action-accessibility-support.pgtap.sql"),
  });
  assert.equal(validateFixtureEvidence({
    evidence: scopedEvidence,
    expectedDigests,
    pendingIds: ["20261122000014"],
    verifyGitHubRun: verifyOk,
  }).valid, true);

  const firstArtifact = passingEvidence({
    githubActions: { ...passingEvidence().githubActions, runId: "45578866717" },
    records: passingEvidence().records.filter((record) => record.path !== "e2e/action-attendance-registry-concurrency.mjs"),
  });
  const secondArtifact = passingEvidence({
    candidateSha: "d".repeat(40),
    headSha: "d".repeat(40),
    githubActions: { ...passingEvidence().githubActions, runId: "45578866718" },
    records: passingEvidence().records.filter((record) => record.path === "e2e/action-attendance-registry-concurrency.mjs"),
  });
  const verifiedRuns = [];
  const combined = validateFixtureEvidence({
    evidence: [firstArtifact, secondArtifact],
    expectedDigests,
    pendingIds: ["20261122000014"],
    verifyGitHubRun: (run) => { verifiedRuns.push(run); return { ok: true }; },
  });
  assert.equal(combined.valid, true, combined.reason);
  assert.equal(combined.evidenceCount, 2);
  assert.deepEqual(verifiedRuns.map(({ runId }) => runId), ["45578866717", "45578866718"]);

  const missingProofs = validateFixtureEvidence({
    evidence: passingEvidence({
      records: passingEvidence().records.filter((record) => ![
        "apps/web/supabase/tests/action-attendance-registry.pgtap.sql",
        "e2e/action-attendance-registry-concurrency.mjs",
      ].includes(record.path)),
    }),
    expectedDigests,
    verifyGitHubRun: verifyOk,
  });
  assert.equal(missingProofs.valid, false);
  assert.deepEqual(missingProofs.missingInputs.sort(), [
    "apps/web/supabase/tests/action-attendance-registry.pgtap.sql",
    "e2e/action-attendance-registry-concurrency.mjs",
  ]);

  const failedArtifactSet = validateFixtureEvidence({
    evidence: [firstArtifact, passingEvidence({ outcome: "FAIL" })],
    expectedDigests,
    verifyGitHubRun: verifyOk,
  });
  assert.equal(failedArtifactSet.valid, false);
  assert.match(failedArtifactSet.reason, /not a passing committed-snapshot proof/);

  assert.equal(validateFixtureEvidence({
    evidence: olderShaEvidence,
    expectedDigests: { ...expectedDigests, "apps/web/supabase/tests/action-attendance-registry.pgtap.sql": "0".repeat(64) },
    verifyGitHubRun: verifyOk,
  }).mode, "BLOCKED");

  const changedBackfillProof = passingEvidence();
  changedBackfillProof.records.find((record) => record.path === "apps/web/supabase/tests/action-attendance-registry.pgtap.sql").contentSha256 = "0".repeat(64);
  assert.equal(validateFixtureEvidence({ evidence: changedBackfillProof, expectedDigests, verifyGitHubRun: verifyOk }).mode, "BLOCKED");

  assert.equal(validateFixtureEvidence({ evidence: null, expectedDigests, verifyGitHubRun: verifyOk }).mode, "BLOCKED");
  assert.equal(validateFixtureEvidence({ evidence: passingEvidence({ outcome: "NOT_RUN" }), expectedDigests, verifyGitHubRun: verifyOk }).mode, "BLOCKED");
  assert.equal(validateFixtureEvidence({ evidence: passingEvidence({ records: [] }), expectedDigests, verifyGitHubRun: verifyOk }).mode, "BLOCKED");

  const passingStages = passingEvidence().workflowStages;
  for (const stage of ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"]) {
    for (const status of ["FAIL", "NOT_RUN", "INCONCLUSIVE"]) {
      const evidence = passingEvidence({ workflowStages: passingStages.map((entry) => entry.stage === stage ? { ...entry, status } : entry) });
      assert.equal(validateFixtureEvidence({ evidence, expectedDigests, verifyGitHubRun: verifyOk }).mode, "BLOCKED", `${stage}=${status}`);
    }
  }
});

test("seed and runner fingerprints gate compatible reuse, and DIAGNOSTIC evidence never attests convergence", () => {
  const seedPath = "apps/web/supabase/seed.sql";
  const seedDigest = "e".repeat(64);
  const compatible = passingEvidence({ canonicalInputs: [{ path: seedPath, contentSha256: seedDigest }] });
  assert.equal(validateEphemeralEvidence({
    evidence: compatible,
    expectedDigests: { [seedPath]: seedDigest },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, true);
  const staleSeed = validateEphemeralEvidence({
    evidence: compatible,
    expectedDigests: { [seedPath]: "f".repeat(64) },
    verifyGitHubRun: () => ({ ok: true }),
  });
  assert.equal(staleSeed.valid, false);
  assert.deepEqual(staleSeed.missingInputs, [seedPath]);

  const diagnostic = validateEphemeralEvidence({
    evidence: passingEvidence({ proofMode: "DIAGNOSTIC" }),
    expectedDigests: { [seedPath]: seedDigest },
    verifyGitHubRun: () => ({ ok: true }),
  });
  assert.equal(diagnostic.valid, false);
  assert.match(diagnostic.reason, /diagnostic-only/);
});

test("each passing SQL artifact must attest its own compatible migrations and canonical inputs", () => {
  const migrationPath = "apps/web/supabase/migrations/20261201000001_projection.sql";
  const seedPath = "apps/web/supabase/seed.sql";
  const firstProofPath = "apps/web/supabase/tests/projection-contract.pgtap.sql";
  const secondProofPath = "apps/web/supabase/tests/private-access-contract.pgtap.sql";
  const currentMigrationDigest = "1".repeat(64);
  const currentSeedDigest = "2".repeat(64);
  const firstProofDigest = "3".repeat(64);
  const secondProofDigest = "4".repeat(64);
  const expectedDigests = {
    [migrationPath]: currentMigrationDigest,
    [seedPath]: currentSeedDigest,
    [firstProofPath]: firstProofDigest,
    [secondProofPath]: secondProofDigest,
  };
  const makeArtifact = ({ runId, migrationDigest = currentMigrationDigest, seedDigest = currentSeedDigest, proofPath, proofDigest }) => passingEvidence({
    githubActions: { ...passingEvidence().githubActions, runId },
    migrations: [{ id: "20261201000001", path: migrationPath, contentSha256: migrationDigest }],
    canonicalInputs: [{ path: seedPath, contentSha256: seedDigest }],
    records: [{ path: proofPath, status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: proofDigest }],
  });
  const verifyGitHubRun = () => ({ ok: true });

  const compatibleComplementaryArtifacts = validateEphemeralEvidence({
    evidence: [
      makeArtifact({ runId: "45578866721", proofPath: firstProofPath, proofDigest: firstProofDigest }),
      makeArtifact({ runId: "45578866722", proofPath: secondProofPath, proofDigest: secondProofDigest }),
    ],
    expectedDigests,
    pendingIds: [],
    verifyGitHubRun,
  });
  assert.equal(compatibleComplementaryArtifacts.valid, true, compatibleComplementaryArtifacts.reason);

  const oldTestWithNewMigration = validateEphemeralEvidence({
    evidence: [
      makeArtifact({ runId: "45578866723", migrationDigest: "5".repeat(64), proofPath: firstProofPath, proofDigest: firstProofDigest }),
      makeArtifact({ runId: "45578866724", proofPath: secondProofPath, proofDigest: secondProofDigest }),
    ],
    expectedDigests,
    pendingIds: [],
    verifyGitHubRun,
  });
  assert.equal(oldTestWithNewMigration.valid, false);
  assert.match(oldTestWithNewMigration.reason, /evidence 1: .*20261201000001_projection\.sql/);

  const oldTestWithNewSeed = validateEphemeralEvidence({
    evidence: [
      makeArtifact({ runId: "45578866725", seedDigest: "6".repeat(64), proofPath: firstProofPath, proofDigest: firstProofDigest }),
      makeArtifact({ runId: "45578866726", proofPath: secondProofPath, proofDigest: secondProofDigest }),
    ],
    expectedDigests,
    pendingIds: [],
    verifyGitHubRun,
  });
  assert.equal(oldTestWithNewSeed.valid, false);
  assert.match(oldTestWithNewSeed.reason, /evidence 1: .*seed\.sql/);
});

test("preflight reports every incompatible evidence artifact in one pass", () => {
  const first = passingEvidence({
    githubActions: { ...passingEvidence().githubActions, runId: "45578866717" },
  });
  const second = passingEvidence({
    githubActions: { ...passingEvidence().githubActions, runId: "45578866718" },
    workflowStages: passingEvidence().workflowStages.map((stage) => stage.stage === "seed" ? { ...stage, status: "SKIPPED" } : stage),
  });
  const result = validateEphemeralEvidence({
    evidence: [first, second],
    expectedDigests: { "apps/web/supabase/seed.sql": "e".repeat(64) },
    verifyGitHubRun: () => ({ ok: true }),
  });
  assert.equal(result.valid, false);
  assert.match(result.reason, /ephemeral SQL evidence 2/);
  assert.match(result.reason, /passing bootstrap, migration, seed, or schema-validation stage/);
});

test("approved concurrency proof digests match the normalized tracked file and all fixtures", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "scripts", "ci", "supabase-migration-approvals.json"), "utf8"));
  const proofPath = "e2e/action-attendance-registry-concurrency.mjs";
  const proofBytes = fs.readFileSync(path.join(repositoryRoot, proofPath));
  const normalized = proofBytes.toString("utf8").replace(/\r\n/g, "\n");
  const actualDigest = createHash("sha256").update(normalized, "utf8").digest("hex");
  const approval = manifest.approvals.find(({ id }) => id === "20261122000014");
  const approvedProof = approval?.proofs.find(({ path: candidate }) => candidate === proofPath);
  assert.equal(approvedProof?.sha256, actualDigest);
  assert.equal(actualDigest, "c7b8f2f44964473d1ded9573b7e80b1aec32e17e2edcd6c6f0ebdf63364f2f61");
  assert.equal(passingEvidence().records.find(({ path: candidate }) => candidate === proofPath)?.contentSha256, actualDigest);
});

test("all third-party actions in the workflow are pinned to full commit SHAs", () => {
  const refs = [...workflow.matchAll(/^\s+uses:\s+([^\s]+)@([^\s]+)$/gm)];
  assert.ok(refs.length >= 2);
  for (const [, action, sha] of refs) assert.match(`${action}@${sha}`, /@[0-9a-f]{40}$/i);
});
