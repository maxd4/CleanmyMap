begin;

-- PURPOSE: keep authenticated scientific-revision retries stable when recalculation timestamps advance.
-- CALLER: existing Personal AI revision API through its owner-explicit RPC.
-- AUTHORIZATION_BOUNDARY: preserve the existing service_role-only grant and owner check.
-- IDEMPOTENCY: the same key and scientific inputs return the first persisted snapshot; changed source, method, factors, or scientific values still conflict.
-- ATOMICITY: retain the existing owner advisory lock and declaration row lock.
-- FAILURE_BEHAVIOR: 40001 for a changed source or scientific revision payload.
-- SEARCH_PATH: pg_catalog, public. GRANTS: service_role only.
create or replace function public.append_personal_ai_scientific_revision_for_owner(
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
    if v_saved.previous_snapshot is distinct from p_expected_snapshot
      or v_saved.revised_snapshot - 'generatedAt' is distinct from p_revised_snapshot - 'generatedAt'
      or v_saved.methodology_version is distinct from p_methodology_version
      or v_saved.factor_version is distinct from p_factor_version then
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
    if v_saved.revised_snapshot - 'generatedAt' is distinct from p_revised_snapshot - 'generatedAt' then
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

revoke all on function public.append_personal_ai_scientific_revision_for_owner(text, uuid, uuid, jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.append_personal_ai_scientific_revision_for_owner(text, uuid, uuid, jsonb, text, text, jsonb) to service_role;
comment on function public.append_personal_ai_scientific_revision_for_owner(text, uuid, uuid, jsonb, text, text, jsonb) is
  'PURPOSE: append one recalculated scientific result without changing its declaration or original snapshot. CALLER: authenticated API after Clerk AuthN and server-side recalculation. AUTHORIZATION_BOUNDARY: explicit owner, owner mutex, manual declarations only. IDEMPOTENCY: owner/declaration/key unique; retries return the identical prior revision and reject changed source, method, factors, or scientific payload while ignoring only the recalculation generatedAt timestamp. ATOMICITY: locked declaration check and append share one transaction. FAILURE_BEHAVIOR: 40001 for stale source or changed payload, 42501 for unknown/imported declaration. SEARCH_PATH: pg_catalog, public. GRANTS: service_role only.';

commit;
