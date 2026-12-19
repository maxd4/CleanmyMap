-- PURPOSE: private cigarette-butt collection price, never stored in public action notes.
-- AUTHORIZATION: service-role RPC rechecks current action management rights for the verified actor.
-- GRANTS: no application role can directly read the private table.
begin;
create table private.action_collection_prices (
  action_id uuid primary key references public.actions(id) on delete cascade,
  status text not null check (status in ('unknown','free','paid')),
  amount_cents integer,
  check ((status = 'paid' and amount_cents is not null and amount_cents > 0 and amount_cents <= 100000000)
    or (status <> 'paid' and amount_cents is null))
);
alter table private.action_collection_prices enable row level security;
revoke all on private.action_collection_prices from public, anon, authenticated;

create function public.action_collection_private_price(p_action_id uuid, p_actor text, p_write boolean, p_value jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp as $$
declare v_result jsonb; v_status text; v_cents integer;
begin
  if p_write then
    perform 1 from public.actions where id = p_action_id for update;
  end if;
  if private.can_manage_action_equipment(p_action_id, p_actor) is not true then
    raise exception 'action_forbidden' using errcode = '42501';
  end if;
  if p_write then
    v_status := p_value->>'status';
    if v_status is null or v_status not in ('unknown','free','paid') then
      raise exception 'invalid_price' using errcode = '22023';
    end if;
    if v_status <> 'paid' and p_value->'amountCents' is distinct from 'null'::jsonb then
      raise exception 'invalid_price' using errcode = '22023';
    end if;
    if v_status = 'paid' then
      if jsonb_typeof(p_value->'amountCents') is distinct from 'number'
        or (p_value->>'amountCents') !~ '^[0-9]{1,9}$' then
        raise exception 'invalid_price' using errcode = '22023';
      end if;
      v_cents := (p_value->>'amountCents')::integer;
      if v_cents <= 0 or v_cents > 100000000 then
        raise exception 'invalid_price' using errcode = '22023';
      end if;
    end if;
    insert into private.action_collection_prices(action_id,status,amount_cents)
      values(p_action_id,v_status,v_cents)
      on conflict(action_id) do update set status=excluded.status, amount_cents=excluded.amount_cents;
  end if;
  select jsonb_build_object('status',status,'amountCents',amount_cents)
    into v_result from private.action_collection_prices where action_id=p_action_id;
  return coalesce(v_result, '{"status":"unknown","amountCents":null}'::jsonb);
end;
$$;
revoke all on function public.action_collection_private_price(uuid,text,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.action_collection_private_price(uuid,text,boolean,jsonb) to service_role;

commit;
