-- PURPOSE: give all verified action organizers the same action-scoped form
--          editor delegation capability; preserve creator and global-admin access.
-- AUTHORIZATION: server-only SECURITY DEFINER RPC; action_organizers is canonical.
-- ATOMICITY: action lock, relation change and audit remain in the same transaction.
-- HISTORY: legacy is_primary values remain untouched and do not affect new grants.

create or replace function public.mutate_action_form_editor(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_active_role text,
  p_target_clerk_id text,
  p_request_id uuid,
  p_operation text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing_actor text;
  v_existing_target text;
  v_existing_operation text;
  v_result jsonb;
  v_before boolean;
  v_after boolean;
  v_creator_clerk_id text;
begin
  if p_action_id is null or nullif(btrim(p_actor_clerk_id), '') is null
     or nullif(btrim(p_target_clerk_id), '') is null or p_request_id is null
     or p_operation is null or p_operation not in ('grant', 'revoke') then
    raise exception 'input_invalid' using errcode = '22023';
  end if;

  select created_by_clerk_id into v_creator_clerk_id
    from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  if coalesce(p_active_role, '') not in ('admin', 'max')
     and coalesce(v_creator_clerk_id, '') <> p_actor_clerk_id
     and not exists (
       select 1 from public.action_organizers
        where action_id = p_action_id and organizer_clerk_id = p_actor_clerk_id
     ) then
    raise exception 'form_editor_management_forbidden' using errcode = '42501';
  end if;

  select actor_clerk_id, target_clerk_id, operation,
         jsonb_build_object('actionId', action_id, 'userId', target_clerk_id,
                            'granted', after_granted, 'alreadyProcessed', true)
    into v_existing_actor, v_existing_target, v_existing_operation, v_result
    from public.action_form_editor_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_target <> p_target_clerk_id
       or v_existing_operation <> p_operation then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  select exists (select 1 from public.action_form_editors
                  where action_id = p_action_id and clerk_user_id = p_target_clerk_id)
    into v_before;
  if p_operation = 'grant' then
    insert into public.action_form_editors(action_id, clerk_user_id, granted_by_clerk_id)
    values (p_action_id, p_target_clerk_id, p_actor_clerk_id)
    on conflict (action_id, clerk_user_id) do nothing;
  else
    delete from public.action_form_editors
     where action_id = p_action_id and clerk_user_id = p_target_clerk_id;
  end if;
  select exists (select 1 from public.action_form_editors
                  where action_id = p_action_id and clerk_user_id = p_target_clerk_id)
    into v_after;

  insert into public.action_form_editor_audit(
    action_id, request_id, actor_clerk_id, target_clerk_id, operation,
    before_granted, after_granted
  ) values (
    p_action_id, p_request_id, p_actor_clerk_id, p_target_clerk_id, p_operation,
    v_before, v_after
  );
  return jsonb_build_object('actionId', p_action_id, 'userId', p_target_clerk_id,
                            'granted', v_after, 'alreadyProcessed', false);
end;
$$;

revoke all on function public.mutate_action_form_editor(uuid, text, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mutate_action_form_editor(uuid, text, text, text, uuid, text)
  to service_role;
