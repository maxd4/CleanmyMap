import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../../supabase/migrations/20261206000002_resolve_action_attendance_account_demographics.sql", import.meta.url),
  "utf8",
);

describe("action attendance demographic projection migration", () => {
  it("resolves action-scoped consent and the current private preference in one stable statement", () => {
    expect(migration).toContain("returns table(user_id text, demographic_category text)");
    expect(migration).toContain("language sql\nstable\nsecurity invoker");
    expect(migration).toContain("from unnest(coalesce(p_user_ids, array[]::text[]))");
    expect(migration).toContain("consent.action_id = p_action_id");
    expect(migration).toContain("consent.consented_at is not null");
    expect(migration).toContain("consent.revoked_at is null");
    expect(migration).toContain("join public.private_profile_demographic_preferences preference");
    expect(migration).toContain("preference.demographic_category in ('child', 'adult', 'retired')");
  });

  it("limits the private resolver to the server role", () => {
    expect(migration).toContain("set search_path = pg_catalog, public");
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).toContain("to service_role");
  });
});
