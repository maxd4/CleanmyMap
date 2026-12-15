import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolveLocalEphemeralDbUrl, runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const owner = "personal-ai-concurrency-proof";
const barrierKey = 918273646701;
const queryTimeoutMs = 20_000;
const barrierPollIntervalMs = 10;
const barrierMaxWaitMs = 15_000;
const barrierMaxAttempts = Math.floor(barrierMaxWaitMs / barrierPollIntervalMs);
const firstPeriod = { start: "2026-11-01T00:00:00Z", end: "2026-11-07T23:59:59Z" };
const overlapPeriod = { start: "2026-11-06T00:00:00Z", end: "2026-11-12T23:59:59Z" };
let currentPhase = "INIT";

function query(sql, timeoutMs = queryTimeoutMs) {
  return runLocalPsqlQuery(sql, { timeoutMs, errorLabel: "Personal AI write concurrency proof failed" }).catch((error) => {
    const sqlState = extractSqlState(error);
    const detail = redactSqlDiagnostic(error);
    const safeError = new Error(detail || "PostgreSQL command failed");
    safeError.sqlState = sqlState;
    safeError.cause = undefined;
    throw safeError;
  });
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

export function extractSqlState(error) {
  const candidates = [error?.sqlState, error?.code, error?.message, error?.stderr];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const match = candidate.match(/\bSQLSTATE\s*[:=]?\s*([0-9A-Z]{5})\b/i)
      ?? candidate.match(/\b(?:ERROR|FATAL|PANIC):\s*([0-9A-Z]{5}):/i)
      ?? (/^[0-9A-Z]{5}$/i.test(candidate) ? [candidate, candidate] : null);
    if (match) return match[1].toUpperCase();
  }
  return null;
}

function advisoryLockExists(key, mode, granted) {
  return `exists (select 1 from pg_locks where locktype = 'advisory' and mode = '${mode}'
    and granted = ${granted ? "true" : "false"} and pid <> pg_backend_pid()
    and classid = ((${key}::bigint >> 32) & 4294967295)::oid
    and objid = (${key}::bigint & 4294967295)::oid and objsubid = 1)`;
}

export function addConcurrencyBarrier(sql, sessionKey = barrierKey) {
  const start = "begin; set local role service_role;";
  assert.ok(sql.includes(start), "service session must expose its transaction setup marker");
  return sql.replace(start, () => `begin;
    do $$ begin perform pg_advisory_lock_shared(${sessionKey}); END; $$;
    do $$ begin perform pg_advisory_unlock_shared(${sessionKey}); END; $$;
    set local role service_role;`);
}

export function concurrencyCoordinatorSql(sessionKey = barrierKey) {
  return `do $$ declare v_waiters integer := 0; v_attempt integer; begin
    perform pg_advisory_lock(${sessionKey});
    for v_attempt in 1..${barrierMaxAttempts} loop
      select count(*)::integer into v_waiters from pg_locks
      where locktype = 'advisory' and mode = 'ShareLock' and not granted
        and pid <> pg_backend_pid()
        and classid = ((${sessionKey}::bigint >> 32) & 4294967295)::oid
        and objid = (${sessionKey}::bigint & 4294967295)::oid and objsubid = 1;
      if v_waiters = 2 then exit; end if;
      if v_attempt = ${barrierMaxAttempts} then raise exception 'Personal AI concurrency barrier timed out'; END IF;
      perform pg_sleep(${barrierPollIntervalMs / 1000});
    end loop;
    perform pg_advisory_unlock(${sessionKey});
  END; $$;`;
}

export function assertExpectedOverlapOutcomes(results) {
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(rejected.length, 1, "exactly one overlapping declaration must be rejected");
  assert.equal(fulfilled.length, 1, "exactly one overlapping declaration must commit");
  assert.equal(extractSqlState(rejected[0].reason), "23P01", "the losing overlap must fail with exclusion_violation");
}

