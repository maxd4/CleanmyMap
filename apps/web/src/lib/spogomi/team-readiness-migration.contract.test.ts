import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("../../../supabase/migrations/20261202000004_spogomi_division_team_validation_projection.sql", import.meta.url), "utf8");

describe("World Cup team readiness projection SQL contract", () => {
  it("returns persisted division evidence through the canonical validation owner in one RPC", () => {
    expect(sql).toContain("spogomi_world_cup_team_validation(p_event_id,p_division_id,t.id)");
    expect(sql).toContain("jsonb_agg(");
    expect(sql).toContain("division_type='world_cup'");
  });
  it("restricts the projection RPC to the authenticated server service role", () => {
    expect(sql).toContain("coalesce(auth.role(),'') <> 'service_role'");
    expect(sql).toContain("to service_role");
    expect(sql).toContain("from public,anon,authenticated");
  });
});
