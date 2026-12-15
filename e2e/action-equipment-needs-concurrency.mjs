import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const visibilityActionId = "44444444-4444-4444-8444-444444444401";
const visibilityNeedId = "44444444-4444-4444-8444-444444444402";
const managementActionId = "44444444-4444-4444-8444-444444444403";
const managementNeedId = "44444444-4444-4444-8444-444444444404";
const visibilityHolder = "equipment-visibility-revoker";
const visibilityMutation = "equipment-visibility-mutation";
const managerHolder = "equipment-manager-revoker";
const managerMutation = "equipment-manager-mutation";
const query = (sql, timeoutMs = 15_000) => runLocalPsqlQuery(sql, { timeoutMs, rawError: true, tuplesOnly: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForActivity(sql, marker, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await query(sql);
    if (result.stdout.includes(marker)) return;
    await pause(50);
  }
  throw new Error(`Timed out waiting for PostgreSQL activity marker ${marker}`);
}

async function deniedAfterLock(writer, message) {
  const { error: failure } = await writer;
  assert.ok(failure, message);
  assert.match(String(failure.message), /42501|access_denied/i, message);
}

const cleanup = `
begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"equipment-concurrency-cleanup"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
delete from public.actions where id in ('${visibilityActionId}'::uuid, '${managementActionId}'::uuid)
  and created_by_clerk_id = 'equipment-concurrency-setup';
commit;
`;

try {
  await query(cleanup);
  await query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"equipment-concurrency-setup"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    insert into public.actions(id,created_by_clerk_id,action_date,event_start_time,event_start_at,published_at,
      moderation_visibility,review_state,status,action_phase,access_mode,location_label,latitude,longitude,volunteers_count,duration_minutes)
    values
      ('${visibilityActionId}'::uuid,'equipment-concurrency-setup',current_date+10,time '12:00',now()+interval '10 days',now(),'visible','not_required','approved','pre_action','public','Visibility race',48.85,2.35,2,60),
      ('${managementActionId}'::uuid,'equipment-concurrency-setup',current_date+11,time '12:00',now()+interval '11 days',now(),'visible','not_required','approved','pre_action','public','Management race',48.86,2.36,2,60);
    update public.actions set preparation_data=jsonb_build_object('equipmentNeeds',jsonb_build_array(
      jsonb_build_object('id','${visibilityNeedId}'::uuid,'catalogKey','glovesPairs','quantity',2))) where id='${visibilityActionId}'::uuid;
    update public.actions set preparation_data=jsonb_build_object('equipmentNeeds',jsonb_build_array(
      jsonb_build_object('id','${managementNeedId}'::uuid,'catalogKey','grabbers','quantity',2))) where id='${managementActionId}'::uuid;
    insert into public.action_organizers(action_id,organizer_clerk_id,organizer_label,is_primary)
      values('${managementActionId}'::uuid,'equipment-concurrency-manager','Concurrency manager',false);
    commit;
  `);

  const hideAction = query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"${visibilityHolder}"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name','${visibilityHolder}',true);
    update public.actions set moderation_visibility='hidden' where id='${visibilityActionId}'::uuid;
    select pg_sleep(1.2);
    commit;
  `);
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${visibilityHolder}' and state='active' and wait_event='PgSleep') then 'VISIBILITY_LOCKED' else 'VISIBILITY_NOT_LOCKED' end`, "VISIBILITY_LOCKED");
  const promiseAfterHide = query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"${visibilityMutation}"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name','${visibilityMutation}',true);
    select public.set_action_equipment_commitment('${visibilityActionId}'::uuid,'${visibilityNeedId}'::uuid,'equipment-volunteer-race',1);
    commit;
  `).then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${visibilityMutation}' and wait_event_type='Lock') then 'VISIBILITY_MUTATION_WAITING' else 'VISIBILITY_MUTATION_NOT_WAITING' end`, "VISIBILITY_MUTATION_WAITING");
  await hideAction;
  await deniedAfterLock(promiseAfterHide, "a promise must be denied when the action is hidden before the locked mutation proceeds");
  const hiddenRows = await query(`select count(*) from public.action_equipment_commitments where action_id='${visibilityActionId}'::uuid and cancelled_at is null and quantity>0`);
  assert.equal(hiddenRows.stdout.trim(), "0", "denied post-revocation promise must not persist");

  const revokeOrganizer = query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"${managerHolder}"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name','${managerHolder}',true);
    delete from public.action_organizers where action_id='${managementActionId}'::uuid and organizer_clerk_id='equipment-concurrency-manager';
    select pg_sleep(1.2);
    commit;
  `);
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${managerHolder}' and state='active' and wait_event='PgSleep') then 'MANAGER_LOCKED' else 'MANAGER_NOT_LOCKED' end`, "MANAGER_LOCKED");
  const receiptAfterRevoke = query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"${visibilityMutation}"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name','${managerMutation}',true);
    select public.set_action_equipment_received('${managementActionId}'::uuid,'${managementNeedId}'::uuid,1,1,'equipment-concurrency-manager');
    commit;
  `).then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${managerMutation}' and wait_event_type='Lock') then 'MANAGER_MUTATION_WAITING' else 'MANAGER_MUTATION_NOT_WAITING' end`, "MANAGER_MUTATION_WAITING");
  await revokeOrganizer;
  await deniedAfterLock(receiptAfterRevoke, "receipt must be denied when organizer rights are revoked before the locked mutation proceeds");
  const unchangedReceipt = await query(`select received_quantity from public.action_equipment_needs where action_id='${managementActionId}'::uuid and id='${managementNeedId}'::uuid`);
  assert.equal(unchangedReceipt.stdout.trim(), "0", "denied post-revocation receipt must not persist");

  console.log("Equipment authorization two-session publication and manager-revocation races passed.");
} finally {
  await query(cleanup);
}
