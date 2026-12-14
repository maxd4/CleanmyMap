import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isSqlProofArtifactUploadAllowed } from "./sql-proof-artifact-upload-gate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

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
