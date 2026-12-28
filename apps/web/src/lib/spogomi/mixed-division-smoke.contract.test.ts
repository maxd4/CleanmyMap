import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const smoke = readFileSync(new URL("../../../supabase/tests/spogomi-mixed-division-smoke.sql", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../../../../../.github/workflows/supabase-sql-proof.yml", import.meta.url), "utf8");
const proofRunner = readFileSync(new URL("../../../../../scripts/ci/run-supabase-sql-proof.mjs", import.meta.url), "utf8");
const proofMain = readFileSync(new URL("../../../../../scripts/ci/run-supabase-sql-proof-main.mjs", import.meta.url), "utf8");
const proofConfig = readFileSync(new URL("../../../../../scripts/ci/run-supabase-sql-proof-config.mjs", import.meta.url), "utf8");

describe("SPOGOMI mixed-division PostgreSQL smoke STATIC_CONTRACT", () => {
  it("keeps the smoke transaction reversible and exercises idempotence plus division isolation", () => {
    expect(smoke).toMatch(/^-- Executed PostgreSQL smoke contract/m);
    expect(smoke).toContain("begin;");
    expect(smoke).toContain("rollback;");
    expect(smoke).toContain("spogomi_ensure_parent_divisions(v_event_id, 'mixed')");
    expect(smoke).toContain("a Casual parent accepted a World Cup division");
    expect(smoke).toContain("a Casual edition was converted to World Cup by the metadata RPC");
    expect(smoke).toContain("a World Cup edition was converted to Casual by the metadata RPC");
    expect(smoke).toContain("changing the mode of an existing spogomi event is not allowed");
    expect(smoke).toContain("an authenticated caller updated SPOGOMI metadata");
    expect(smoke).toContain("requires an explicit division_id");
    expect(smoke).toContain("division is forbidden");
    expect(smoke).toContain("spogomi_move_participant_to_team_for_division");
    expect(smoke).toContain("closure correction left hash-owned SPOGOMI measures visible");
    expect(smoke).toContain("closure correction modified independent action measures");
    expect(smoke).toContain("timestamptz '2026-06-30 23:30:00+00' at time zone 'Europe/Paris'");
    expect(smoke).toContain("timestamptz '2026-07-01 00:30:00+00' at time zone 'Europe/Paris'");
  });

  it("runs this exact SQL in the authorized ephemeral PostgreSQL job", () => {
    expect(workflow).toMatch(/^name: supabase-sql-proof-ephemeral$/m);
    expect(workflow).toMatch(/- name: Start ephemeral Supabase\r?\n\s+id: start_supabase(?:\r?\n\s+if:[^\r\n]+)?\r?\n\s+run: \|[\s\S]*?bash scripts\/ci\/start-supabase-ephemeral\.sh apps\/web/);
    expect(workflow).toMatch(/- name: Run PostgreSQL and concurrency proof\r?\n\s+id: run_sql_proof(?:\r?\n\s+if:[^\r\n]+)?\r?\n\s+env:\r?\n\s+CMM_SUPABASE_CANDIDATE_SHA: \$\{\{ github\.sha \}\}[\s\S]*?\s+run: node scripts\/ci\/run-supabase-sql-proof\.mjs/);
    expect(proofRunner).toContain('"./run-supabase-sql-proof-runner.mjs"');
    expect(proofRunner).toContain('"./run-supabase-sql-proof-main.mjs"');
    expect(proofMain).toContain("runCanonicalReset");
    expect(proofConfig).toContain('"apps/web/supabase/tests/spogomi-mixed-division-smoke.sql"');
    expect(proofConfig).toContain("SPOGOMI mixed-division closure and replay contract passed");
  });
});
