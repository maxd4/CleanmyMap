import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../../supabase/migrations/20261209000001_action_attendance_team_leader_integrity.sql", import.meta.url),
  "utf8",
);
const multipleLeadersTest = readFileSync(
  new URL("../../../../supabase/tests/action-attendance-multiple-team-leaders.pgtap.sql", import.meta.url),
  "utf8",
);
const teamsTest = readFileSync(
  new URL("../../../../supabase/tests/action-attendance-teams.pgtap.sql", import.meta.url),
  "utf8",
);

function functionBody(functionName: string): string {
  const escapedName = functionName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = migration.match(
    new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${escapedName}\\s*\\([\\s\\S]*?\\)\\s*(?:returns|language)[\\s\\S]*?as\\s+\\$\\$([\\s\\S]*?)\\$\\$;`, "iu"),
  );
  expect(match, `expected function body for ${functionName}`).not.toBeNull();
  return match?.[1] ?? "";
}

describe("action attendance team leader integrity migration", () => {
  it("preserves historic single-leader data and rejects new writes through the compatibility field", () => {
    expect(migration).toContain("legacy_team_leader_mutation_disabled");
    expect(migration).toContain("before insert or update on public.action_attendance_teams");
    expect(migration).not.toMatch(/update\s+public\.action_attendance_teams[\s\S]*?set\s+leader_entry_id\s*=\s*null/iu);
    expect(teamsTest).toContain("legacy_team_leader_mutation_disabled");
  });

  it("binds individual and batch request replays to normalized mutation payloads", () => {
    expect(migration).toContain("'expectedRevision', p_expected_revision");
    expect(migration).toContain("v_existing_request is distinct from v_request");
    expect(migration).toContain("'assignments', v_assignments");
    expect(migration).toContain("'expectedRevisions'");
    expect(multipleLeadersTest).toContain("leader retry cannot change its team");
    expect(multipleLeadersTest).toContain("leader retry cannot change its member");
    expect(multipleLeadersTest).toContain("leader retry cannot change the requested responsibility");
    expect(multipleLeadersTest).toContain("batch retry cannot alter the requested exchange");
  });

  it("declares batch request payload variables in the batch function scope", () => {
    const leaderSetter = functionBody("set_action_attendance_team_member_leader");
    const batchMutation = functionBody("mutate_action_attendance_team_batch");

    expect(leaderSetter).not.toMatch(/\bv_assignments\s+jsonb\b/iu);
    expect(leaderSetter).not.toMatch(/\bv_revisions\s+jsonb\b/iu);
    expect(batchMutation).toMatch(/declare[\s\S]*?\bv_assignments\s+jsonb\s*;/iu);
    expect(batchMutation).toMatch(/declare[\s\S]*?\bv_revisions\s+jsonb\s*;/iu);
  });

  it("keeps moves and swaps transactional and does not award XP or create participation", () => {
    expect(migration).toContain("for update");
    expect(migration).toContain("insert into public.action_attendance_team_audit");
    expect(migration).not.toMatch(/action_participants|progression_events|experience_points/iu);
    expect(multipleLeadersTest).toContain("mutate_action_attendance_team_batch");
    expect(multipleLeadersTest).toContain("swapping members releases only leadership attached to the moved memberships");
  });
});
