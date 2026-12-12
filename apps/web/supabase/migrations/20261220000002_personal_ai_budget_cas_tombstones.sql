begin;

-- PURPOSE: preserve monotone compare-and-swap revisions after a private budget is removed.
-- CALLER: authenticated API after Clerk AuthN. AUTHORIZATION_BOUNDARY: service_role-only RPC with explicit verified Clerk owner.
-- IDEMPOTENCY: repeated deletion at the same current revision is stable; recreation must use the tombstone revision.
-- ATOMICITY: owner advisory lock and row update share one transaction. FAILURE_BEHAVIOR: 40001 for stale revisions.
-- SEARCH_PATH: pg_catalog, public. GRANTS: service_role only.
alter table public.personal_ai_monthly_budgets alter column target drop not null;
alter table public.personal_ai_monthly_budgets drop constraint personal_ai_monthly_budgets_target_check;
alter table public.personal_ai_monthly_budgets add constraint personal_ai_monthly_budgets_target_check
  check (target is null or target between 0 and 9007199254740991);

create or replace function public.save_personal_ai_budget_for_owner(
  p_owner_clerk_id text, p_month_utc date, p_metric text, p_currency text,
  p_target numeric, p_alert_enabled boolean, p_alert_percent numeric, p_expected_revision integer
) returns setof public.personal_ai_monthly_budgets
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_saved public.personal_ai_monthly_budgets;
begin
  if p_owner_clerk_id is null or length(p_owner_clerk_id) not between 1 and 255
    or p_month_utc is null or extract(day from p_month_utc) <> 1
    or p_metric is null or p_metric not in ('TOKENS', 'COST') or (p_target is not null and p_target not between 0 and 9007199254740991)
    or p_alert_enabled is null or p_alert_percent is null or p_alert_percent not between 1 and 100
    or (p_metric = 'TOKENS' and p_currency is not null)
    or (p_metric = 'COST' and (p_currency is null or p_currency !~ '^[A-Z]{3}$'))
    or p_expected_revision is null or p_expected_revision < 0 or (p_target is null and p_expected_revision = 0) then
    raise exception 'invalid personal AI budget' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_owner_clerk_id, 0));
  select * into v_saved from public.personal_ai_monthly_budgets
    where owner_clerk_id = p_owner_clerk_id and month_utc = p_month_utc and metric = p_metric
      and currency is not distinct from p_currency
    for update;

  if not found then
    if p_target is null or p_expected_revision <> 0 then
      raise exception 'personal AI budget revision conflict' using errcode = '40001';
    end if;
    insert into public.personal_ai_monthly_budgets(owner_clerk_id, month_utc, metric, currency, target, alert_enabled, alert_percent)
      values (p_owner_clerk_id, p_month_utc, p_metric, p_currency, p_target, p_alert_enabled, p_alert_percent)
      returning * into v_saved;
  else
    if v_saved.revision <> p_expected_revision then
      raise exception 'personal AI budget revision conflict' using errcode = '40001';
    end if;
    if p_target is null and v_saved.target is null then
      return next v_saved;
      return;
    end if;
    update public.personal_ai_monthly_budgets set target = p_target,
      alert_enabled = case when p_target is null then false else p_alert_enabled end,
      alert_percent = p_alert_percent, revision = revision + 1, updated_at = clock_timestamp()
      where id = v_saved.id returning * into v_saved;
  end if;

  return next v_saved;
end;
$$;

revoke all on function public.save_personal_ai_budget_for_owner(text, date, text, text, numeric, boolean, numeric, integer) from public, anon, authenticated;
grant execute on function public.save_personal_ai_budget_for_owner(text, date, text, text, numeric, boolean, numeric, integer) to service_role;

commit;
