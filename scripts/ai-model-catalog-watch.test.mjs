import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  WatchError,
  buildModelObservations,
  classifyModel,
  getUtcWindow,
  runModelCatalogWatch,
  validateRankingsPayload,
} from "./ai-model-catalog-watch.mjs";

const fixedNow = new Date("2026-12-14T09:17:00.000Z");
const window = getUtcWindow(fixedNow);
const dates = Array.from({ length: 7 }, (_, index) => {
  const day = new Date(`${window.startDate}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() + index);
  return day.toISOString().slice(0, 10);
});

function payloadFor(rows) {
  return { data: rows, meta: { as_of: `${window.endDate}T23:59:00Z`, start_date: window.startDate, end_date: window.endDate, version: "v1" } };
}

function fullWeek(id, { temporaryDate = null, tokens = "9007199254740993000" } = {}) {
  return payloadFor(dates.flatMap((date) => [
    ...(temporaryDate === date ? [{ date, model_permaslug: id, total_tokens: tokens }] : []),
    { date, model_permaslug: "known/openai-gpt-6.1-terra", total_tokens: "9007199254740992" },
    { date, model_permaslug: "other", total_tokens: "900719925474099300000" },
  ]));
}

function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function harness({ rankingPayload = fullWeek("known/openai-gpt-6.1-terra"), modelData = [{ id: "known/openai-gpt-6.1-terra", canonical_slug: "known/openai-gpt-6.1-terra", name: "GPT-6.1 Terra" }], searchItems = [], fetchFailure = null, rankingStatus = 200 } = {}) {
  const calls = [];
  const outputs = { out: "", err: "" };
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (fetchFailure) throw fetchFailure;
    if (String(url).includes("rankings-daily")) return response(rankingPayload, rankingStatus);
    if (String(url).includes("/api/v1/models?")) return response({ data: modelData });
    if (String(url).includes("/issues?state=all")) return response(searchItems);
    if (String(url).endsWith("/issues")) return response({ number: 12, html_url: "https://github.com/example/repo/issues/12" }, 201);
    throw new Error(`Unexpected URL: ${url}`);
  };
  const streams = {
    stdout: { write: (value) => { outputs.out += value; } },
    stderr: { write: (value) => { outputs.err += value; } },
  };
  const env = { OPENROUTER_API_KEY: "openrouter-secret-test", GITHUB_TOKEN: "github-secret-test", GITHUB_REPOSITORY: "example/repo" };
  return { calls, outputs, fetchImpl, env, streams };
}

test("uses the seven most recent complete UTC days", () => {
  assert.deepEqual(window, { startDate: "2026-12-07", endDate: "2026-12-13" });
  assert.deepEqual(getUtcWindow(new Date("2026-01-01T00:02:00Z")), { startDate: "2025-12-25", endDate: "2025-12-31" });
});

test("includes a model that entered the top 50 for only one day and preserves large token strings", () => {
  const rows = validateRankingsPayload(fullWeek("newco/model-x", { temporaryDate: dates[2] }), window);
  const model = rows.find((row) => row.id === "newco/model-x");
  assert.equal(model.dates.length, 1);
  assert.equal(model.bestRank, 1);
  assert.equal(model.volumes[0].tokens, "9007199254740993000");
  assert.equal(rows.some((row) => row.id === "other"), false);
});

test("classifies canonical IDs, recognized aliases, and dated new versions through the canonical resolver", () => {
  assert.equal(classifyModel({ id: "openai/gpt-6.1-terra", name: "unknown" }).kind, "present");
  assert.equal(classifyModel({ id: "unknown/slug", name: "GPT-6.1 Terra" }).kind, "alias");
  assert.equal(classifyModel({ id: "openai/gpt-6.1-terra-20261201", name: "GPT-6.1 Terra 2026-12-01" }).kind, "new_version");
  assert.equal(classifyModel({ id: "unlisted/model-x", name: "Model X" }).kind, "missing");
});

test("reports ambiguous identities without turning them into missing-model alerts", () => {
  const fakeCatalog = {
    listAiModelSelections: () => [{ id: "alpha/large", name: "Alpha Large" }, { id: "beta/large", name: "Beta Large" }],
    findAiModelSelection: () => undefined,
    findAiModelArchitectureReference: () => undefined,
  };
  assert.equal(classifyModel({ id: "newco/large", name: "Large model" }, fakeCatalog).kind, "ambiguous");
});

test("resolves model observations without treating hoster as creator", () => {
  const result = buildModelObservations([{ id: "xai/grok-4-7", dates: [dates[0]], bestRank: 1, volumes: [{ date: dates[0], tokens: "3" }] }], [
    { id: "xai/grok-4-7", canonical_slug: "xai/grok-4-7", name: "Grok 4.7", top_provider: { name: "Some Cloud Host" } },
  ])[0];
  assert.match(result.creator, /Unknown/);
  assert.equal(result.namespaceHint, "xai");
  assert.equal(result.hoster, "Some Cloud Host");
  assert.equal(result.classification.kind, "alias");
});

test("creates an issue with exact identity and assignee when a weekly transient model is new", async () => {
  const ctx = harness({
    rankingPayload: fullWeek("newco/model-x", { temporaryDate: dates[2] }),
    modelData: [{ id: "newco/model-x", canonical_slug: "newco/model-x", name: "Model X" }],
  });
  const result = await runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, ...ctx.streams });
  const create = ctx.calls.find((call) => call.options.method === "POST");
  assert.equal(result.created, 1);
  assert.ok(create);
  const issue = JSON.parse(create.options.body);
  assert.deepEqual(issue.assignees, ["maxd4"]);
  assert.match(issue.body, /newco\/model-x/);
  assert.match(issue.body, new RegExp(dates[2]));
  assert.match(issue.body, /pas un classement représentatif de la France/i);
  assert.match(issue.body, /Source officielle du créateur : non établie/);
  assert.doesNotMatch(issue.body, /openrouter-secret-test|github-secret-test/);
});

test("deduplicates against open or closed issues and sends no repeat notification", async () => {
  for (const state of ["open", "closed"]) {
    const marker = `cmm-ai-model-watch-id:${createHash("sha256").update("newco/model-x").digest("hex")}`;
    const ctx = harness({
      rankingPayload: fullWeek("newco/model-x", { temporaryDate: dates[2] }),
      modelData: [{ id: "newco/model-x", canonical_slug: "newco/model-x", name: "Model X" }],
      searchItems: [{ number: 7, state, body: `<!-- ${marker} -->` }],
    });
    const { stdout, stderr } = ctx.streams;
    const result = await runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, stdout, stderr });
    assert.equal(result.created, 0);
    assert.equal(ctx.calls.some((call) => call.options.method === "POST"), false);
  }
});

test("sends no issue when all observed models resolve canonically", async () => {
  const ctx = harness();
  const result = await runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, ...ctx.streams });
  assert.equal(result.created, 0);
  assert.equal(ctx.calls.some((call) => call.url.includes("/issues?state=all")), false);
  assert.equal(ctx.calls.some((call) => call.options.method === "POST"), false);
});

test("recognizes a selector alias and avoids a duplicate missing-model issue", async () => {
  const ctx = harness({
    rankingPayload: fullWeek("unlisted/gpt-terra-alias"),
    modelData: [{ id: "unlisted/gpt-terra-alias", canonical_slug: "unlisted/gpt-terra-alias", name: "GPT-6.1 Terra" }],
  });
  const result = await runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, ...ctx.streams });
  assert.equal(result.missing, 0);
  assert.equal(ctx.calls.some((call) => call.url.includes("/issues?state=all")), false);
});

test("creates a review issue for a newly versioned catalog identity", async () => {
  const id = "openai/gpt-6.1-terra-20261201";
  const ctx = harness({
    rankingPayload: fullWeek(id, { temporaryDate: dates[2] }),
    modelData: [{ id, canonical_slug: "openai/gpt-6.1-terra", name: "GPT-6.1 Terra 2026-12-01" }],
  });
  const result = await runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, ...ctx.streams });
  assert.equal(result.created, 1);
  const issue = JSON.parse(ctx.calls.find((call) => call.options.method === "POST").options.body);
  assert.match(issue.body, /Nouvelle version probable/);
  assert.match(issue.body, new RegExp(id));
});

test("surfaces ambiguous top-50 identities without creating an issue", async () => {
  const id = "unknown/flash";
  const rankingPayload = fullWeek("unused/model");
  rankingPayload.data = rankingPayload.data.map((row) => row.model_permaslug === "known/openai-gpt-6.1-terra" ? { ...row, model_permaslug: id } : row);
  const ctx = harness({
    rankingPayload,
    modelData: [{ id, canonical_slug: id, name: "Unknown Flash" }],
  });
  const result = await runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, ...ctx.streams });
  assert.equal(result.ambiguous, 1);
  assert.equal(ctx.calls.some((call) => call.url.includes("/issues?state=all")), false);
  assert.match(ctx.outputs.out, /Ambiguous model identity/);
});

test("rejects duplicate, invalid, and incomplete ranking data", () => {
  const valid = fullWeek("newco/model-x", { temporaryDate: dates[0] });
  assert.throws(() => validateRankingsPayload(payloadFor([...valid.data, valid.data[0]]), window), { category: "INCOMPLETE_DATA" });
  const invalidTokens = payloadFor(valid.data.map((row, index) => index ? row : { ...row, total_tokens: "12x" }));
  assert.throws(() => validateRankingsPayload(invalidTokens, window), { category: "INCOMPLETE_DATA" });
  const zeroTokens = payloadFor(valid.data.map((row, index) => index ? row : { ...row, total_tokens: "0" }));
  assert.throws(() => validateRankingsPayload(zeroTokens, window), { category: "INCOMPLETE_DATA" });
  const wrongVersion = { ...valid, meta: { ...valid.meta, version: "v2" } };
  assert.throws(() => validateRankingsPayload(wrongVersion, window), { category: "INCOMPLETE_DATA" });
  const aggregateOutOfOrder = payloadFor(dates.flatMap((date) => [
    { date, model_permaslug: "other", total_tokens: "900" },
    { date, model_permaslug: "x/y", total_tokens: "10" },
  ]));
  assert.throws(() => validateRankingsPayload(aggregateOutOfOrder, window), { category: "INCOMPLETE_DATA" });
  assert.throws(() => validateRankingsPayload({ data: [] }, window), { category: "INCOMPLETE_DATA" });
  assert.throws(() => validateRankingsPayload(payloadFor(valid.data.slice(0, -3)), window), { category: "INCOMPLETE_DATA" });
});

test("surfaces API errors without printing response content or credentials", async () => {
  const ctx = harness({ rankingStatus: 503 });
  await assert.rejects(runModelCatalogWatch({ env: ctx.env, fetchImpl: ctx.fetchImpl, now: fixedNow, ...ctx.streams }), (error) => error instanceof WatchError && error.category === "API");
  assert.doesNotMatch(ctx.outputs.err, /openrouter-secret-test|github-secret-test/);
});

test("distinguishes missing secret configuration from network failures", async () => {
  const ctx = harness();
  await assert.rejects(runModelCatalogWatch({ env: { ...ctx.env, OPENROUTER_API_KEY: "" }, fetchImpl: ctx.fetchImpl }), { category: "CONFIGURATION" });
  const failed = harness({ fetchFailure: new Error("openrouter-secret-test") });
  await assert.rejects(runModelCatalogWatch({ env: failed.env, fetchImpl: failed.fetchImpl }), (error) => error.category === "NETWORK" && !error.message.includes("secret"));
});
