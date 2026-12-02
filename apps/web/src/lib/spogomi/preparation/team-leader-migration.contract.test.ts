import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../../supabase/migrations/20261203000001_spogomi_team_leader_grouped_draft.sql", import.meta.url), "utf8");

describe("SPOGOMI optional team leader migration", () => {
  it("keeps leader assignment inside the service-role grouped composition RPC", () => {
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS leader_participant_id uuid");
    expect(migration).toContain("spogomi_save_team_composition_draft_for_division");
    expect(migration).toContain("v_participant_map");
    expect(migration).toContain("leader_participant_id = v_leader_id");
    expect(migration).toContain("A team leader must be an active competitor assigned to the same team");
    expect(migration).toMatch(/revoke all on function public\.spogomi_save_team_composition_draft_for_division[\s\S]+grant execute on function public\.spogomi_save_team_composition_draft_for_division[\s\S]+to service_role/i);
  });
});
