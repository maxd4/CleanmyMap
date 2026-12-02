import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../../supabase/migrations/20261203000001_spogomi_team_leader_grouped_draft.sql", import.meta.url), "utf8");
const guards = readFileSync(new URL("../../../../supabase/migrations/20261203000002_spogomi_team_editor_mutation_guards.sql", import.meta.url), "utf8");

describe("SPOGOMI optional team leader migration", () => {
  it("keeps leader assignment inside the service-role grouped composition RPC", () => {
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS leader_participant_id uuid");
    expect(migration).toContain("spogomi_save_team_composition_draft_for_division");
    expect(migration).toContain("v_participant_map");
    expect(migration).toContain("leader_participant_id = v_leader_id");
    expect(migration).toContain("A team leader must be an active competitor assigned to the same team");
    expect(migration).toMatch(/revoke all on function public\.spogomi_save_team_composition_draft_for_division[\s\S]+grant execute on function public\.spogomi_save_team_composition_draft_for_division[\s\S]+to service_role/i);
  });

  it("keeps leaders valid across every participant mutation and separates selected-roster writes", () => {
    expect(guards).toContain("before update of team_id, division_id, event_id, registration_status on public.spogomi_participants");
    expect(guards).toContain("leader_participant_id = null");
    expect(guards).toContain("spogomi_team_member_capacity_guard");
    expect(guards).toContain("division_type = 'world_cup' then 3");
    expect(guards).toContain("nullif(v_division.team_size_config #>> '{casual,maxMembers}', '')::integer");
    expect(guards).toContain("before insert or update of leader_participant_id, event_id, division_id on public.spogomi_teams");
    expect(guards).toContain("composition_single_move");
    expect(guards).toContain("Selected team application rosters can only be changed through the organizer grouped draft");
    expect(guards).toContain("application.status in ('selected', 'converted')");
    expect(guards).toMatch(/revoke all on function public\.spogomi_move_participant_to_team[\s\S]+grant execute on function public\.spogomi_move_participant_to_team[\s\S]+to service_role/i);
  });
});
