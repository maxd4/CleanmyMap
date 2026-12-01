-- CANDIDATE ONLY: apply via the canonical migration workflow after review.
-- Receipts remain immutable and individually readable. This is only the
-- proactive, owner-scoped celebration; it never awards XP.
create unique index if not exists app_notifications_gamification_daily_celebration_idx
  on public.app_notifications (user_id, ((payload ->> 'civilDayUtc')))
  where type = 'system' and payload ->> 'kind' = 'gamification_daily_celebration';

create or replace function public.enqueue_gamification_daily_celebration(
  p_user_id text,
  p_receipt_notification_id uuid
) returns boolean
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  v_receipt jsonb;
  v_day text := (statement_timestamp() at time zone 'UTC')::date::text;
  v_inserted integer;
begin
  if p_user_id is null or btrim(p_user_id) = '' or p_receipt_notification_id is null then
    return false;
  end if;
  select n.payload -> 'receipt'
  into v_receipt
  from public.app_notifications n
  where n.id = p_receipt_notification_id
    and n.user_id = p_user_id
    and n.type = 'gamification_reconciliation'
    and n.payload ->> 'kind' = 'gamification_reconciliation_receipt'
    and n.payload -> 'receipt' ->> 'userId' = p_user_id;
  if not found or v_receipt -> 'hasUserVisibleChanges' is distinct from 'true'::jsonb then
    return false;
  end if;
  -- Rule migrations and correction/rebuild receipts are information, not celebrations.
  if v_receipt ->> 'reasonCategory' is distinct from 'other' then
    return false;
  end if;
  if not (
    coalesce((v_receipt -> 'xp' ->> 'delta')::numeric, 0) > 0
    or coalesce(v_receipt -> 'level' ->> 'direction', '') = 'up'
    or jsonb_array_length(coalesce(v_receipt -> 'badges' -> 'unlocked', '[]'::jsonb)) > 0
    or jsonb_array_length(coalesce(v_receipt -> 'badges' -> 'upgraded', '[]'::jsonb)) > 0
    or jsonb_array_length(coalesce(v_receipt -> 'milestones' -> 'unlocked', '[]'::jsonb)) > 0
  ) then
    return false;
  end if;
  insert into public.app_notifications (user_id,type,title,content,payload)
  values (
    p_user_id,'system','Votre engagement progresse',
    'Vos contributions et nouvelles distinctions sont disponibles dans votre espace Gamification.',
    jsonb_build_object('kind','gamification_daily_celebration','civilDayUtc',v_day)
  )
  on conflict (user_id, ((payload ->> 'civilDayUtc')))
    where type = 'system' and payload ->> 'kind' = 'gamification_daily_celebration'
    do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$$;
revoke all on function public.enqueue_gamification_daily_celebration(text,uuid) from public, anon, authenticated;
grant execute on function public.enqueue_gamification_daily_celebration(text,uuid) to service_role;
