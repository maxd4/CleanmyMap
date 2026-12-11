begin;

create table public.personal_ai_monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  owner_clerk_id text not null,
  month_utc date not null,
  metric text not null check (metric in ('TOKENS', 'COST')),
  currency text,
  target numeric(24, 6) not null check (target between 0 and 9007199254740991),
  alert_enabled boolean not null default false,
  alert_percent numeric(5, 2) not null default 80 check (alert_percent between 1 and 100),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint personal_ai_budget_owner_nonempty check (length(owner_clerk_id) between 1 and 255),
  constraint personal_ai_budget_month_first check (extract(day from month_utc) = 1),
  constraint personal_ai_budget_currency check (
    (metric = 'TOKENS' and currency is null) or
    (metric = 'COST' and currency ~ '^[A-Z]{3}$')
  )
);
create unique index personal_ai_budget_token_month_unique on public.personal_ai_monthly_budgets(owner_clerk_id, month_utc) where metric = 'TOKENS';
create unique index personal_ai_budget_cost_month_unique on public.personal_ai_monthly_budgets(owner_clerk_id, month_utc, currency) where metric = 'COST';
create index personal_ai_budget_owner_month_idx on public.personal_ai_monthly_budgets(owner_clerk_id, month_utc desc);
alter table public.personal_ai_monthly_budgets enable row level security;
create policy personal_ai_monthly_budgets_owner_select on public.personal_ai_monthly_budgets for select to authenticated using (owner_clerk_id = (select auth.jwt() ->> 'sub'));
revoke all on public.personal_ai_monthly_budgets from anon, authenticated;
grant select on public.personal_ai_monthly_budgets to authenticated;
grant all on public.personal_ai_monthly_budgets to service_role;

create table public.personal_ai_scientific_revisions (
  id uuid primary key default gen_random_uuid(),
  owner_clerk_id text not null,
  declaration_id uuid not null references public.personal_ai_declarations(id) on delete cascade,
  idempotency_key uuid not null,
  previous_methodology_version text not null,
  previous_factor_version text not null,
  methodology_version text not null,
  factor_version text not null,
  previous_snapshot jsonb not null,
  revised_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  constraint personal_ai_revision_owner_nonempty check (length(owner_clerk_id) between 1 and 255),
  constraint personal_ai_revision_snapshot_size check (octet_length(previous_snapshot::text) <= 24000 and octet_length(revised_snapshot::text) <= 24000),
  unique(owner_clerk_id, declaration_id, idempotency_key)
);
create index personal_ai_revisions_owner_declaration_idx on public.personal_ai_scientific_revisions(owner_clerk_id, declaration_id, created_at desc);
create unique index personal_ai_revision_method_factor_unique on public.personal_ai_scientific_revisions(owner_clerk_id, declaration_id, methodology_version, factor_version);
alter table public.personal_ai_scientific_revisions enable row level security;
create policy personal_ai_revisions_owner_select on public.personal_ai_scientific_revisions for select to authenticated using (owner_clerk_id = (select auth.jwt() ->> 'sub'));
revoke all on public.personal_ai_scientific_revisions from anon, authenticated;
grant select on public.personal_ai_scientific_revisions to authenticated;
grant all on public.personal_ai_scientific_revisions to service_role;

