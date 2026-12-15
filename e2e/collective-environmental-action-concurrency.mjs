import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";
import { addConcurrencyBarrier, concurrencyCoordinatorSql, extractSqlState } from "./personal-ai-write-concurrency.mjs";

// This runner only accepts the ephemeral database enforced by runLocalPsqlQuery.
const key = 918273646709;
const report = "00000000-0000-4000-8000-000000000831";
const request = "00000000-0000-4000-8000-000000000832";
const query = sql => runLocalPsqlQuery(sql, { timeoutMs: 20000, rawError: true });
let phase = "fixture";
const session = sql => `begin; set local role service_role;
  select set_config('request.jwt.claims','{"role":"service_role","sub":"system"}',true);
  select set_config('request.jwt.claim.role','service_role',true);
  ${sql} commit;`;
const action = (requestId = request) => `select action_id,replayed from public.create_action_with_relations(
  jsonb_build_object('created_by_clerk_id','eng-concurrent','client_request_id','${requestId}',
    'action_date',current_date+10,'location_label','Concurrency fixture','action_phase','pre_action',
    'duration_minutes',0,'volunteers_count',1,
    'access_mode','public'),
  '[]','[]','eng-concurrent','${requestId}','same-fingerprint',false);`;

async function concurrent(first, second) {
  const coordinator = query(concurrencyCoordinatorSql(key));
  let ready = false;
  for (let attempt = 0; attempt < 300; attempt++) {
    const state = await query(`select exists(select 1 from pg_locks where locktype='advisory'
      and mode='ExclusiveLock' and granted and classid=((${key}::bigint >> 32) & 4294967295)::oid
      and objid=(${key}::bigint & 4294967295)::oid and objsubid=1) as ready;`);
    if (/ready\s*\|\s*t/i.test(state.stdout)) { ready = true; break; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(ready, "coordinator did not acquire its lock");
  const workers = await Promise.allSettled([
    query(addConcurrencyBarrier(session(first), key)),
    query(addConcurrencyBarrier(session(second), key)),
  ]);
  await coordinator;
  return workers;
}

async function main() {
  await query(`begin;
    insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values('00000000-0000-4000-8000-000000000833','eng-concurrent-owner','Concurrency association','association','eng-concurrent','Contact','email','test@example.test','Test','accepted','accepted');
    insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values('eng-concurrent-entry','00000000-0000-4000-8000-000000000833','accepted',now(),'reviewer','{}');
    select public.bootstrap_organization('eng-concurrent-entry','eng-concurrent','reviewer','00000000-0000-4000-8000-000000000834');
    insert into public.organization_environmental_reports(id,organization_id,title,contributions_open)
    select '${report}',id,'Concurrency report',true from public.organizations where partner_entry_id='eng-concurrent-entry';
    insert into public.organization_environmental_report_versions(report_id,version,source,public_eligible,aggregate,created_by)
    values('${report}',1,'cleanmymap_2027',true,public.cleanmymap_2027_environmental_scenario(),'eng-concurrent-owner');
    update public.organization_environmental_reports set published_version=1 where id='${report}';
    select public.set_environmental_engagement('${report}','eng-concurrent',true);
    commit;`);
  phase = "concurrent_create";
  const workers = await concurrent(action(), action());
  if (workers.some(x => x.status === "rejected")) throw workers.find(x => x.status === "rejected").reason;
  assert.equal(workers.filter(x => x.status === "fulfilled").length, 2, "both identical requests must settle");
  const state = await query(`select count(*)::int as links from public.environmental_report_action_links where report_id='${report}';`);
  assert.match(state.stdout, /links\s*\|\s*0/i, "new actions never directly credit a report");
  const actions = await query(`select count(*)::int as actions from public.actions
    where created_by_clerk_id='eng-concurrent' and client_request_id='${request}';`);
  assert.match(actions.stdout, /actions\s*\|\s*1/i);
  // Seed a pre-migration historical link to exercise consent revocation.
  await query(`begin;
    alter table public.environmental_report_action_links disable trigger reject_new_collective_environmental_credit;
    insert into public.environmental_report_action_links(action_id,report_id,actor,publish_aggregate)
    select id,'${report}','eng-concurrent',true from public.actions where created_by_clerk_id='eng-concurrent' and client_request_id='${request}';
    alter table public.environmental_report_action_links enable trigger reject_new_collective_environmental_credit;
    commit;`);
  phase = "concurrent_revocation";
  const race = await concurrent(action("00000000-0000-4000-8000-000000000835"),
    `select public.set_environmental_engagement('${report}','eng-concurrent',false);`);
  phase = "revocation_worker";
  if (race[1].status === "rejected") throw race[1].reason;
  assert.equal(race[1].status, "fulfilled", "revocation must succeed");
  phase = "creation_worker";
  if (race[0].status === "rejected" && extractSqlState(race[0].reason) !== "42501") throw race[0].reason;
  phase = "consent_verification";
  const consent = await query(`select count(*)::int as consent from public.environmental_report_action_links
    where report_id='${report}' and publish_aggregate;`);
  assert.match(consent.stdout, /consent\s*\|\s*0/i);
  const revoked = await query(`select count(*)::int as visible from public.environmental_report_contribution_ids(array['${report}'::uuid],true);`);
  assert.match(revoked.stdout, /visible\s*\|\s*0/i);
  console.log("EXECUTED_DB_CONTRACT: Collective environmental action two-session idempotency and consent revocation passed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    const column = String(error?.message ?? "").match(/null value in column "([a-z_]{1,60})"/i)?.[1];
    console.error(`PROOF_PHASE=${phase}${column ? "." + column : ""} SQLSTATE=${extractSqlState(error) ?? "unknown"}`);
    process.exitCode = 1;
  });
}
