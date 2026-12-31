alter table public.organizations
  add column public_action_contributions_consent boolean not null default false;

create function public.set_organization_public_action_contributions_consent(
  p_org uuid,
  p_actor text,
  p_enabled boolean
) returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_previous boolean;
begin
  if nullif(btrim(p_actor), '') is null or p_enabled is null then
    raise exception 'valid actor and consent required' using errcode = '22023';
  end if;
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org, p_actor), '') not in ('owner', 'manager') then
    raise exception 'organization access denied' using errcode = '42501';
  end if;
  select public_action_contributions_consent into v_previous
    from public.organizations where id = p_org and disabled_at is null for update;
  if not found then
    raise exception 'organization unavailable' using errcode = '42501';
  end if;
  if v_previous is distinct from p_enabled then
    update public.organizations set public_action_contributions_consent = p_enabled where id = p_org;
    insert into public.organization_audit(request_id, organization_id, actor_clerk_id, operation, payload)
    values (gen_random_uuid(), p_org, p_actor, 'public_action_contributions_consent',
      jsonb_build_object('enabled', p_enabled));
  end if;
end $$;

create or replace function public.read_organization_directory_profile(p_org uuid, p_actor text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_result jsonb;
begin
  if public.organization_actor_role(p_org, p_actor) is null then
    raise exception 'organization access denied' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'entryId', e.id,
    'description', e.public_data->>'description',
    'websiteUrl', e.public_data->>'websiteUrl',
    'publicActionContributionsConsent', o.public_action_contributions_consent
  ) into v_result
  from public.organizations o
  join public.partner_annuaire_entries e on e.id = o.partner_entry_id
  where o.id = p_org and o.disabled_at is null;
  return v_result;
end $$;

create function public.public_organization_directory_contribution_page(
  p_entry text,
  p_offset integer,
  p_page_size integer
) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if nullif(btrim(p_entry), '') is null or p_offset is null or p_page_size is null
    or p_offset not between 0 and 10000 or p_page_size not between 1 and 50 then
    raise exception 'invalid public contribution page' using errcode = '22023';
  end if;

  return (
    with eligible as materialized (
      select distinct
        a.id,
        a.action_date,
        a.action_context,
        a.department_name,
        a.department_code,
        a.waste_kg,
        a.cigarette_butts,
        a.volunteers_count,
        case
          when a.organizer_id = o.organizer_ref
            and a.organizer_type = public.organization_organizer_type(o.id)
          then 'organizer'
          else 'coorganizer'
        end as organizer_role
      from public.organizations o
      join public.partner_annuaire_entries e
        on e.id = o.partner_entry_id and e.publication_status = 'accepted'
      join public.partner_onboarding_requests p
        on p.id = e.source_request_id and p.status = 'accepted'
      join public.actions a
        on (
          (a.organizer_id = o.organizer_ref
            and a.organizer_type = public.organization_organizer_type(o.id))
          or exists (
            select 1 from public.action_organizations ao
            where ao.action_id = a.id and ao.organization_id = o.id
          )
        )
      where o.partner_entry_id = p_entry
        and o.disabled_at is null
        and o.public_action_contributions_consent is true
        and p.organization_type in ('entreprise', 'commerce', 'association')
        and a.status = 'approved'
        and a.action_phase = 'post_action_complete'
        and a.published_at is not null
        and a.cancelled_at is null
        and a.moderation_visibility = 'visible'
        and a.access_mode = 'public'
        and (a.review_state is null or a.review_state in ('not_required', 'approved'))
        and a.data_provenance = 'real'
    ), totals as (
      select
        count(*)::integer as action_count,
        count(waste_kg)::integer as known_waste_kg,
        sum(waste_kg) as waste_kg,
        count(cigarette_butts)::integer as known_cigarette_butts,
        sum(cigarette_butts)::numeric as cigarette_butts,
        count(volunteers_count)::integer as known_participants,
        sum(volunteers_count)::numeric as participants,
        min(action_date) as period_from,
        max(action_date) as period_to
      from eligible
    ), page as (
      select * from eligible
      order by action_date desc, id desc
      offset p_offset limit p_page_size
    )
    select jsonb_build_object(
      'totals', jsonb_build_object(
        'actionCount', t.action_count,
        'wasteKg', jsonb_build_object('value', t.waste_kg, 'known', t.known_waste_kg, 'total', t.action_count),
        'cigaretteButts', jsonb_build_object('value', t.cigarette_butts, 'known', t.known_cigarette_butts, 'total', t.action_count),
        'participants', jsonb_build_object('value', t.participants, 'known', t.known_participants, 'total', t.action_count),
        'period', jsonb_build_object('from', t.period_from, 'to', t.period_to)
      ),
      'actions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id,
          'date', p.action_date,
          'titleKey', case p.action_context
            when 'citizen' then 'citizen'
            when 'company' then 'company'
            when 'school' then 'school'
            else 'general'
          end,
          'territory', coalesce(p.department_name, p.department_code),
          'role', p.organizer_role,
          'measures', jsonb_build_object(
            'wasteKg', p.waste_kg,
            'cigaretteButts', p.cigarette_butts,
            'participants', p.volunteers_count
          ),
          'provenance', 'real',
          'status', 'approved'
        ) order by p.action_date desc, p.id desc)
        from page p
      ), '[]'::jsonb),
      'offset', p_offset,
      'pageSize', p_page_size,
      'hasMore', t.action_count > p_offset + (select count(*) from page)
    )
    from totals t
  );
end $$;

revoke all on function public.set_organization_public_action_contributions_consent(uuid, text, boolean)
  from public, anon, authenticated;
revoke all on function public.public_organization_directory_contribution_page(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.set_organization_public_action_contributions_consent(uuid, text, boolean)
  to service_role;
grant execute on function public.public_organization_directory_contribution_page(text, integer, integer)
  to service_role;
