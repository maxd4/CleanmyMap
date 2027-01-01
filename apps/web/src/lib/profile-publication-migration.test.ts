import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../supabase/migrations/20270109000000_public_profile_publication.sql", import.meta.url), "utf8");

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
