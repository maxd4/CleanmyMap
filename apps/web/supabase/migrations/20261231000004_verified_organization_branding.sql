-- A directory reference alone is not proof of an organizer mandate. Branding
-- is published only for an active organization and an active member attached
-- to the action through the canonical organizer relations.
create table public.organization_branding_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  partner_entry_id text not null references public.partner_annuaire_entries(id) on delete restrict,
  version integer not null check (version > 0),
  logo_storage_path text,
  logo_mime text check (logo_mime is null or logo_mime in ('image/jpeg','image/png','image/webp')),
  website_https text check (website_https is null or (length(website_https) <= 2048 and website_https ~ '^https://[^[:space:]]+$')),
  public_contact jsonb not null default '{}'::jsonb check (jsonb_typeof(public_contact) = 'object'),
  public_contact_consent boolean not null default false,
  social_links jsonb not null default '{}'::jsonb check (jsonb_typeof(social_links) = 'object'),
  status text not null default 'draft' check (status in ('draft','active','revoked')),
  provenance jsonb not null check (jsonb_typeof(provenance) = 'object'),
  created_by_clerk_id text not null check (length(btrim(created_by_clerk_id)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  validated_by_clerk_id text,
  validated_at timestamptz,
  revoked_by_clerk_id text,
  revoked_at timestamptz,
  revocation_reason text,
  unique (organization_id, version),
  check (public_contact_consent or public_contact = '{}'::jsonb),
  check ((status = 'active') = (validated_by_clerk_id is not null and validated_at is not null and revoked_at is null)),
  check ((revoked_at is null) = (revoked_by_clerk_id is null and revocation_reason is null)),
  check (status <> 'revoked' or revoked_at is not null)
);
create unique index organization_branding_one_active_per_org
  on public.organization_branding_versions(organization_id) where status = 'active' and revoked_at is null;
create index organization_branding_pending_review
  on public.organization_branding_versions(created_at, id) where status = 'draft';

alter table public.organization_branding_versions enable row level security;
revoke all privileges on public.organization_branding_versions from public, anon, authenticated;
revoke all privileges on public.organization_branding_versions from service_role;
grant select, insert, update on public.organization_branding_versions to service_role;
create policy organization_branding_service_only
  on public.organization_branding_versions for all to service_role
  using ((select auth.role()) = 'service_role')
  with check ((select auth.role()) = 'service_role');

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('organization-branding', 'organization-branding', false, 131072, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 131072,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists organization_branding_storage_service_only on storage.objects;
create policy organization_branding_storage_service_only
  on storage.objects for all to service_role
  using (bucket_id = 'organization-branding' and (select auth.role()) = 'service_role')
  with check (bucket_id = 'organization-branding' and (select auth.role()) = 'service_role');

create function public.create_organization_branding_draft(
  p_org uuid,
  p_actor text,
  p_admin boolean,
  p_website_https text,
  p_public_contact jsonb,
  p_public_contact_consent boolean,
  p_social_links jsonb,
  p_provenance jsonb
) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_entry text;
  v_version integer;
  v_id uuid;
begin
  if nullif(btrim(p_actor), '') is null or p_public_contact is null or jsonb_typeof(p_public_contact) <> 'object'
    or p_social_links is null or jsonb_typeof(p_social_links) <> 'object'
    or p_provenance is null or jsonb_typeof(p_provenance) <> 'object'
    or (not p_public_contact_consent and p_public_contact <> '{}'::jsonb)
    or (p_website_https is not null and (length(p_website_https) > 2048 or p_website_https !~ '^https://[^[:space:]]+$')) then
    raise exception 'invalid branding draft' using errcode = '22023';
  end if;
  select o.partner_entry_id into v_entry from public.organizations o
    join public.partner_annuaire_entries e on e.id = o.partner_entry_id and e.publication_status = 'accepted'
    where o.id = p_org and o.disabled_at is null for update of o;
  if not found or (not p_admin and public.organization_actor_role(p_org, p_actor) is distinct from 'owner') then
    raise exception 'organization access denied' using errcode = '42501';
  end if;
  select coalesce(max(b.version), 0) + 1 into v_version
    from public.organization_branding_versions b where b.organization_id = p_org;
  insert into public.organization_branding_versions(
    organization_id, partner_entry_id, version, website_https, public_contact,
    public_contact_consent, social_links, provenance, created_by_clerk_id
  ) values (
    p_org, v_entry, v_version, p_website_https, p_public_contact,
    p_public_contact_consent, p_social_links, p_provenance, p_actor
  ) returning id into v_id;
  return v_id;
end $$;

create function public.validate_organization_branding(p_branding uuid, p_admin text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_brand public.organization_branding_versions%rowtype;
begin
  if nullif(btrim(p_admin), '') is null then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v_brand from public.organization_branding_versions where id = p_branding for update;
  if not found or v_brand.status <> 'draft' or nullif(v_brand.logo_storage_path, '') is null or v_brand.logo_mime is null then
    raise exception 'branding draft unavailable' using errcode = '23514';
  end if;
  perform 1 from public.organizations o where o.id = v_brand.organization_id and o.partner_entry_id = v_brand.partner_entry_id
    and o.disabled_at is null for update;
  if not found then raise exception 'organization unavailable' using errcode = '42501'; end if;
  update public.organization_branding_versions set status = 'revoked', revoked_by_clerk_id = p_admin,
    revoked_at = now(), revocation_reason = 'replaced', updated_at = now()
    where organization_id = v_brand.organization_id and status = 'active' and revoked_at is null;
  update public.organization_branding_versions set status = 'active', validated_by_clerk_id = p_admin,
    validated_at = now(), updated_at = now() where id = v_brand.id;
end $$;

create function public.revoke_organization_branding(p_branding uuid, p_admin text, p_reason text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if nullif(btrim(p_admin), '') is null or nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) > 500 then
    raise exception 'valid admin and reason required' using errcode = '22023';
  end if;
  update public.organization_branding_versions set status = 'revoked', revoked_by_clerk_id = p_admin,
    revoked_at = now(), revocation_reason = btrim(p_reason), updated_at = now()
    where id = p_branding and status = 'active' and revoked_at is null;
  if not found then raise exception 'active branding unavailable' using errcode = '23514'; end if;
end $$;

create function public.project_verified_action_organization_branding(p_action_ids uuid[])
returns table (
  action_id uuid,
  organization_id uuid,
  partner_entry_id text,
  organization_name text,
  logo_storage_path text,
  logo_version integer,
  logo_mime text,
  website_https text,
  public_contact jsonb,
  social_links jsonb
) language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select distinct a.id, o.id, o.partner_entry_id, p.organization_name,
    b.logo_storage_path, b.version, b.logo_mime, b.website_https,
    case when b.public_contact_consent then b.public_contact else '{}'::jsonb end,
    b.social_links
  from public.actions a
  join public.organizations o on o.disabled_at is null
  join public.partner_annuaire_entries e on e.id = o.partner_entry_id and e.publication_status = 'accepted'
  join public.partner_onboarding_requests p on p.id = e.source_request_id and p.status = 'accepted'
  join public.organization_branding_versions b on b.organization_id = o.id and b.status = 'active' and b.revoked_at is null
  left join public.action_organizers ao on ao.action_id = a.id
  left join public.organization_memberships m on m.organization_id = o.id and m.clerk_user_id = ao.organizer_clerk_id
    and m.state = 'active'
  where a.id = any(coalesce(p_action_ids, '{}'::uuid[]))
    and a.status = 'approved' and a.moderation_visibility = 'visible' and a.access_mode = 'public'
    and a.published_at is not null and a.cancelled_at is null
    and (a.review_state is null or a.review_state in ('not_required','approved'))
    and ((a.organizer_id = o.organizer_ref and a.organizer_type = public.organization_organizer_type(o.id) and m.clerk_user_id is not null)
      or exists(select 1 from public.action_organizations ao2 where ao2.action_id = a.id and ao2.organization_id = o.id))
  order by a.id, o.id
$$;

revoke all on function public.create_organization_branding_draft(uuid,text,boolean,text,jsonb,boolean,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.validate_organization_branding(uuid,text) from public, anon, authenticated;
revoke all on function public.revoke_organization_branding(uuid,text,text) from public, anon, authenticated;
revoke all on function public.project_verified_action_organization_branding(uuid[]) from public, anon, authenticated;
grant execute on function public.create_organization_branding_draft(uuid,text,boolean,text,jsonb,boolean,jsonb,jsonb) to service_role;
grant execute on function public.validate_organization_branding(uuid,text) to service_role;
grant execute on function public.revoke_organization_branding(uuid,text,text) to service_role;
grant execute on function public.project_verified_action_organization_branding(uuid[]) to service_role;
