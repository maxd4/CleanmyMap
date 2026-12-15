import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const action = "33333333-3333-4333-8333-333333333811";
const participant = "33333333-3333-4333-8333-333333333812";
const actor = "collection-distribution-proof";
const run = sql => runLocalPsqlQuery(`\\set QUIET 1
set request.jwt.claim.role = 'service_role';
set request.jwt.claims = '{"role":"service_role","sub":"collection-distribution-proof"}';
\\set QUIET 0
${sql}`, { timeoutMs: 15000, rawError: true, tuplesOnly: true });
const cleanup = `delete from public.actions where id='${action}' and created_by_clerk_id='${actor}';`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(name, condition) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    const result = await run(`select exists(select 1 from pg_stat_activity where application_name='${name}' and ${condition});`);
    if (result.stdout.trim() === "t") return;
    await pause(50);
  }
  throw new Error("Timed out waiting for collection distribution lock");
}
try {
  await run(cleanup);
  await run(`begin;
    select set_config('cleanmymap.action_creation_provenance','real',true);
    select set_config('request.jwt.claims','{"role":"service_role","sub":"collection-distribution-proof"}',true);
    select set_config('request.jwt.claim.role','service_role',true);
    insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,data_provenance)
      values('${action}','${actor}',current_date+1,'Distribution proof','pending','pre_action','real');
    update public.actions set status='approved',action_phase='post_action_complete',event_start_at=now()-interval '1 day',
      published_at=now()-interval '1 day',waste_kg=10 where id='${action}';
    insert into public.action_participants(id,action_id,user_id,participation_status,participation_source,collection_status)
      values('${participant}','${action}','${actor}','confirmed','post_action_claim','collected');
    commit;`);
  const revision = (await run(`select private.collection_distribution_source('${action}')->>'revision';`)).stdout.trim();
  assert.match(revision, /^[a-f0-9]{32}$/);
  const command = (request, decision) => `select public.set_collection_part_decision('${action}','${actor}','${participant}','${request}','${revision}',0,'${decision}',null,null);`;
  const first = run(`begin; select set_config('application_name','distribution-proof-a',true);
    ${command("33333333-3333-4333-8333-333333333813", "personal")}
    select pg_sleep(1.5); commit;`);
  await waitFor("distribution-proof-a", "wait_event='PgSleep'");
  const second = run(`begin; select set_config('application_name','distribution-proof-b',true);
    ${command("33333333-3333-4333-8333-333333333814", "collective")} commit;`)
    .then(() => null, error => error);
  await waitFor("distribution-proof-b", "wait_event_type='Lock'");
  await first;
  const failure = await second;
  assert.ok(failure, "stale decision must fail");
  assert.match(`${failure.message ?? ""}\n${failure.stderr ?? ""}\n${failure.stdout ?? ""}`, /PT409.*revision_conflict/i);
  const final = await run(`select count(*)::text||':'||min(decision) from public.action_collection_part_decisions where participant_id='${participant}';`);
  assert.equal(final.stdout.trim(), "1:personal");
  console.log("Collection distribution two-session revision conflict and conservation passed.");
} finally {
  await run(cleanup);
}