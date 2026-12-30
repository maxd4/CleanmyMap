-- Keep browser access opt-in for schema objects while preserving the explicit
-- public map/statistics RPCs and server_role access paths.
begin;

-- PostgreSQL 17 adds MAINTAIN to the table ACL alongside the other structural
-- privileges. None of these are needed by Data API clients.
revoke truncate, trigger, references, maintain
  on all tables in schema public
  from anon, authenticated;

-- Sequence UPDATE permits setval(). Existing USAGE/SELECT remains available
-- where a client insert or currval() contract needs it.
revoke update on all sequences in schema public from anon, authenticated;

-- Remove inherited EXECUTE from existing public-schema functions. Explicit
-- grants to anon/authenticated/service_role remain untouched.
revoke execute on all functions in schema public from public;

-- These tables expose service_role-only policies or server-owned ledgers.
-- Their direct browser ACLs bypass the intended server boundary even though
-- the RLS predicates currently deny browser rows.
revoke all privileges on table
  public.action_participants,
  public.action_school_collective_recognitions,
  public.admin_operations_audit,
  public.checklist_progress,
  public.codex_usage_weekly_snapshots,
  public.community_bug_reports,
  public.community_message_quota_daily,
  public.community_message_quota_events,
  public.contact_requests,
  public.environmental_impact_snapshots,
  public.funnel_events,
  public.governance_monthly_reports,
  public.partner_onboarding_requests,
  public.promotion_requests,
  public.public_surface_snapshots,
  public.quiz_pedagogical_metrics,
  public.runbook_checks,
  public.service_email_events,
  public.service_email_quota_reservations,
  public.supabase_storage_usage_snapshots,
  public.training_examples,
  public.xp_audit
  from public, anon, authenticated;

-- These two tables retain only their established owner-read surfaces.
revoke all privileges on table public.signalement_media
  from public, anon, authenticated;
grant select on table public.signalement_media to authenticated;

revoke all privileges on table public.user_visited_places
  from public, anon, authenticated;
grant select on table public.user_visited_places to authenticated;

-- Internal revision state has no browser consumer or policy. service_role
-- bypasses RLS and keeps its existing direct ACL.
alter table public.territorial_legend_fact_revision_state
  enable row level security;

-- postgres-created public objects use opt-in client grants. Preserve
-- service_role defaults; clients must receive deliberate grants. The
-- provider-managed supabase_admin defaults are not alterable by postgres.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;

commit;
