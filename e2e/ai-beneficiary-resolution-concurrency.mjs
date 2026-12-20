import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

// PostgreSQL-only proof, executed by the ephemeral SQL proof lane.
const actor = "ai-resolution-race";
const org = "33333333-3333-4333-8333-333333333831";
const declaration = "33333333-3333-4333-8333-333333333832";
const revoked = "33333333-3333-4333-8333-333333333833";
const request = "33333333-3333-4333-8333-333333333834";
const run = sql => runLocalPsqlQuery(sql, { timeoutMs: 20000, rawError: true, tuplesOnly: true });
const cleanup = `begin;
  delete from public.personal_ai_owner_resolution_audit where declaration_id in ('${declaration}','${revoked}');
  delete from public.personal_ai_declarations where id in ('${declaration}','${revoked}');
  delete from public.organization_memberships where organization_id='${org}';
  delete from public.organizations where id='${org}';
  delete from public.partner_annuaire_entries where id='ai-resolution-race-entry';
  delete from public.partner_onboarding_requests where id='${request}';
  commit;`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(name, condition) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const result = await run(`select exists(select 1 from pg_stat_activity where application_name='${name}' and ${condition});`);
    if (result.stdout.trim() === "t") return;
    await pause(50);
  }
  throw Error("Timed out waiting for the PostgreSQL resolution lock");
}
function expectedError(error, code, message) {
  assert.ok(error, "the competing operation must fail");
  assert.match(`${error.message ?? ""}\n${error.stderr ?? ""}\n${error.stdout ?? ""}`, new RegExp(`${code}.*${message}`, "i"));
}
const attempt = sql => run(sql).then(() => null, error => error);
try {
  await run(cleanup);
  const base = {
    normalizationVersion: "personal-ai-declaration-v1", provider: "MANUAL", source: "MANUAL",
    sourceVersion: null, provenance: "USER_DECLARED", granularity: "UNKNOWN",
    modelRaw: null, modelCanonical: null, operator: null, execution: "CLOUD",
    inferenceRegion: null, access: "API", requestCount: null,
    tokens: { inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputVisible: null,
      outputReasoning: null, outputTotal: null, reasoningRelation: "UNKNOWN", logicalTotal: null },
    modality: { images: null, audioMinutes: null, videoSeconds: null },
    energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
  };
  const fixture = (start, end) => JSON.stringify({ ...base, periodStartUtc: start, periodEndUtc: end });
  await run(`begin;
    insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
      values('${request}','${actor}','Resolution proof','association','ai-resolution-race','Contact','email','test@example.test','Test','accepted','accepted');
    insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
      values('ai-resolution-race-entry','${request}','accepted',now(),'reviewer','{"name":"Resolution proof","organizerDirectoryId":"ai-resolution-race-ref"}');
    insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id)
      values('${org}','ai-resolution-race-entry','ai-resolution-race-ref','reviewer');
    insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
      values('${org}','${actor}','owner','active');
    insert into public.personal_ai_declarations(id,owner_clerk_id,status,personal_visibility,methodology_version,factor_version,period_start_utc,period_end_utc,declaration,snapshot)
      values
      ('${declaration}','${actor}','ACTIVE',true,'v1','f1','2026-01-01','2026-02-01',
        '${fixture("2026-01-01T00:00:00.000Z", "2026-02-01T00:00:00.000Z")}', '{"physicalTotals":{},"methodologyTrace":{}}'),
      ('${revoked}','${actor}','ACTIVE',true,'v1','f1','2026-02-01','2026-03-01',
        '${fixture("2026-02-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z")}', '{"physicalTotals":{},"methodologyTrace":{}}');
    insert into public.personal_ai_organization_links(declaration_id,organization_id,linked_by_clerk_id)
      values('${declaration}','${org}','${actor}'),('${revoked}','${org}','${actor}');
    commit;`);
  const first = run(`begin; select set_config('application_name','ai-resolve-first',true);
    select public.resolve_legacy_personal_ai_owner('${actor}','${declaration}','${org}','Organization');
    select pg_sleep(2); commit;`);
  await waitFor("ai-resolve-first", "wait_event='PgSleep'");
  const second = attempt(`begin; select set_config('application_name','ai-resolve-second',true);
    select public.resolve_legacy_personal_ai_owner('${actor}','${declaration}',null,'Personal'); commit;`);
  await waitFor("ai-resolve-second", "wait_event_type='Lock'");
  await first;
  expectedError(await second, "PT409", "already_resolved");
  const revocation = run(`begin; select set_config('application_name','ai-revoke-first',true);
    update public.organization_memberships set state='revoked' where organization_id='${org}' and clerk_user_id='${actor}';
    select pg_sleep(2); commit;`);
  await waitFor("ai-revoke-first", "wait_event='PgSleep'");
  const resolution = attempt(`begin; select set_config('application_name','ai-resolve-revoked',true);
    select public.resolve_legacy_personal_ai_owner('${actor}','${revoked}','${org}','Revoked'); commit;`);
  await waitFor("ai-resolve-revoked", "wait_event_type='Lock'");
  await revocation;
  expectedError(await resolution, "42501", "organization_forbidden");
  const result = await run(`select
    (select count(*) from public.personal_ai_owner_resolution_audit where declaration_id='${declaration}') || ':' ||
    (select count(*) from public.personal_ai_owner_resolution_audit where declaration_id='${revoked}') || ':' ||
    (select personal_visibility::text from public.personal_ai_declarations where id='${declaration}') || ':' ||
    (select personal_visibility::text from public.personal_ai_declarations where id='${revoked}');`);
  assert.equal(result.stdout.trim(), "1:0:false:true");
  // A former member can withdraw their own source. Concurrent identical
  // requests serialize and produce one audit entry.
  const move = `select public.reassign_personal_ai_beneficiary('${actor}','${declaration}','${org}',null,'Withdraw');`;
  const withdrawal = run(`begin; select set_config('application_name','ai-move-first',true);
    ${move} select pg_sleep(2); commit;`);
  await waitFor("ai-move-first", "wait_event='PgSleep'");
  const replay = run(`begin; select set_config('application_name','ai-move-second',true); ${move} commit;`);
  await waitFor("ai-move-second", "wait_event_type='Lock'");
  await withdrawal;
  assert.match((await replay).stdout, /f/);
  const final = await run(`select (select count(*) from public.personal_ai_owner_resolution_audit where declaration_id='${declaration}')
    || ':' || (select personal_visibility from public.personal_ai_declarations where id='${declaration}')
    || ':' || (select count(*) from public.personal_ai_organization_links where declaration_id='${declaration}');`);
  assert.equal(final.stdout.trim(), "2:true:0");
  console.log("AI beneficiary resolution PostgreSQL serialization and revocation passed.");
} finally {
  await run(cleanup);
}
