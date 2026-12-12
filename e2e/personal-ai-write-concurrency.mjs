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

function advisoryLockExists(key, granted = true) {
  return `exists (select 1 from pg_locks where locktype = 'advisory' and mode = 'ExclusiveLock'
    and granted = ${granted ? "true" : "false"} and pid <> pg_backend_pid()
    and classid = ((${key}::bigint >> 32) & 4294967295)::oid
    and objid = (${key}::bigint & 4294967295)::oid and objsubid = 1)`;
}

function addConcurrencyBarrier(sql, sessionKey, peerKey, acknowledgementKey, peerAcknowledgementKey) {
  return sql.replace("begin; set local role service_role;", `begin;
    select pg_advisory_lock(${sessionKey});
    do $$ declare v_peer_ready boolean := false; v_attempt integer; begin
      for v_attempt in 1..3000 loop
        select ${advisoryLockExists(peerKey)} into v_peer_ready;
        if v_peer_ready then exit; end if;
        if v_attempt = 3000 then raise exception 'Personal AI concurrency barrier timed out'; end if;
        perform pg_sleep(0.01);
      end loop;
      end; $$;
    select pg_advisory_lock(${acknowledgementKey});
    do $$ declare v_peer_acknowledged boolean := false; v_attempt integer; begin
      for v_attempt in 1..3000 loop
        select ${advisoryLockExists(peerAcknowledgementKey)} into v_peer_acknowledged;
        if v_peer_acknowledged then exit; end if;
        if v_attempt = 3000 then raise exception 'Personal AI concurrency barrier acknowledgement timed out'; end if;
        perform pg_sleep(0.01);
      end loop;
      end; $$;
    select pg_advisory_unlock(${sessionKey});
    select pg_advisory_unlock(${acknowledgementKey});
    set local role service_role;`);
}

