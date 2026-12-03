import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../../supabase/migrations/20261208000001_action_organizer_atomic_mutations.sql", import.meta.url),
  "utf8",
);

describe("action organizer atomic mutations migration", () => {
  it("keeps organizer changes individual, action-locked, audited and idempotent", () => {
    expect(migration).toContain("create table if not exists public.action_organizer_mutation_audit");
    expect(migration).toContain("where id = p_action_id for update");
    expect(migration).toContain("on conflict (action_id, organizer_clerk_id) do nothing");
    expect(migration).toContain("delete from public.action_organizers");
    expect(migration).toContain("action_organizer_mutation_audit");
    expect(migration).toContain("v_prior.after_value");
    expect(migration).toContain("r.role_code = 'coorganizer'");
    expect(migration).toContain("e.clerk_user_id = btrim(p_target_clerk_id)");
    expect(migration).toContain("'admin', 'max'");
    expect(migration).toContain("to service_role");
    expect(migration).not.toContain("delete from public.action_organizers where action_id = p_action_id;");
  });

  it("rechecks creator or coorganizer authority and preserves independent form-editor rows", () => {
    expect(migration).toMatch(/v_creator_clerk_id is distinct from btrim\(p_actor_clerk_id\)[\s\S]*?from public\.action_organizers[\s\S]*?organizer_clerk_id = btrim\(p_actor_clerk_id\)/);
    expect(migration).toContain("action_organizer_mutation_forbidden");
    expect(migration).not.toContain("delete from public.action_form_editors");
    expect(migration).toContain("is_primary)");
    expect(migration).toContain("'forecast_coorganizer_set'");
  });
});