export function redactSqlDiagnostic(error) {
  const source = [error?.stderr, error?.message].filter((value) => typeof value === "string").join("\n");
  const primary = source.match(/ERROR:\s*([0-9A-Z]{5}):\s*([^\r\n]+)/i);
  const position = source.match(/POSITION:\s*(\d+)/i)?.[1];
  const sqlState = extractSqlState(error);
  if (!sqlState && !primary) return "PostgreSQL command failed";
  const message = (primary?.[2] ?? "PostgreSQL command failed")
    .replace(/'[^']*'/g, "'[redacted]'")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[redacted-id]")
    .replace(/\b\d{6,}\b/g, "[redacted-number]");
  return `SQLSTATE ${sqlState ?? primary?.[1]}: ${message}${position ? ` (position ${position})` : ""}`;
}

async function assertQuerySqlState(sql, expectedSqlState) {
  const [result] = await Promise.allSettled([query(sql)]);
  const actualSqlState = result.status === "rejected" ? result.reason.sqlState ?? "unparsed" : "fulfilled";
  if (result.status !== "rejected" || actualSqlState !== expectedSqlState) {
    currentPhase = `${currentPhase}_expected_${expectedSqlState}_actual_${actualSqlState}`;
  }
  assert.equal(result.status, "rejected", `expected PostgreSQL rejection with SQLSTATE ${expectedSqlState}`);
  assert.equal(result.reason.sqlState, expectedSqlState,
    `expected PostgreSQL SQLSTATE ${expectedSqlState}, received ${actualSqlState}`);
}