async function concurrentPair(firstSql, secondSql) {
  const firstKey = barrierKey;
  const secondKey = barrierKey + 1;
  const firstAck = barrierKey + 2;
  const secondAck = barrierKey + 3;
  const first = query(addConcurrencyBarrier(firstSql, firstKey, secondKey, firstAck, secondAck));
  const second = query(addConcurrencyBarrier(secondSql, secondKey, firstKey, secondAck, firstAck));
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
  const edit = serviceSession(`${saveSql(id, "CHATGPT", firstPeriod)}`);
  const idempotentCreate = serviceSession(saveSql(null, "CHATGPT", firstPeriod));
  const pair = await concurrentPair(edit, idempotentCreate);
  const pairFailures = pair.filter((result) => result.status === "rejected");
  if (pairFailures.length) {
    const codes = pairFailures.map((result) => {
      const code = result.reason && typeof result.reason === "object" && "code" in result.reason ? result.reason.code : null;
      const message = result.reason instanceof Error ? result.reason.message : "";
      const sqlState = message.match(/(?:SQLSTATE|ERROR):?\s*([0-9A-Z]{5})/i)?.[1];
      const value = typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : sqlState;
      return typeof value === "string" && /^[0-9A-Z]{5}$/.test(value) ? value.toLowerCase() : "unknown";
    });
    console.error(`PERSONAL_AI_PAIR_FAILURE_CODES=${codes.join(",")}`);
    currentPhase = `CONCURRENT_EDIT_CREATE_FAILURE_${codes.join("_").toUpperCase()}`;
  }
  assert.equal(pair.filter((result) => result.status === "fulfilled").length, 2,
    `concurrent edit and create must serialize without deadlock (failure codes: ${pairFailures.length ? "recorded above" : "none"})`);
  currentPhase = "VERIFY_SINGLE_SCENARIO";
  const stable = await query(`select count(*)::int as count from public.personal_ai_declarations where owner_clerk_id = '${owner}' and quick_scenario ->> 'chatbot' = 'CHATGPT';`);
  assert.match(stable.stdout, /count\s*\|\s*1/);

  currentPhase = "CONCURRENT_OVERLAP";
  const winner = serviceSession(`${saveSql(null, "COPILOT", overlapPeriod)}`);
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
  const budgetWrite = (target, expectedRevision = 0) => serviceSession(`select revision, target from public.save_personal_ai_budget_for_owner(
    '${owner}', '2098-02-01', 'TOKENS', null, ${target}, true, 80, ${expectedRevision}
  );`);
  const budgetResults = await concurrentPair(budgetWrite(1000), budgetWrite(2000));
  assert.equal(budgetResults.filter((result) => result.status === "fulfilled").length, 1, "only one concurrent create can win the initial budget revision");
  assert.equal(budgetResults.filter((result) => result.status === "rejected").length, 1, "stale concurrent budget create must be rejected");
  assert.match(String(budgetResults.find((result) => result.status === "rejected")?.reason?.message), /40001|revision conflict/i);
  const budgetCount = await query(`select count(*)::int as count, max(revision)::int as revision from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(budgetCount.stdout, /count\s*\|\s*1[\s\S]*revision\s*\|\s*1/);

  currentPhase = "CONCURRENT_BUDGET_UPDATE_CAS";
  const updateResults = await concurrentPair(budgetWrite(3000, 1), budgetWrite(4000, 1));
  assert.equal(updateResults.filter((result) => result.status === "fulfilled").length, 1, "only one update can win a shared budget revision");
  assert.equal(updateResults.filter((result) => result.status === "rejected").length, 1, "stale concurrent budget update must be rejected");
  const updatedBudget = await query(`select revision, target from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(updatedBudget.stdout, /revision\s*\|\s*2/);

  currentPhase = "STALE_BUDGET_DELETE";
  await assert.rejects(query(budgetWrite(null, 1)), /40001|revision conflict/i);
  const stillPresent = await query(`select count(*)::int as count from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS' and target is not null;`);
  assert.match(stillPresent.stdout, /count\s*\|\s*1/);

  currentPhase = "BUDGET_DELETE_RECREATE_CAS";
  const removed = await query(budgetWrite(null, 2));
  assert.match(removed.stdout, /target\s*\|\s*<NULL>/i);
  const repeatedRemoval = await query(budgetWrite(null, 3));
  assert.match(repeatedRemoval.stdout, /revision\s*\|\s*3/);
  const recreated = await query(budgetWrite(1000, 3));
  assert.match(recreated.stdout, /revision\s*\|\s*4/);
  await assert.rejects(query(budgetWrite(9000, 2)), /40001|revision conflict/i);
  const preservedRecreation = await query(`select revision::text || ':' || target::text as cas_state from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(preservedRecreation.stdout, /4:1000/);

  currentPhase = "CONCURRENT_REVISION_IDEMPOTENCY";
  const revisionWrite = (snapshot) => serviceSession(`select * from public.append_personal_ai_scientific_revision_for_owner(
    '${owner}', '${id}', '30000000-0000-4000-8000-000000000001',
    '{"physicalTotals":{},"methodologyTrace":{}}'::jsonb, 'method-v2', 'factor-v2',
    '${JSON.stringify(snapshot)}'::jsonb
  );`);
  const firstRevisionSnapshot = { physicalTotals: { operationalKgCo2e: 1 }, methodologyTrace: { version: "method-v2" }, generatedAt: "2098-01-01T00:00:00.000Z" };
  const revisionResults = await concurrentPair(revisionWrite(firstRevisionSnapshot), revisionWrite(firstRevisionSnapshot));
  assert.equal(revisionResults.filter((result) => result.status === "fulfilled").length, 2, "concurrent retries of the same scientific revision must both settle successfully");
  const originalRevisionId = revisionResults.find((result) => result.status === "fulfilled")?.value.stdout.match(/id\s*\|\s*([0-9a-f-]{36})/i)?.[1];
  assert.ok(originalRevisionId, "the idempotent scientific revision must expose its stable identity");
  const timestampRetry = await query(revisionWrite({ ...firstRevisionSnapshot, generatedAt: "2098-01-02T00:00:00.000Z" }));
  assert.match(timestampRetry.stdout, new RegExp(`id\\s*\\|\\s*${originalRevisionId}`, "i"));
  await assert.rejects(query(revisionWrite({ ...firstRevisionSnapshot, physicalTotals: { operationalKgCo2e: 2 } })), /40001|revision idempotency conflict/i);
  const revisionCount = await query(`select count(*)::int as count from public.personal_ai_scientific_revisions where owner_clerk_id = '${owner}' and declaration_id = '${id}' and methodology_version = 'method-v2';`);
  assert.match(revisionCount.stdout, /count\s*\|\s*1/);

  currentPhase = "VERIFY_FINAL_STATE";
  const final = await query(`select count(*)::int as count from public.personal_ai_declarations where owner_clerk_id = '${owner}' and status = 'ACTIVE';`);
  assert.match(final.stdout, /count\s*\|\s*2/);
  await query(cleanup);
  console.log("EXECUTED_DB_CONTRACT: Personal AI owner-scoped scenario writes, concurrent budget create/update CAS, stale delete, idempotent deletion, delete/recreate stale CAS, append-only revision idempotency and concurrent overlap rejection passed.");
}

main().catch(async (error) => {
  try { await query(cleanup); } catch (cleanupError) { console.error(cleanupError); }
  console.log(`PERSONAL_AI_PHASE=${currentPhase}_${error?.code === "ERR_ASSERTION" ? "ASSERT" : "SQL"}`);
  console.error(error);
  process.exitCode = 1;
});