-- PURPOSE: compare-and-swap a private monthly budget. CALLER: authenticated API after Clerk AuthN.
-- AUTHORIZATION_BOUNDARY: service_role-only RPC with explicit verified Clerk owner. IDEMPOTENCY: key is the owner/month/metric/currency row and expected revision.
-- ATOMICITY: owner advisory lock plus insert/update in one transaction. FAILURE_BEHAVIOR: 40001 for stale revision; no overwrite.
-- SEARCH_PATH: pg_catalog, public. GRANTS: service_role only.
create function public.save_personal_ai_budget_for_owner(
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
  if p_target is null then
    delete from public.personal_ai_monthly_budgets where owner_clerk_id = p_owner_clerk_id
      and month_utc = p_month_utc and metric = p_metric and currency is not distinct from p_currency
      and revision = p_expected_revision returning * into v_saved;
  elsif p_expected_revision = 0 then
    insert into public.personal_ai_monthly_budgets(owner_clerk_id, month_utc, metric, currency, target, alert_enabled, alert_percent)
    values (p_owner_clerk_id, p_month_utc, p_metric, p_currency, p_target, p_alert_enabled, p_alert_percent)
    on conflict do nothing returning * into v_saved;
  else
    update public.personal_ai_monthly_budgets set target = p_target, alert_enabled = p_alert_enabled,
      alert_percent = p_alert_percent, revision = revision + 1, updated_at = clock_timestamp()
    where owner_clerk_id = p_owner_clerk_id and month_utc = p_month_utc and metric = p_metric
      and currency is not distinct from p_currency and revision = p_expected_revision
    returning * into v_saved;
  end if;
  if not found then raise exception 'personal AI budget revision conflict' using errcode = '40001'; end if;
  return next v_saved;
end;
$$;

-- PURPOSE: append one recalculated scientific result without changing its declaration or original snapshot.
-- CALLER: authenticated API after Clerk AuthN and server-side recalculation. AUTHORIZATION_BOUNDARY: explicit owner, owner mutex, manual declarations only.
-- IDEMPOTENCY: owner/declaration/key unique; retries return the identical prior revision and reject changed payloads.
-- ATOMICITY: locked declaration check and append share one transaction. FAILURE_BEHAVIOR: 40001 for stale source, 42501 for unknown/imported declaration.
-- SEARCH_PATH: pg_catalog, public. GRANTS: service_role only.
create function public.append_personal_ai_scientific_revision_for_owner(
  p_owner_clerk_id text, p_declaration_id uuid, p_idempotency_key uuid,
  p_expected_snapshot jsonb, p_methodology_version text, p_factor_version text, p_revised_snapshot jsonb
) returns setof public.personal_ai_scientific_revisions
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_declaration public.personal_ai_declarations; v_saved public.personal_ai_scientific_revisions;
begin
  if p_owner_clerk_id is null or length(p_owner_clerk_id) not between 1 and 255 or p_declaration_id is null
    or p_idempotency_key is null or p_expected_snapshot is null or p_methodology_version is null
    or p_factor_version is null or p_revised_snapshot is null then
    raise exception 'invalid personal AI revision' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner_clerk_id, 0));
  select * into v_declaration from public.personal_ai_declarations
    where id = p_declaration_id and owner_clerk_id = p_owner_clerk_id for update;
  if not found or v_declaration.source_identity_hash is not null then
    raise exception 'personal AI declaration unavailable for revision' using errcode = '42501';
  end if;
  select * into v_saved from public.personal_ai_scientific_revisions
    where owner_clerk_id = p_owner_clerk_id and declaration_id = p_declaration_id and idempotency_key = p_idempotency_key;
  if found then
    if v_saved.previous_snapshot is distinct from p_expected_snapshot or v_saved.revised_snapshot is distinct from p_revised_snapshot
      or v_saved.methodology_version is distinct from p_methodology_version or v_saved.factor_version is distinct from p_factor_version then
      raise exception 'personal AI revision idempotency conflict' using errcode = '40001';
    end if;
    return next v_saved; return;
  end if;
  if v_declaration.snapshot is distinct from p_expected_snapshot then
    raise exception 'personal AI declaration changed before revision' using errcode = '40001';
  end if;
  select * into v_saved from public.personal_ai_scientific_revisions
    where owner_clerk_id = p_owner_clerk_id and declaration_id = p_declaration_id
      and methodology_version = p_methodology_version and factor_version = p_factor_version;
  if found then
    if v_saved.revised_snapshot is distinct from p_revised_snapshot then
      raise exception 'personal AI method/factor revision conflict' using errcode = '40001';
    end if;
    return next v_saved; return;
  end if;
  insert into public.personal_ai_scientific_revisions(
    owner_clerk_id, declaration_id, idempotency_key, previous_methodology_version,
    previous_factor_version, methodology_version, factor_version, previous_snapshot, revised_snapshot
  ) values (
    p_owner_clerk_id, p_declaration_id, p_idempotency_key, v_declaration.methodology_version,
    v_declaration.factor_version, p_methodology_version, p_factor_version, v_declaration.snapshot, p_revised_snapshot
  ) returning * into v_saved;
  return next v_saved;
end;
$$;

revoke all on function public.save_personal_ai_budget_for_owner(text, date, text, text, numeric, boolean, numeric, integer) from public, anon, authenticated;
revoke all on function public.append_personal_ai_scientific_revision_for_owner(text, uuid, uuid, jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_personal_ai_budget_for_owner(text, date, text, text, numeric, boolean, numeric, integer) to service_role;
grant execute on function public.append_personal_ai_scientific_revision_for_owner(text, uuid, uuid, jsonb, text, text, jsonb) to service_role;

commit;
