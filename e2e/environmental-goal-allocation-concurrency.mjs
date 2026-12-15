import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const org = "33333333-3333-4333-8333-333333333821";
const action = "33333333-3333-4333-8333-333333333822";
const participant = "33333333-3333-4333-8333-333333333823";
const actor = "environmental-goal-proof";
const run = sql => runLocalPsqlQuery(`\\set QUIET 1
set request.jwt.claim.role = 'service_role';
set request.jwt.claims = '{"role":"service_role","sub":"${actor}"}';
\\set QUIET 0
${sql}`, { timeoutMs: 15000, rawError: true, tuplesOnly: true });
const cleanup = `begin;
  delete from public.environmental_goal_events where goal_id in (select id from public.environmental_goals where organization_id='${org}');
  delete from public.environmental_goal_allocations where goal_id in (select id from public.environmental_goals where organization_id='${org}');
  delete from public.environmental_goal_versions where goal_id in (select id from public.environmental_goals where organization_id='${org}');
  delete from public.environmental_goals where organization_id='${org}';
  delete from public.environmental_goal_sources where owner_kind='organization' and owner_key='${org}';
  delete from public.organization_environmental_report_versions where report_id in (select id from public.organization_environmental_reports where organization_id='${org}');
  delete from public.organization_environmental_reports where organization_id='${org}';
  delete from public.actions where id='${action}';
  delete from public.organization_memberships where organization_id='${org}';
  delete from public.organizations where id='${org}';
  delete from public.partner_annuaire_entries where id='goal-concurrency-entry';
  delete from public.partner_onboarding_requests where id='33333333-3333-4333-8333-333333333824';
  commit;`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(name, condition) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    const r = await run(`select exists(select 1 from pg_stat_activity where application_name='${name}' and ${condition});`);
    if (r.stdout.trim() === "t") return;
    await pause(50);
  }
  throw Error("Timed out waiting for allocation lock");
}
try {
  await run(cleanup);
  await run(`begin;
    select set_config('cleanmymap.action_creation_provenance','real',true);
    insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
      values('33333333-3333-4333-8333-333333333824','${actor}','Goal proof','association','goal-proof','Contact','email','test@example.test','Test','accepted','accepted');
    insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
      values('goal-concurrency-entry','33333333-3333-4333-8333-333333333824','accepted',now(),'reviewer','{"name":"Goal proof","organizerDirectoryId":"goal-concurrency-ref"}');
    insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id) values('${org}','goal-concurrency-entry','goal-concurrency-ref','reviewer');
    insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state) values('${org}','${actor}','owner','active');
    insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_id,organizer_name,volunteers_count,data_provenance)
      values('${action}','${actor}',current_date+1,'Goal proof','pending','pre_action','association','goal-concurrency-ref','Goal proof',0,'real');
    update public.actions set preparation_data='{"organizationalRelations":{"collectionContributorKeys":["00000000-0000-4000-8000-000000000001"]}}' where id='${action}';
    update public.actions set status='approved',action_phase='post_action_complete',event_start_at=now()-interval '1 day',
      published_at=now()-interval '1 day',waste_kg=100 where id='${action}';
    insert into public.action_participants(id,action_id,user_id,participation_status,participation_source,collection_status)
      values('${participant}','${action}','${actor}','confirmed','post_action_claim','collected');
    do $do$ declare r uuid; f text; begin
      r:=public.write_organization_environmental_report('${org}','${actor}',null,'Proof','cleanmymap_2027',false,null);
      f:=public.read_environmental_goal_source('organization','${org}','${actor}','report',r,1)->>'fingerprint';
      perform public.adopt_environmental_goal('organization','${org}','${actor}',gen_random_uuid(),null,null,'Proof goal',
        '{"wasteKg":100000000,"butts":0,"personHours":null,"carbonKg":1}','{"collection":"fixture"}',
        jsonb_build_object('kind','report','id',r,'version',1,'fingerprint',f),'Proof');
    end $do$; commit;`);
  const command = request => `select public.sync_environmental_goal_balance('organization','${org}','${actor}',
    jsonb_build_array(jsonb_build_object('actionId','${action}','revision',private.collection_distribution_source('${action}')->>'revision',
      'decisions',jsonb_build_object('${participant}',0),'wasteKg',100000000,'butts',null)),
    jsonb_build_object('operation','allocate','goalId',(select id from public.environmental_goals where organization_id='${org}'),
      'metric','wasteKg','quantity',70000000,'requestId','${request}','reason','Proof'));`;
  const first = run(`begin; select set_config('application_name','goal-proof-a',true);
    ${command("33333333-3333-4333-8333-333333333825")} select pg_sleep(1.5); commit;`);
  await waitFor("goal-proof-a", "wait_event='PgSleep'");
  const second = run(`begin; select set_config('application_name','goal-proof-b',true);
    ${command("33333333-3333-4333-8333-333333333826")} commit;`).then(() => null, error => error);
  await waitFor("goal-proof-b", "wait_event_type='Lock'");
  await first;
  const error = await second;
  assert.ok(error);
  assert.match(`${error.message ?? ""}\n${error.stderr ?? ""}\n${error.stdout ?? ""}`, /PT409.*balance_conflict/i);
  const final = await run(`select sum(a.quantity) from public.environmental_goal_allocations a
    join public.environmental_goals g on g.id=a.goal_id where g.organization_id='${org}';`);
  assert.equal(final.stdout.trim(), "70000000");
  console.log("Environmental goal allocation concurrent balance conservation passed.");
} finally {
  await run(cleanup);
}
