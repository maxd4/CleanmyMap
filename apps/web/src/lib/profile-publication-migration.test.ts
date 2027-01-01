import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../supabase/migrations/20270109000000_public_profile_publication.sql", import.meta.url), "utf8");
const activityMigration = readFileSync(new URL("../../supabase/migrations/20270110000000_public_profile_activity_projection.sql", import.meta.url), "utf8");

describe("public profile publication SQL static contract", () => {
  it("keeps choices private and defaults every publication consent off", () => {
    expect(migration).toMatch(/enable row level security/i);
    expect(migration).toMatch(/revoke all on table public\.profile_publication_preferences\s+from public, anon, authenticated, service_role/i);
    expect(migration).toMatch(/grant select, insert, update, delete\s+on table public\.profile_publication_preferences to service_role/i);
    expect(migration.match(/boolean not null default false/g)).toHaveLength(5);
    expect(migration).toMatch(/grant execute on function public\.read_public_member_profile\(text\) to service_role/i);
  });

  it("projects only selected safe sources and never reads metadata, affiliations or pending XP", () => {
    const body = migration.slice(migration.indexOf("as $$"), migration.indexOf("$$;", migration.indexOf("as $$")));
    expect(body).toMatch(/public\.public_profiles pp/);
    expect(body).toMatch(/pref\.share_gamification then gp\.xp_validated/);
    expect(body).toMatch(/ap\.participation_status = 'confirmed'/);
    expect(body).toMatch(/c\.revoked_at is null\s+and c\.age_eligible/);
    expect(body).toMatch(/pref\.share_territory and p\.paris_arrondissement between 1 and 20/);
    expect(body).not.toMatch(/profiles\.metadata|gp\.xp_pending|organization_memberships/i);
  });
});

describe("public profile activity projection SQL contract", () => {
  it("keeps the extended read RPC service-role only and bounds each page", () => {
    expect(activityMigration).toMatch(/function public\.read_public_member_profile_v2\(\s*p_handle text,\s*p_actions_page integer default 0\s*\)/i);
    expect(activityMigration).toMatch(/offset \(least\(greatest\(coalesce\(p_actions_page, 0\), 0\), 100\) \* 10\)\s+limit 11/i);
    expect(activityMigration).toMatch(/revoke all on function public\.read_public_member_profile_v2\(text, integer\)\s+from public, anon, authenticated, service_role/i);
    expect(activityMigration).toMatch(/grant execute on function public\.read_public_member_profile_v2\(text, integer\) to service_role/i);
    expect(activityMigration).not.toMatch(/grant execute .* to anon|grant execute .* to authenticated/i);
  });

  it("requires confirmed, consented, age-eligible, public completed actions and emits only minimal facts", () => {
    expect(activityMigration).toMatch(/ap\.participation_status = 'confirmed'/i);
    expect(activityMigration).toMatch(/c\.revoked_at is null and c\.age_eligible/i);
    expect(activityMigration).toMatch(/coalesce\(a\.access_mode, 'public'\) = 'public'/i);
    expect(activityMigration).toMatch(/coalesce\(a\.moderation_visibility, 'visible'\) = 'visible'/i);
    expect(activityMigration).toMatch(/a\.cancelled_at is null/i);
    expect(activityMigration).toMatch(/coalesce\(a\.action_phase, 'post_action_complete'\) = 'post_action_complete'/i);
    expect(activityMigration).toMatch(/'date', action_date,\s*'type', type/i);
    expect(activityMigration).not.toMatch(/email|profiles\.metadata|organization_memberships|pending_xp/i);
  });
});
