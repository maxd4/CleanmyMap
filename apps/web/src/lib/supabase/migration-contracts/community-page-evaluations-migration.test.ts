import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../../supabase/migrations/20270111000000_feedback_context_and_page_evaluations.sql", import.meta.url),
  "utf8",
);

describe("community page evaluation migration contract", () => {
  it("keeps evaluation storage unique per account and page with bounded nullable fields", () => {
    expect(migration).toContain("primary key (page_id, submitted_by_user_id)");
    expect(migration).toContain("utility_score between 0 and 10");
    expect(migration).toContain("'high', 'medium', 'low'");
    expect(migration).toContain("'never', 'occasionally', 'monthly', 'weekly', 'daily'");
    expect(migration).toContain("community_page_evaluations_nonempty_check");
  });

  it("keeps data server-only and adds stable context plus idempotency to existing feedback", () => {
    expect(migration).toContain("context_page_id text");
    expect(migration).toContain("context_revision text");
    expect(migration).toContain("submission_key uuid");
    expect(migration).toContain("unique (submitted_by_user_id, submission_key)");
    expect(migration).toContain("alter table public.community_page_evaluations enable row level security");
    expect(migration).toContain("grant select, insert, update, delete on public.community_page_evaluations to service_role");
    expect(migration).not.toContain("grant select on public.community_page_evaluations to anon");
    expect(migration).not.toContain("grant select on public.community_page_evaluations to authenticated");
  });
});
