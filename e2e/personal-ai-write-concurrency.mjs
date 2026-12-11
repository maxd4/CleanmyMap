import assert from "node:assert/strict";
import { resolveLocalEphemeralDbUrl, runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const owner = "personal-ai-concurrency-proof";
const barrierKey = 918273646701;
const firstPeriod = { start: "2026-11-01T00:00:00Z", end: "2026-11-07T23:59:59Z" };
const overlapPeriod = { start: "2026-11-06T00:00:00Z", end: "2026-11-12T23:59:59Z" };
let currentPhase = "INIT";

function query(sql, timeoutMs = 20_000) {
  return runLocalPsqlQuery(sql, { timeoutMs, errorLabel: "Personal AI write concurrency proof failed" });
}

const cleanup = `begin; set local role postgres; delete from public.personal_ai_declarations where owner_clerk_id = '${owner}'; delete from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}'; commit;`;

function declaration(chatbot, period) {
  return JSON.stringify({
    normalizationVersion: "personal-ai-declaration-v1",
    provider: { CHATGPT: "OPENAI", CLAUDE: "ANTHROPIC", GEMINI: "GOOGLE" }[chatbot] ?? "OTHER",
    source: "MANUAL",
    sourceVersion: null,
    provenance: "USER_DECLARED",
    granularity: "UNKNOWN",
    periodStartUtc: period.start,
    periodEndUtc: period.end,
    modelRaw: null,
    modelCanonical: null,
    operator: null,
    execution: "CLOUD",
    inferenceRegion: null,
    access: "UNKNOWN",
    requestCount: null,
    tokens: { inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputVisible: null, outputReasoning: null, outputTotal: null, reasoningRelation: "UNKNOWN", logicalTotal: null },
    modality: { images: null, audioMinutes: null, videoSeconds: null },
    energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
  });
}

function scenario(chatbot) {
  return JSON.stringify({
    version: "personal-ai-chat-usage-v1",
    sourceKind: "SELF_REPORTED_CHAT_USAGE",
    chatbot,
    chatbotLabel: null,
    accessMode: "FREE",
    frequency: "DAILY",
    exchanges: 2,
    questionCharacters: 50,
    answerCharacters: 100,
    imageUse: null,
    audioUse: null,
  });
}

function saveSql(id, chatbot, period) {
  const idSql = id ? `'${id}'::uuid` : "null";
  return `select id from public.save_personal_ai_declaration_for_owner(
    '${owner}', ${idSql}, '${declaration(chatbot, period)}'::jsonb,
    '${scenario(chatbot)}'::jsonb, '{"physicalTotals":{},"methodologyTrace":{}}'::jsonb, 'test-method', 'test-factor', null
  );`;
}

function serviceSession(sql) {
  return `begin; set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"system"}', true);
    ${sql}
    commit;`;
}

async function concurrentPair(firstSql, secondSql) {
  const first = query(firstSql);
  await query(`do $$ declare v_ready boolean := false; v_attempt integer; begin
    for v_attempt in 1..300 loop
      if pg_try_advisory_lock(${barrierKey}) then
        perform pg_advisory_unlock(${barrierKey});
        perform pg_sleep(0.05);
      else
        v_ready := true; exit;
      end if;
    end loop;
    if not v_ready then raise exception 'Personal AI concurrency barrier timed out'; end if;
  end $$;`, 20_000);
  const second = query(secondSql);
  return Promise.allSettled([first, second]);
}

async function main() {
  currentPhase = "SETUP_CLEANUP";
  await resolveLocalEphemeralDbUrl();
  await query(cleanup);
  currentPhase = "SETUP_INITIAL_SCENARIO";
  const seeded = await query(serviceSession(saveSql(null, "CHATGPT", firstPeriod)));
  const id = seeded.stdout.match(/id\s*\|\s*([0-9a-f-]{36})/i)?.[1];
  assert.ok(id, "initial scenario must be persisted");

  currentPhase = "CONCURRENT_EDIT_CREATE";
  const edit = serviceSession(`select pg_advisory_lock(${barrierKey});
    select pg_advisory_xact_lock(hashtextextended('${owner}', 0));
    select pg_sleep(0.6);
    ${saveSql(id, "CHATGPT", firstPeriod)}
    select pg_advisory_unlock(${barrierKey});`);
  const idempotentCreate = serviceSession(saveSql(null, "CHATGPT", firstPeriod));
  const pair = await concurrentPair(edit, idempotentCreate);
  assert.equal(pair.filter((result) => result.status === "fulfilled").length, 2, "concurrent edit and create must serialize without deadlock");
  currentPhase = "VERIFY_SINGLE_SCENARIO";
  const stable = await query(`select count(*)::int as count from public.personal_ai_declarations where owner_clerk_id = '${owner}' and quick_scenario ->> 'chatbot' = 'CHATGPT';`);
  assert.match(stable.stdout, /count\s*\|\s*1/);

  currentPhase = "CONCURRENT_OVERLAP";
  const winner = serviceSession(`select pg_advisory_lock(${barrierKey});
    select pg_advisory_xact_lock(hashtextextended('${owner}', 0));
    select pg_sleep(0.6);
    ${saveSql(null, "COPILOT", overlapPeriod)}
    select pg_advisory_unlock(${barrierKey});`);
  const competingOverlap = serviceSession(`do $$ begin
    ${saveSql(null, "PERPLEXITY", overlapPeriod).replace("select id from", "perform id from")}
  exception when exclusion_violation then
    raise notice 'PERSONAL_AI_EXPECTED_OVERLAP=23P01';
  end $$;`);
  const overlapResults = await concurrentPair(winner, competingOverlap);
  currentPhase = "CONCURRENT_OVERLAP_SETTLEMENT";
  assert.equal(overlapResults.filter((result) => result.status === "fulfilled").length, 2, "overlap contender must report the expected SQL conflict without deadlock");
  currentPhase = "CONCURRENT_OVERLAP_REJECTION";
  assert.match(overlapResults.map((result) => result.value.stdout + result.value.stderr).join("\n"), /PERSONAL_AI_EXPECTED_OVERLAP=23P01/);

  currentPhase = "CONCURRENT_BUDGET_CAS";
  const budgetWrite = (target) => serviceSession(`select * from public.save_personal_ai_budget_for_owner(
    '${owner}', '2098-02-01', 'TOKENS', null, ${target}, true, 80, 0
  );`);
  const budgetResults = await concurrentPair(budgetWrite(1000), budgetWrite(2000));
  assert.equal(budgetResults.filter((result) => result.status === "fulfilled").length, 1, "only one concurrent create can win the initial budget revision");
  assert.equal(budgetResults.filter((result) => result.status === "rejected").length, 1, "stale concurrent budget create must be rejected");
  assert.match(String(budgetResults.find((result) => result.status === "rejected")?.reason?.message), /40001|revision conflict/i);
  const budgetCount = await query(`select count(*)::int as count, max(revision)::int as revision from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(budgetCount.stdout, /count\s*\|\s*1[\s\S]*revision\s*\|\s*1/);

  currentPhase = "CONCURRENT_REVISION_IDEMPOTENCY";
  const revisionWrite = serviceSession(`select * from public.append_personal_ai_scientific_revision_for_owner(
    '${owner}', '${id}', '30000000-0000-4000-8000-000000000001',
    '{"physicalTotals":{},"methodologyTrace":{}}'::jsonb, 'method-v2', 'factor-v2',
    '{"physicalTotals":{"operationalKgCo2e":1},"methodologyTrace":{"version":"method-v2"}}'::jsonb
  );`);
  const revisionResults = await concurrentPair(revisionWrite, revisionWrite);
  assert.equal(revisionResults.filter((result) => result.status === "fulfilled").length, 2, "concurrent retries of the same scientific revision must both settle successfully");
  const revisionCount = await query(`select count(*)::int as count from public.personal_ai_scientific_revisions where owner_clerk_id = '${owner}' and declaration_id = '${id}' and methodology_version = 'method-v2';`);
  assert.match(revisionCount.stdout, /count\s*\|\s*1/);

  currentPhase = "VERIFY_FINAL_STATE";
  const final = await query(`select count(*)::int as count from public.personal_ai_declarations where owner_clerk_id = '${owner}' and status = 'ACTIVE';`);
  assert.match(final.stdout, /count\s*\|\s*2/);
  await query(cleanup);
  console.log("EXECUTED_DB_CONTRACT: Personal AI owner-scoped scenario writes, budget CAS conflict, append-only revision idempotency and concurrent overlap rejection passed.");
}

main().catch(async (error) => {
  try { await query(cleanup); } catch (cleanupError) { console.error(cleanupError); }
  console.log(`PERSONAL_AI_PHASE=${currentPhase}_${error?.code === "ERR_ASSERTION" ? "ASSERT" : "SQL"}`);
  console.error(error);
  process.exitCode = 1;
});
