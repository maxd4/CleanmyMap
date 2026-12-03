import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../supabase/migrations/20261202000001_spogomi_world_cup_team_capacity.sql", import.meta.url), "utf8");

describe("World Cup capacity migration contract", () => {
  it("initializes World Cup capacity at 35 and preserves explicit configuration", () => {
    expect(migration).toContain("'maximumTeams', 35");
    expect(migration).toContain("not (new.regulation_config ? 'teamCapacity')");
  });
  it("serializes the persisted-team count and rejects only World Cup at capacity", () => {
    expect(migration).toContain("for update;");
    expect(migration).toContain("where division_id = new.division_id");
    expect(migration).toContain("v_team_count >= v_maximum");
    expect(migration).toContain("v_division.division_type <> 'world_cup'");
    expect(migration).toContain("Vous pouvez rejoindre une équipe incomplète ou proposer votre candidature comme arbitre.");
  });
});
