import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type MigrationApproval = {
  id: string;
  kind: string;
  path: string;
  proofs: Array<{ path: string }>;
};

const migration = readFileSync(
  new URL("../../../supabase/migrations/20260929000000_add_leaderboard_public_opt_in.sql", import.meta.url),
  "utf8",
).replace(/\s+/g, " ").trim().toLowerCase();
const sec002Migration = readFileSync(
  new URL("../../../supabase/migrations/20261231000014_sec002_server_owned_leaderboard_consent.sql", import.meta.url),
  "utf8",
).replace(/\s+/g, " ").trim().toLowerCase();
const migrationApprovals = JSON.parse(
  readFileSync(
    new URL("../../../../../scripts/ci/supabase-migration-approvals.json", import.meta.url),
    "utf8",
  ),
) as { approvals: MigrationApproval[] };

describe("public leaderboard consent migration", () => {
  it("keeps the original migration's explicit grant visible for the forward fix", () => {
    expect(migration).toContain(
      "add column if not exists leaderboard_public_opt_in boolean not null default false",
    );
    expect(migration).toContain(
      "alter column leaderboard_public_opt_in set default false",
    );
    expect(migration).toContain(
      "grant update (leaderboard_public_opt_in) on table public.profiles to authenticated",
    );
    expect(migration).not.toContain("update public.profiles set leaderboard_public_opt_in = true");
  });

  it("revokes browser writes and resets legacy consent without retaining an eligibility snapshot", () => {
    expect(sec002Migration).toContain(
      "revoke update (leaderboard_public_opt_in) on table public.profiles from public, anon, authenticated",
    );
    expect(sec002Migration).toContain(
      "update public.profiles set leaderboard_public_opt_in = false, updated_at = timezone('utc', now()) where leaderboard_public_opt_in is true",
    );
    expect(sec002Migration).not.toMatch(/insert into|create table|age_band|parental_consent/);
  });

  it("registers the consent reset as an exact bounded backfill with SQL proof", () => {
    expect(migrationApprovals.approvals).toContainEqual(expect.objectContaining({
      id: "20261231000014",
      kind: "BOUNDED_IDEMPOTENT_BACKFILL",
      path: "apps/web/supabase/migrations/20261231000014_sec002_server_owned_leaderboard_consent.sql",
      proofs: [expect.objectContaining({
        path: "apps/web/supabase/tests/sec-002-profile-consent-boundary.pgtap.sql",
      })],
    }));
  });
});
