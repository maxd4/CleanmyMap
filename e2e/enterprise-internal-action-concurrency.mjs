import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const owner = "internal-concurrency-owner";
const member = "internal-concurrency-member";
const request = "00000000-0000-4000-8000-000000000701";
const entryId = "00000000-0000-4000-8000-000000000702";
const siteId = "00000000-0000-4000-8000-000000000703";
const actionId = "00000000-0000-4000-8000-000000000704";
const organizationIdQuery = "select id from public.organizations where partner_entry_id='test-enterprise-internal-concurrency'";
const joinWriter = "internal-action-join-writer";
const revokeWriter = "internal-action-revoke-writer";
const run = (sql, timeoutMs = 20_000) => runLocalPsqlQuery(sql, { timeoutMs, rawError: true, tuplesOnly: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let currentStage = "fixture-cleanup";

async function runStage(stage, sql, timeoutMs = 20_000) {
  currentStage = stage;
  console.log(`SQL_STAGE: ${stage}`);
  try {
    return await run(sql, timeoutMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = message.match(/(?:SQLSTATE|SQL state)\s*[:=]?\s*([0-9A-Z]{5})/i)?.[1]
      ?? message.match(/ERROR:\s*([0-9A-Z]{5}):/i)?.[1]
      ?? "unknown";
    const databaseMessage = message.match(/ERROR:\s*[0-9A-Z]{5}:\s*([^\r\n]+)/i)?.[1]
      ?.replace(/[^a-zA-Z0-9 _-]/g, "")
      .slice(0, 120);
    const errorCode = databaseMessage?.trim().toLowerCase().replace(/\s+/g, "_").slice(0, 64);
    throw new Error(`PROOF_PHASE=${stage} SQLSTATE=${code}${errorCode ? ` PROOF_ERROR_CODE=${errorCode}` : ""}`);
  }
}

async function waitForActivity(sql, marker, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await run(sql)).stdout.includes(marker)) return;
    await pause(50);
  }
  throw new Error(`Timed out waiting for PostgreSQL activity marker ${marker}`);
}

const serviceClaims = (actor) => `
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"${actor}"}',true);
select set_config('request.jwt.claim.role','service_role',true);
`;

const cleanup = `
begin;
set local role postgres;
select set_config('request.jwt.claims','{"role":"service_role","sub":"${owner}"}',true);
select set_config('request.jwt.claim.role','service_role',true);
delete from public.organization_audit where organization_id=(${organizationIdQuery});
delete from public.action_registrations where action_id='${actionId}'::uuid;
update public.actions set access_mode='public' where id='${actionId}'::uuid;
delete from public.action_organizations where action_id='${actionId}'::uuid;
delete from public.actions where id='${actionId}'::uuid;
delete from public.organization_sites where id='${siteId}'::uuid;
delete from public.organization_memberships where organization_id=(${organizationIdQuery});
delete from public.organizations where partner_entry_id='test-enterprise-internal-concurrency';
delete from public.partner_annuaire_entries where id='test-enterprise-internal-concurrency';
delete from public.partner_onboarding_requests where id='${entryId}';
commit;
`;

