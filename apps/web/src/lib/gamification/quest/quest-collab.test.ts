import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { projectQuestAggregatedLeaderboard } from "./quest-collab";

const migration = readFileSync(
  fileURLToPath(new URL("../../../../supabase/migrations/20261231000012_quest_collab_board.sql", import.meta.url)),
  "utf8",
);

describe("quest collaboration projections", () => {
  it("keeps uncapped aggregate counts and exposes only the allowlisted fields", () => {
    const result = projectQuestAggregatedLeaderboard([
      {
        display_handle: "clean-player",
        discovered_count: 12,
        base_total: 10,
        user_id: "private-user-id",
        email: "private@example.invalid",
        item_codes: ["private-item"],
      },
    ]);

    expect(result).toEqual([{ displayHandle: "clean-player", discoveredCount: 12, baseTotal: 10 }]);
    expect(JSON.stringify(result)).not.toContain("private-user-id");
    expect(JSON.stringify(result)).not.toContain("private@example.invalid");
    expect(JSON.stringify(result)).not.toContain("private-item");
  });

  it("rejects malformed or negative aggregate rows", () => {
    expect(() => projectQuestAggregatedLeaderboard([{ display_handle: " ", discovered_count: 0, base_total: 10 }])).toThrow();
    expect(() => projectQuestAggregatedLeaderboard([{ display_handle: "player", discovered_count: -1, base_total: 10 }])).toThrow();
    expect(() => projectQuestAggregatedLeaderboard({})).toThrow();
  });

  it("keeps database writes behind service-only RPCs and row-level security", () => {
    expect(migration).toMatch(/ALTER TABLE public\.quest_collab_members ENABLE ROW LEVEL SECURITY/i);
    expect(migration).toMatch(/ALTER TABLE public\.quest_collab_pairs ENABLE ROW LEVEL SECURITY/i);
    expect(migration).toMatch(/REVOKE ALL ON TABLE public\.quest_collab_members FROM PUBLIC, anon, authenticated, service_role/i);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.quest_collab_enroll_with_proof\(text\) TO service_role/i);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.quest_get_aggregated_leaderboard\(integer, integer\) TO service_role/i);
    expect(migration).not.toMatch(/GRANT (?:INSERT|UPDATE|DELETE|ALL) ON TABLE public\.quest_collab_members TO (?:PUBLIC|anon|authenticated)/i);
  });

  it("matches pairs with skip-locked row claims and derives enrollment proof from active quest definitions", () => {
    expect(migration).toMatch(/FOR UPDATE SKIP LOCKED[\s\S]{0,80}LIMIT 2/i);
    expect(migration).toMatch(/IF v_member_count <> 2[\s\S]{0,100}v_member_ids\[1\] = v_member_ids\[2\]/i);
    expect(migration).toMatch(/JOIN public\.quest_definitions[\s\S]{0,180}user_item\.discovered_at IS NOT NULL[\s\S]{0,100}definition\.is_active = true/i);
  });

  it("dissolves an existing pair and returns an active partner to the unmatched queue", () => {
    expect(migration).toMatch(/UPDATE public\.quest_collab_pairs[\s\S]{0,160}SET status = 'dissolved', dissolved_at = now\(\)/i);
    expect(migration).toMatch(/SET pair_id = NULL[\s\S]{0,100}AND is_active = true/i);
    expect(migration).toMatch(/SET is_active = false[\s\S]{0,60}WHERE user_id = p_user_id/i);
  });

  it("limits the aggregate leaderboard to consenting handles and aggregate counts", () => {
    expect(migration).toMatch(/profile\.leaderboard_public_opt_in = true/i);
    expect(migration).toMatch(/RETURNS TABLE \(\s*display_handle text,\s*discovered_count integer,\s*base_total integer\s*\)/i);
    expect(migration).toMatch(/count\(user_item\.item_code\)::integer/i);
    expect(migration).not.toMatch(/RETURNS TABLE[\s\S]{0,200}user_id/i);
  });
});
