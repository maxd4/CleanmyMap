import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isSqlProofArtifactUploadAllowed } from "./sql-proof-artifact-upload-gate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("the SQL upload gate writes an explicit decision only to the configured output", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "sql-upload-gate-"));
  const output = path.join(root, "output");
  const script = path.join(repositoryRoot, "scripts/ci/sql-proof-artifact-upload-gate.mjs");
  const run = (env) => spawnSync(process.execPath, [script], { encoding: "utf8", timeout: 10000,
    env: { ...process.env, GITHUB_OUTPUT: "", SQL_EVIDENCE_PREPARED: "", SQL_EVIDENCE_PRIVACY_OUTCOME: "", ...env } });
  try {
    assert.notEqual(run({}).status, 0);
    for (const [prepared, privacy, allowed] of [["true", "success", true], ["true", "failure", false], ["false", "success", false]]) {
      const result = run({ GITHUB_OUTPUT: output, SQL_EVIDENCE_PREPARED: prepared, SQL_EVIDENCE_PRIVACY_OUTCOME: privacy });
      assert.equal(result.status, 0, result.stderr);
      assert.ok(readFileSync(output, "utf8").endsWith(`upload_allowed=${allowed}\n`));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("SQL proof artifact upload requires prepared evidence and a passing privacy check", () => {
  assert.equal(isSqlProofArtifactUploadAllowed({ prepared: "true", privacyOutcome: "success" }), true, "successful proof can be published");
  assert.equal(isSqlProofArtifactUploadAllowed({ prepared: "true", privacyOutcome: "success", sqlOutcome: "failure" }), true, "a publishable failure proof is still uploaded");
  assert.equal(isSqlProofArtifactUploadAllowed({ prepared: "false", privacyOutcome: "success" }), false, "missing evidence is not uploaded");
  assert.equal(isSqlProofArtifactUploadAllowed({ prepared: "true", privacyOutcome: "failure" }), false, "evidence rejected by the privacy check is not uploaded");
});

test("SQL workflow gates publication on explicit preparation and privacy outputs without masking SQL failure", () => {
  const workflow = readFileSync(path.join(repositoryRoot, ".github/workflows/supabase-sql-proof.yml"), "utf8");
  assert.match(workflow, /id: stage_sql_evidence[\s\S]*?sql_evidence_available=true[\s\S]*?sql_evidence_available=false/);
  assert.match(workflow, /SQL_EVIDENCE_PREPARED: \$\{\{ steps\.stage_sql_evidence\.outputs\.sql_evidence_available \}\}/);
  assert.match(workflow, /SQL_EVIDENCE_PRIVACY_OUTCOME: \$\{\{ steps\.validate_evidence\.outcome \}\}/);
  assert.match(workflow, /id: authorize_sql_evidence_upload[\s\S]*?sql-proof-artifact-upload-gate\.mjs/);
  assert.match(workflow, /if: always\(\) && steps\.authorize_sql_evidence_upload\.outputs\.upload_allowed == 'true'/);
  assert.doesNotMatch(workflow, /hashFiles\('artifacts\/ci\/public-evidence\/\$\{\{ github\.run_id \}\}/);
  assert.doesNotMatch(workflow, /id: run_sql_proof[\s\S]*?continue-on-error: true/);
});