try {
  await runStage("fixture-cleanup", cleanup);
  await runStage("fixture-onboarding", `
    begin;
    set local role postgres;
    insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values ('${entryId}','${owner}','Internal concurrency','entreprise','internal-concurrency-ref','Owner','email','owner@example.test','Ephemeral internal concurrency','accepted','accepted');
    insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values ('test-enterprise-internal-concurrency','${entryId}','accepted',now(),'internal-concurrency-admin','{"name":"Internal concurrency"}');
    commit;
  `);
  await runStage("organization-bootstrap", `begin; ${serviceClaims("internal-concurrency-admin")} select public.bootstrap_organization('test-enterprise-internal-concurrency','internal-concurrency-ref','internal-concurrency-admin','${request}'); commit;`);

  const organizationId = (await runStage("organization-lookup", organizationIdQuery)).stdout.trim();
  assert.match(organizationId, /^[0-9a-f-]{36}$/i, "organization fixture must exist");
  const memberRequest = "00000000-0000-4000-8000-000000000705";
  await runStage("membership-invite", `begin; ${serviceClaims(owner)} select public.mutate_organization_membership('${organizationId}'::uuid,'${owner}','invite',null,'${member}','member',null,'${memberRequest}'); commit;`);
  const membershipId = (await runStage("membership-lookup", `select id from public.organization_memberships where organization_id='${organizationId}'::uuid and clerk_user_id='${member}';`)).stdout.trim();
  const acceptRequest = "00000000-0000-4000-8000-000000000706";
  await runStage("membership-accept", `begin; ${serviceClaims(member)} select public.mutate_organization_membership('${organizationId}'::uuid,'${member}','accept','${membershipId}'::uuid,null,null,null,'${acceptRequest}'); commit;`);

  await runStage("internal-action-fixture", `
    begin;
    set local role postgres;
    select set_config('request.jwt.claims','{"role":"service_role","sub":"${owner}"}',true);
    select set_config('request.jwt.claim.role','service_role',true);
    insert into public.organization_sites(id,organization_id,name) values ('${siteId}'::uuid,'${organizationId}'::uuid,'Concurrency site');
    insert into public.actions(id,created_by_clerk_id,actor_name,action_date,location_label,status,published_at,notes,type,action_phase,access_mode,moderation_visibility,organizer_type,organizer_id,organizer_name)
    values ('${actionId}'::uuid,'${owner}','Owner',current_date+10,'Internal race','approved',now(),'{}','action','pre_action','internal','visible','company','internal-concurrency-ref','Internal concurrency');
    insert into public.action_organizations(action_id,organization_id,site_id,linked_by_clerk_id)
    values ('${actionId}'::uuid,'${organizationId}'::uuid,'${siteId}'::uuid,'${owner}');
    commit;
  `);

  const join = runStage("member-join", `
    begin;
    ${serviceClaims(member)}
    select set_config('application_name','${joinWriter}',true);
    select * from public.mutate_internal_action_registration('${actionId}'::uuid,'${organizationId}'::uuid,'${member}','join','pending','group_form');
    select pg_sleep(1.5);
    commit;
  `);
  currentStage = "join-and-lock-observation";
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${joinWriter}' and wait_event='PgSleep') then 'JOIN_HOLDS_ORG_LOCK' else 'JOIN_NOT_READY' end;`, "JOIN_HOLDS_ORG_LOCK");

  const revokeRequest = "00000000-0000-4000-8000-000000000707";
  const revoke = runStage("member-revocation", `
    begin;
    ${serviceClaims(owner)}
    select set_config('application_name','${revokeWriter}',true);
    select public.mutate_organization_membership('${organizationId}'::uuid,'${owner}','revoke','${membershipId}'::uuid,null,null,null,'${revokeRequest}');
    commit;
  `);
  currentStage = "revocation-lock-observation";
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${revokeWriter}' and wait_event_type='Lock') then 'REVOCATION_WAITS_FOR_JOIN' else 'REVOCATION_NOT_WAITING' end;`, "REVOCATION_WAITS_FOR_JOIN");
  await Promise.all([join, revoke]);

  const persisted = await runStage("race-result-check", `select (select state from public.organization_memberships where id='${membershipId}'::uuid) || ':' || (select registration_status from public.action_registrations where action_id='${actionId}'::uuid and user_id='${member}');`);
  assert.equal(persisted.stdout.trim(), "revoked:pending", "join holding the organization lock commits before the waiting revocation, leaving an auditable historical registration");
  let rejoinDenied = false;
  try {
    await runStage("post-revocation-rejoin", `begin; ${serviceClaims(member)} select * from public.mutate_internal_action_registration('${actionId}'::uuid,'${organizationId}'::uuid,'${member}','join','pending','group_form'); commit;`);
  } catch (error) {
    rejoinDenied = /42501|scope unavailable|organization unavailable/i.test(String(error));
  }
  assert.equal(rejoinDenied, true, "revoked membership cannot enter the internal collection after the race");
  console.log("EXECUTED_DB_CONTRACT: Internal Action join and organization membership revocation serialize across two PostgreSQL sessions.");
} finally {
  await runStage("fixture-cleanup", cleanup);
}