async function concurrentPair(firstSql, secondSql) {
  let coordinatorSettled = false;
  let coordinatorFailure = null;
  const coordinator = query(concurrencyCoordinatorSql()).then(
    (value) => { coordinatorSettled = true; return { status: "fulfilled", value }; },
    (reason) => { coordinatorSettled = true; coordinatorFailure = reason; return { status: "rejected", reason }; },
  );
  let coordinatorReady = false;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const state = await query(`select ${advisoryLockExists(barrierKey, "ExclusiveLock", true)} as ready;`);
    if (/ready\s*\|\s*t/i.test(state.stdout)) {
      coordinatorReady = true;
      break;
    }
    if (coordinatorSettled && coordinatorFailure) throw coordinatorFailure;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!coordinatorReady) throw new Error("SQLSTATE 57014: concurrency barrier coordinator did not acquire its lock");
  const workers = await Promise.allSettled([
    query(addConcurrencyBarrier(firstSql, barrierKey)),
    query(addConcurrencyBarrier(secondSql, barrierKey)),
  ]);
  const coordinatorResult = await coordinator;
  if (coordinatorResult.status === "rejected") throw coordinatorResult.reason;
  return workers;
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
  const competingOverlap = serviceSession(`${saveSql(null, "PERPLEXITY", overlapPeriod)}`);
  const overlapResults = await concurrentPair(winner, competingOverlap);
  currentPhase = "CONCURRENT_OVERLAP_SETTLEMENT";
  assertExpectedOverlapOutcomes(overlapResults);

  currentPhase = "CONCURRENT_BUDGET_CAS";
  const budgetWrite = (target, expectedRevision = 0) => serviceSession(`select revision, target from public.save_personal_ai_budget_for_owner(
    '${owner}', '2098-02-01', 'TOKENS', null, ${target}, true, 80, ${expectedRevision}
  );`);
  const budgetResults = await concurrentPair(budgetWrite(1000), budgetWrite(2000));
  assert.equal(budgetResults.filter((result) => result.status === "fulfilled").length, 1, "only one concurrent create can win the initial budget revision");
  assert.equal(budgetResults.filter((result) => result.status === "rejected").length, 1, "stale concurrent budget create must be rejected");
  assert.match(String(budgetResults.find((result) => result.status === "rejected")?.reason?.message), /PT409|revision conflict/i);
  const budgetCount = await query(`select count(*)::int as count, max(revision)::int as revision from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(budgetCount.stdout, /count\s*\|\s*1[\s\S]*revision\s*\|\s*1/);

  currentPhase = "CONCURRENT_BUDGET_UPDATE_CAS";
  const updateResults = await concurrentPair(budgetWrite(3000, 1), budgetWrite(4000, 1));
  assert.equal(updateResults.filter((result) => result.status === "fulfilled").length, 1, "only one update can win a shared budget revision");
  assert.equal(updateResults.filter((result) => result.status === "rejected").length, 1, "stale concurrent budget update must be rejected");
  const updatedBudget = await query(`select revision, target from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(updatedBudget.stdout, /revision\s*\|\s*2/);

  currentPhase = "STALE_BUDGET_DELETE";
  await assertQuerySqlState(budgetWrite(null, 1), "PT409");
  const stillPresent = await query(`select count(*)::int as count from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS' and target is not null;`);
  assert.match(stillPresent.stdout, /count\s*\|\s*1/);

  currentPhase = "BUDGET_DELETE_RECREATE_DELETE";
  await query(budgetWrite(null, 2));
  currentPhase = "BUDGET_DELETE_RECREATE_VERIFY_TOMBSTONE";
  const removedBudget = await query(`select count(*)::int as count, max(revision)::int as revision, bool_and(target is null) as target_is_null from public.personal_ai_monthly_budgets where owner_clerk_id = '${owner}' and month_utc = '2098-02-01' and metric = 'TOKENS';`);
  assert.match(removedBudget.stdout, /count\s*\|\s*1[\s\S]*revision\s*\|\s*3[\s\S]*target_is_null\s*\|\s*t/i);
  currentPhase = "BUDGET_DELETE_RECREATE_IDEMPOTENT_DELETE";
  const repeatedRemoval = await query(budgetWrite(null, 3));
  assert.match(repeatedRemoval.stdout, /revision\s*\|\s*3/);
  currentPhase = "BUDGET_DELETE_RECREATE";
  const recreated = await query(budgetWrite(1000, 3));
  assert.match(recreated.stdout, /revision\s*\|\s*4/);
  currentPhase = "BUDGET_DELETE_RECREATE_STALE_CAS";
  await assertQuerySqlState(budgetWrite(9000, 2), "PT409");
  currentPhase = "BUDGET_DELETE_RECREATE_VERIFY_PRESERVED";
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
  await assertQuerySqlState(revisionWrite({ ...firstRevisionSnapshot, physicalTotals: { operationalKgCo2e: 2 } }), "PT409");
  const revisionCount = await query(`select count(*)::int as count from public.personal_ai_scientific_revisions where owner_clerk_id = '${owner}' and declaration_id = '${id}' and methodology_version = 'method-v2';`);
  assert.match(revisionCount.stdout, /count\s*\|\s*1/);

  currentPhase = "VERIFY_FINAL_STATE";
  const final = await query(`select count(*)::int as count from public.personal_ai_declarations where owner_clerk_id = '${owner}' and status = 'ACTIVE';`);
  assert.match(final.stdout, /count\s*\|\s*2/);
  await query(cleanup);
  console.log("EXECUTED_DB_CONTRACT: Personal AI owner-scoped scenario writes, concurrent budget create/update CAS, stale delete, idempotent deletion, delete/recreate stale CAS, append-only revision idempotency and concurrent overlap rejection passed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async (error) => {
    try { await query(cleanup); } catch (cleanupError) { console.error(`PERSONAL_AI_CLEANUP=${redactSqlDiagnostic(cleanupError)}`); }
    console.log(`PERSONAL_AI_PHASE=${currentPhase}_${error?.code === "ERR_ASSERTION" ? "ASSERT" : "SQL"}`);
    const sqlState = extractSqlState(error);
    console.error(sqlState ? `PERSONAL_AI_SQL_DIAGNOSTIC=${redactSqlDiagnostic(error)}` : String(error?.message ?? "Unexpected proof failure").slice(0, 300));
    process.exitCode = 1;
  });
}
