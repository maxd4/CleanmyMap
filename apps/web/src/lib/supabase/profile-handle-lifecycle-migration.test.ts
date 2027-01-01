import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20270107000000_profile_handle_lifecycle.sql", import.meta.url),
  "utf8",
);
const databaseProof = readFileSync(
  new URL("../../../supabase/tests/profiles-handle-constraints.pgtap.sql", import.meta.url),
  "utf8",
);

describe("profile handle lifecycle migration contract", () => {
  it("keeps the handle mutation in one server-only transaction and closes Data API writes", () => {
    expect(migration).toContain("create or replace function public.change_profile_handle(p_user_id text, p_handle text)");
    expect(migration).toContain("grant execute on function public.change_profile_handle(text, text) to service_role;");
    expect(migration).toContain("revoke insert (handle) on table public.profiles from anon, authenticated;");
    expect(migration).toContain("revoke update (handle) on table public.profiles from anon, authenticated;");
    expect(migration).toContain("pg_advisory_xact_lock(hashtextextended('account-erasure:' || p_user_id, 0))");
    expect(migration).toContain("from public.account_erasure_requests r");
  });

  it("stores one previous handle and uses UTC calendar expiry plus a 168-hour cooldown", () => {
    expect(migration).toContain("add column handle_changed_at timestamptz");
    expect(migration).toContain("add column previous_handle text");
    expect(migration).toContain("add column previous_handle_expires_at timestamptz");
    expect(migration).toContain("interval '168 hours'");
    expect(migration).toContain("(p_changed_at at time zone 'UTC') + interval '3 months'");
    expect(migration).toContain("p.previous_handle_expires_at > v_now");
    expect(migration).toContain("p.previous_handle_expires_at > statement_timestamp()");
    expect(migration).toContain("public.public_profile_previous_handle(p.id) as previous_handle");
  });

  it("keeps Clerk upserts from resetting an existing handle and pseudo display name", () => {
    expect(migration).toContain("new.handle := old.handle;");
    expect(migration).toContain("new.display_name := coalesce(nullif(btrim(new.handle), ''), 'Membre');");
    expect(migration).toContain("PTH02");
    expect(migration).toContain("PTH03");
    expect(migration).toContain("PTH04");
  });

  it("carries PostgreSQL cases for no-op, cooldown, reservation, erasure, and direct writes", () => {
    expect(databaseProof).toContain("select plan(31);");
    expect(databaseProof).toContain("a same-handle save is a no-op");
    expect(databaseProof).toContain("the seven-day cooldown rejects a second effective change");
    expect(databaseProof).toContain("another profile cannot take a live previous-handle reservation");
    expect(databaseProof).toContain("an active account-erasure request blocks a handle change");
    expect(databaseProof).toContain("authenticated UPSERT cannot change a handle");
    expect(databaseProof).toContain("authenticated owner cannot delete a profile");
    expect(databaseProof).toContain("service-managed erasure may delete the profile in its verifying state");
    expect(databaseProof).toContain("an expired previous handle is not projected");
    expect(databaseProof).toContain("initial handle setup rejects institutional reserved handles");
    expect(migration).toContain("public.purge_expired_profile_handles");
    expect(migration).toContain("create policy profiles_delete_service");
  });
});
