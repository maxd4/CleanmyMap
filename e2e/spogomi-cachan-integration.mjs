import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import * as XLSX from "xlsx";
import {
  classifyLocalAppHttpStatus,
  classifyLocalAppRuntimeOutput,
  classifyLocalAppTransportFailure,
  spawnLocalApp,
  stopLocalApp,
  waitForLocalApp,
} from "./spogomi-cachan-local-app.mjs";
import { operationalInstantAt, teamSubmissionIdempotencyKey } from "./spogomi-cachan-inputs.mjs";
import { assertManifestFormation, buildManifestFormation } from "./spogomi-cachan-formation.mjs";
import { assertE2eCampaignAllowed, resolveE2eCampaignPolicy } from "../scripts/ci/e2e-campaign-policy.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureRoot = path.join(root, "documentation", "features", "spogomi-references", "fixtures");
const fixture = JSON.parse(readFileSync(path.join(fixtureRoot, "scenario_cachan_cleanmymap_mixed.json"), "utf8"));
const places = readFileSync(path.join(fixtureRoot, "cachan_2026_places_SYNTHETIQUES.csv"), "utf8")
  .trim().split(/\r?\n/).slice(1).map((line) => {
    const [placeId, orderGroupId, groupPreference, identityStatus, registrationStatus, attendanceStatus, displayName, sourceRowId] = line.split(",");
    return { placeId, orderGroupId, groupPreference, identityStatus, registrationStatus, attendanceStatus, displayName, sourceRowId };
  });

const ownerId = "synthetic-cachan-integration-owner";
const observerId = "synthetic-cachan-integration-observer";
const operationalDate = process.env.SPOGOMI_OPERATIONAL_DATE ?? "2030-06-01";
const marker = "DEMONSTRATION / NON OFFICIEL";
const steps = [];
const browserPolicy = resolveE2eCampaignPolicy({
  eventName: "workflow_dispatch",
  ownerAuthorization: process.env.CMM_E2E_OWNER_AUTHORIZATION,
});
const runBrowserScenario = process.env.CMM_SPOGOMI_RUN_BROWSER === "true"
  || (process.env.CMM_SPOGOMI_RUN_BROWSER !== "false" && !browserPolicy.suspended);
if (runBrowserScenario) assertE2eCampaignAllowed();
let ownerServer = null;
let observerServer = null;
let createdEventId = null;

function assertLocalUrl(raw, label) {
  let parsed;
  try { parsed = new URL(String(raw ?? "")); } catch { throw new Error(`Refus ${label}: URL invalide.`); }
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") throw new Error(`Refus ${label}: une URL distante ou de production est interdite.`);
  return parsed.origin;
}

function localSupabaseStatus() {
  const command = process.platform === "win32" ? "npx.cmd" : "npx";
  let output;
  try {
    output = execFileSync(command, ["supabase", "status", "--workdir", path.join(root, "apps", "web"), "--output", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  } catch {
    throw new Error("DB_SEMANTICS_NOT_EXECUTED: le statut Supabase éphémère local est indisponible.");
  }
  const start = output.indexOf("{");
  const status = start >= 0 ? JSON.parse(output.slice(start)) : null;
  if (!status?.API_URL || !status?.SERVICE_ROLE_KEY || !status?.ANON_KEY) throw new Error("DB_SEMANTICS_NOT_EXECUTED: les credentials Supabase éphémères sont indisponibles.");
  return { url: assertLocalUrl(status.API_URL, "Supabase"), key: status.SERVICE_ROLE_KEY, anonKey: status.ANON_KEY };
}

function databaseDestination() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (url || key || anonKey) {
    if (!url || !key || !anonKey) throw new Error("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY et SUPABASE_ANON_KEY sont requis ensemble.");
    return { url: assertLocalUrl(url, "Supabase"), key, anonKey };
  }
  return localSupabaseStatus();
}

function mustLocalAppUrl(raw) {
  return assertLocalUrl(raw, "application");
}

function startApp({ port, userId, role, database }) {
  const publishableKey = process.env.CMM_E2E_CLERK_DEV_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const secretKey = process.env.CMM_E2E_CLERK_DEV_BACKEND_TOKEN ?? process.env.CLERK_SECRET_KEY;
  if (!publishableKey?.startsWith("pk_test_") || !secretKey?.startsWith("sk_test_")) throw new Error("Le scénario exige uniquement des clés Clerk Development pk_test_/sk_test_ pour son serveur local éphémère.");
  return spawnLocalApp(process.execPath, [path.join(root, "scripts", "dev", "dev-with-fallback-port.mjs")], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DEV_HOST: "localhost",
      DEV_STRICT_PORT: "1",
      NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
      NEXT_PUBLIC_SUPABASE_URL: database.url,
      SUPABASE_URL: database.url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: database.anonKey,
      SUPABASE_ANON_KEY: database.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: database.key,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishableKey,
      CLERK_SECRET_KEY: secretKey,
      CMM_DEV_AUTH_BYPASS: "1",
      CMM_DISABLE_DEV_AUTH_BYPASS: "0",
      CMM_DEV_AUTH_BYPASS_USER_ID: userId,
      CMM_DEV_AUTH_BYPASS_ROLE: role,
    },
  });
}

async function runStep(name, action) {
  try {
    await action();
    steps.push({ name, status: "PASS" });
    if (name === "publication-publique-export-XLSX-et-projections" && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "business_outcome=PASS\n");
    if (name === "rendu-navigateur-authentifié-local" && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "browser_outcome=PASS\n");
    console.log(`SPOGOMI_CACHAN_STEP PASS ${name}`);
  } catch (error) {
    steps.push({ name, status: "FAIL", error: error instanceof Error ? error.message : String(error) });
    if (name !== "rendu-navigateur-authentifié-local" && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "business_outcome=FAIL\n");
    if (name === "rendu-navigateur-authentifié-local" && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "browser_outcome=FAIL\n");
    console.error(`SPOGOMI_CACHAN_STEP FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
}

const runtimeServers = new Map();

async function api(baseUrl, route, init = {}, expected = [200]) {
  const method = (init.method ?? "GET").toUpperCase();
  const maxAttempts = method === "GET" ? 2 : 1;
  let response;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      response = await fetch(`${baseUrl}${route}`, {
        redirect: "manual",
        ...init,
        headers: { connection: "close", ...(init.headers ?? {}) },
      });
      break;
    } catch (error) {
      const causeCode = error && typeof error === "object" && "cause" in error && error.cause && typeof error.cause === "object" && "code" in error.cause
        ? String(error.cause.code)
        : error && typeof error === "object" && "code" in error
          ? String(error.code)
          : null;
      if (attempt < maxAttempts && causeCode === "UND_ERR_SOCKET") {
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      const diagnostic = classifyLocalAppTransportFailure();
      const server = runtimeServers.get(baseUrl);
      const runtimeDiagnostic = classifyLocalAppRuntimeOutput(server?.getStartupOutput?.() ?? "");
      const exitInfo = server && (server.exitCode != null || server.signalCode != null)
        ? ` exit=${server.exitCode ?? "null"} signal=${server.signalCode ?? "null"}`
        : "";
      const detail = [
        causeCode ? `cause=${causeCode}` : null,
        exitInfo ? exitInfo.trim() : null,
        runtimeDiagnostic ? `${runtimeDiagnostic.code}: ${runtimeDiagnostic.message}` : null,
      ].filter(Boolean).join("; ");
      throw new Error(`${method} ${route}: ${diagnostic.code}: ${diagnostic.message}${detail ? ` (${detail})` : ""}`);
    }
  }
  if (!expected.includes(response.status)) {
    let validationDetail = "";
    if (response.status === 422 && (response.headers.get("content-type") ?? "").includes("json")) {
      const payload = await response.json().catch(() => null);
      if (payload && typeof payload === "object") {
        const ref = typeof payload.referenceCode === "string" ? ` ref=${payload.referenceCode}` : "";
        const err = typeof payload.error === "string" ? ` error=${payload.error}` : "";
        const detailKeys = payload.details && typeof payload.details === "object" ? ` details=${JSON.stringify(payload.details)}` : "";
        validationDetail = `${ref}${err}${detailKeys}`;
      }
    } else {
      await response.body?.cancel().catch(() => undefined);
    }
    const diagnostic = classifyLocalAppHttpStatus(response.status);
    const diagnosticCode = diagnostic ? ` ${diagnostic.code}` : " HTTP_UNEXPECTED_RESPONSE";
    const diagnosticMessage = diagnostic?.message ?? "The response status was not expected.";
    const runtimeDiagnostic = response.status >= 500
      ? classifyLocalAppRuntimeOutput(runtimeServers.get(baseUrl)?.getStartupOutput?.() ?? "")
      : null;
    const runtimeSuffix = runtimeDiagnostic ? ` (${runtimeDiagnostic.code}: ${runtimeDiagnostic.message})` : "";
    throw new Error(`${init.method ?? "GET"} ${route}:${diagnosticCode} HTTP ${response.status}. ${diagnosticMessage}${validationDetail}${runtimeSuffix}`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  const body = contentType.includes("json") ? await response.json() : await response.arrayBuffer();
  return { response, body };
}

async function jsonApi(baseUrl, route, body, expected = [200, 201]) {
  return api(baseUrl, route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, expected);
}

function jsonBody(value) { return typeof value === "object" && value !== null && !(value instanceof ArrayBuffer) ? value : {}; }

function csvForRows(rows) {
  return ["place_id,order_group_id,registration_status,source_row_id", ...rows.map((row) => [row.placeId, row.orderGroupId, "registered", row.sourceRowId].join(","))].join("\n");
}

function formForRoster(csv, divisionId, fileName) {
  const form = new FormData();
  form.set("file", new Blob([csv], { type: "text/csv" }), fileName);
  form.set("divisionId", divisionId);
  form.set("mapping", JSON.stringify({ ticketReference: "place_id", orderReference: "order_group_id", ticketStatus: "registration_status", sourceRowId: "source_row_id" }));
  return form;
}

function regulationFor(division) {
  const source = fixture.divisions.find((item) => item.division_ref === (division.division_type === "world_cup" ? "DIV-WORLD-CUP" : "DIV-CASUAL"));
  assert(source, `règlement fixture absent pour ${division.division_type}`);
  return {
    regulationVersion: source.regulation_ref,
    regulationStatus: "complete",
    regulationSourceReference: `fixture:${source.regulation_ref}:fictional-not-official`,
    maximumTeams: source.maximum_teams ?? null,
    teamSize: { casual: { minMembers: source.team_size.min_members, maxMembers: source.team_size.max_members } },
    rounding: source.rounding,
    penalties: [],
    eligibility: { minimumPresentParticipants: null, requiresAllCategories: source.eligibility.all_categories_required },
    tiebreakers: ["mass_grams"],
    categories: source.categories.map((category, index) => ({
      id: null,
      code: category.code,
      label: category.label,
      measurementKind: "mass",
      unit: "g",
      coefficient: category.points_per_kg / 1000,
      coefficientStatus: "confirmed",
      environmentalCategorySlug: category.code === "cigarette_butts" ? "cigarette_butt" : category.code,
      displayOrder: index,
      isComplete: true,
    })),
    environmentMappings: source.categories.map((category) => ({
      id: null,
      categoryRuleId: null,
      categoryCode: category.code,
      environmentalCategorySlug: category.code === "cigarette_butts" ? "cigarette_butt" : category.code,
      sourceField: "mass_grams",
      sourceUnit: "g",
      targetUnit: "grams",
      unitFactorToTarget: 1,
      countsTowardTotal: true,
      isMegots: category.code === "cigarette_butts",
      mappingStatus: "mapped",
      exclusionReason: null,
    })),
  };
}

function expectedTeam(teamRef) { return fixture.teams.find((team) => team.team_ref === teamRef); }
function measurementsFor(teamRef) { return fixture.measurements.filter((measurement) => measurement.team_ref === teamRef); }
function assertNear(actual, expected, label) { assert.equal(Math.round(Number(actual) * 100), Math.round(Number(expected) * 100), label); }

async function main() {
  if (process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" || process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY") throw new Error("Refus: le scénario doit être explicitement autorisé uniquement en environnement Supabase éphémère.");
  const database = databaseDestination();
  const supabase = createClient(database.url, database.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const appUrl = process.env.CMM_SPOGOMI_APP_URL ? mustLocalAppUrl(process.env.CMM_SPOGOMI_APP_URL) : "http://localhost:3010";
  const observerUrl = process.env.CMM_SPOGOMI_APP_URL ? null : "http://localhost:3011";

  try {
    ownerServer = process.env.CMM_SPOGOMI_APP_URL ? null : startApp({ port: 3010, userId: ownerId, role: "admin", database });
    if (ownerServer) runtimeServers.set(appUrl, ownerServer);
    await waitForLocalApp(appUrl, { server: ownerServer, getStartupOutput: () => ownerServer?.getStartupOutput?.() ?? "" });

    await runStep("fixture-synthétique-et-partition", async () => {
      assert.equal(fixture.mode, "mixed");
      assert.equal(fixture.official, false);
      assert.equal(places.length, 37);
      assert.equal(new Set(places.map((row) => row.placeId)).size, 37);
      assert.equal(places.filter((row) => row.displayName || /@|\+33|[0-9]{8,}/.test(row.placeId)).length, 0);
      const allTeamPlaces = fixture.teams.flatMap((team) => team.place_ids);
      assert.equal(new Set(allTeamPlaces).size, 37);
      assert.equal(new Set(allTeamPlaces).size, allTeamPlaces.length);
      assert.equal(fixture.teams.filter((team) => team.division_ref === "DIV-WORLD-CUP").flatMap((team) => team.place_ids).length, 18);
      assert.equal(fixture.teams.filter((team) => team.division_ref === "DIV-CASUAL").flatMap((team) => team.place_ids).length, 19);
      assert.match(fixture.measurement_provenance_policy.provenance_ref, /vecteur de masses synthétique/);
      assert.match(fixture.measurement_provenance_policy.source_row, /Référence historique/);
      for (const measurement of fixture.measurements) {
        assert.match(measurement.provenance_ref, /^scenario:(?:WC|CAS)-\d+$/);
        if (measurement.team_ref.startsWith("CAS-")) {
          assert(Number.isInteger(measurement.source_row), `${measurement.team_ref}: source_row historique absente`);
          assert.doesNotMatch(measurement.provenance_ref, /classeur_casual_2026/);
        }
      }
    });

    let management;
    await runStep("création-idempotente-une-action-parent", async () => {
      const payload = {
        idempotencyKey: "cachan-cleanmymap-mixed-v1",
        name: `${fixture.scenario_name} — ${marker}`,
        locationLabel: "Coordonnées synthétiques de test — aucune localisation réelle",
        latitude: 12.3456,
        longitude: -98.7654,
        mode: "mixed",
        startsAt: operationalInstantAt(operationalDate, 9),
      };
      const missingCoordinates = { ...payload, latitude: undefined, longitude: undefined };
      await api(appUrl, "/api/spogomi/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(missingCoordinates),
      }, [422]);
      const first = jsonBody((await api(appUrl, "/api/spogomi/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }, [201])).body);
      const second = jsonBody((await api(appUrl, "/api/spogomi/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }, [201])).body);
      assert.equal(first.eventId, second.eventId);
      assert.equal(first.actionId, second.actionId);
      createdEventId = String(first.eventId);
      const actionRows = await supabase.from("spogomi_events").select("id, action_id, event_slug, composition_revision, mode, name").eq("id", createdEventId).single();
      assert.ifError(actionRows.error);
      assert.equal(actionRows.data.mode, "mixed");
      assert.match(actionRows.data.name, /DEMONSTRATION \/ NON OFFICIEL/);
      const actionCount = await supabase.from("actions").select("id", { count: "exact", head: true }).eq("id", actionRows.data.action_id);
      assert.ifError(actionCount.error);
      assert.equal(actionCount.count, 1);
      management = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}`)).body);
    });

    const divisionByType = new Map((management.divisions ?? []).map((division) => [division.division_type, division]));
    const wcDivision = divisionByType.get("world_cup");
    const casualDivision = divisionByType.get("casual");
    assert(wcDivision && casualDivision, "les deux divisions mixed sont requises");

    await runStep("règlements-fictifs-certifiables", async () => {
      for (const division of [wcDivision, casualDivision]) {
        const current = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}`)).body);
        const expectedRevision = Number(current.event.composition_revision ?? 0);
        const existing = (current.divisions ?? []).find((candidate) => candidate.id === division.id);
        if (existing?.regulation_status !== "complete") {
          await api(appUrl, `/api/spogomi/events/${createdEventId}/divisions/${division.id}/regulation`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedRevision, ...regulationFor(division) }) }, [200]);
        }
      }
      management = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}`)).body);
      assert.equal(management.divisions.filter((division) => division.regulation_status === "complete").length, 2);
      assert.equal(management.categoryRules.length, 10);
      assert.equal(management.environmentMappings.length, 10);
      assert(management.categoryRules.every((category) => category.coefficient_status === "confirmed" && category.is_complete));
    });

    let importedParticipants = [];
    await runStep("import-37-inscriptions-sans-PII", async () => {
      const currentParticipants = await supabase.from("spogomi_participants").select("id", { count: "exact", head: true }).eq("event_id", createdEventId);
      assert.ifError(currentParticipants.error);
      if ((currentParticipants.count ?? 0) === 0) {
        for (const division of [wcDivision, casualDivision]) {
          const allowed = new Set(fixture.teams.filter((team) => team.division_ref === (division.division_type === "world_cup" ? "DIV-WORLD-CUP" : "DIV-CASUAL")).flatMap((team) => team.place_ids));
          const rows = places.filter((row) => allowed.has(row.placeId));
          const preview = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}/imports/preview`, { method: "POST", body: formForRoster(csvForRows(rows), division.id, `${division.division_type}-synthetic.csv`) }, [200])).body);
          assert.equal(preview.errors?.length ?? 0, 0);
          const accepted = rows.map((_, index) => index + 2);
          const form = formForRoster(csvForRows(rows), division.id, `${division.division_type}-synthetic.csv`);
          form.set("acceptedRowNumbers", JSON.stringify(accepted));
          await api(appUrl, `/api/spogomi/events/${createdEventId}/imports/confirm`, { method: "POST", body: form }, [200, 201]);
        }
      }
      const rows = await supabase.from("spogomi_participants").select("id, division_id, external_reference, display_name").eq("event_id", createdEventId);
      assert.ifError(rows.error);
      importedParticipants = rows.data;
      assert.equal(rows.data.length, 37);
      assert.equal(new Set(rows.data.map((row) => row.external_reference)).size, 37);
      assert.equal(rows.data.filter((row) => row.division_id === wcDivision.id).length, 18);
      assert.equal(rows.data.filter((row) => row.division_id === casualDivision.id).length, 19);
      assert(rows.data.every((row) => row.display_name === null || /^Place réservée \d+$/.test(row.display_name)));
    });

    const teamsByDivision = new Map();
    await runStep("composition-11-équipes-et-verrouillage", async () => {
      for (const division of [wcDivision, casualDivision]) {
        const existing = await supabase.from("spogomi_teams").select("id, division_id, team_number, composition_state").eq("event_id", createdEventId).eq("division_id", division.id).order("team_number");
        assert.ifError(existing.error);
        if (existing.data.length === 0 || existing.data.some((team) => !["locked", "verified"].includes(team.composition_state))) {
          const current = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}`)).body);
          const preview = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}/teams/auto`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ divisionId: division.id }) }, [200])).body);
          const formation = buildManifestFormation({ manifest: fixture, division, participants: importedParticipants });
          await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/teams/auto`, { confirm: true, divisionId: division.id, expectedRevision: Number(current.event.composition_revision), proposalFingerprint: preview.proposalFingerprint, formation }, [200]);
        }
        const after = await supabase.from("spogomi_teams").select("id, division_id, team_number, composition_state").eq("event_id", createdEventId).eq("division_id", division.id).order("team_number");
        assert.ifError(after.error);
        teamsByDivision.set(division.id, after.data);
        assert.equal(after.data.length, division.division_type === "world_cup" ? 6 : 5);
        assert(after.data.every((team) => ["locked", "verified"].includes(team.composition_state)) || after.data.every((team) => team.composition_state === "draft"));
        const assigned = await supabase.from("spogomi_participants").select("id, division_id, external_reference, team_id").eq("event_id", createdEventId).eq("division_id", division.id);
        assert.ifError(assigned.error);
        const persistedFormation = {
          teams: after.data.map((team) => ({ teamNumber: Number(team.team_number), participantIds: assigned.data.filter((participant) => participant.team_id === team.id).map((participant) => participant.id) })),
          unassignedParticipantIds: assigned.data.filter((participant) => participant.team_id === null).map((participant) => participant.id),
        };
        assertManifestFormation({ manifest: fixture, division, participants: assigned.data, formation: persistedFormation });
      }
      for (const division of [wcDivision, casualDivision]) {
        const teamRows = teamsByDivision.get(division.id);
        if (teamRows.some((team) => team.composition_state !== "locked" && team.composition_state !== "verified")) {
          const current = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}`)).body);
          await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/teams/lock`, { divisionId: division.id, expectedRevision: Number(current.event.composition_revision) }, [200]);
        }
      }
      const state = await supabase.from("spogomi_events").select("state").eq("id", createdEventId).single();
      assert.ifError(state.error);
      assert.equal(state.data.state, "composition_locked");
    });

    await runStep("présences-et-opérations-terrain", async () => {
      const participants = await supabase.from("spogomi_participants").select("id, division_id").eq("event_id", createdEventId);
      assert.ifError(participants.error);
      for (const participant of participants.data) await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/attendance`, { divisionId: participant.division_id, participantId: participant.id, status: "present", reason: "Fixture synthétique de validation", provenance: "fixture:scenario_cachan_cleanmymap_mixed" });
      const at = (hour) => operationalInstantAt(operationalDate, hour);
      for (const division of [wcDivision, casualDivision]) {
        for (const payload of [
          { action: "configure", divisionId: division.id, timezoneName: "Europe/Paris", regulationVersion: regulationFor(division).regulationVersion, officialStartAt: at(9), collectionLimitAt: at(11), sortingLimitAt: at(12), weighingStartAt: at(13), weighingEndAt: at(15), reason: "Configuration du scénario synthétique", provenance: "fixture:operational-date" },
          { action: "phase", divisionId: division.id, phase: "collection", at: at(9), reason: "Ouverture synthétique", provenance: "fixture:phase" },
          { action: "phase", divisionId: division.id, phase: "sorting", at: at(11), reason: "Tri synthétique", provenance: "fixture:phase" },
          { action: "phase", divisionId: division.id, phase: "weighing", at: at(13), reason: "Pesée synthétique", provenance: "fixture:phase" },
        ]) await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/field-operations`, payload, [200, 201]);
        const teamRows = teamsByDivision.get(division.id);
        for (const team of teamRows) {
          await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/field-operations`, { action: "return", divisionId: division.id, teamId: team.id, actualReturnAt: at(14), note: "Retour synthétique", reason: "Fixture de validation" }, [200, 201]);
        }
        for (const measurement of fixture.measurements.filter((item) => item.team_ref.startsWith(division.division_type === "world_cup" ? "WC-" : "CAS-"))) {
          const teamNumber = Number(measurement.team_ref.split("-")[1]);
          const team = teamRows.find((candidate) => candidate.team_number === teamNumber);
          if (!team) throw new Error(`équipe ${measurement.team_ref} absente`);
          const category = management.categoryRules.find((candidate) => candidate.division_id === division.id && candidate.code === measurement.category_code);
          if (!category) throw new Error(`catégorie ${measurement.category_code} absente`);
          const result = jsonBody((await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/field-operations`, { action: "measurement", divisionId: division.id, teamId: team.id, categoryRuleId: category.id, measurementKind: "mass", unit: "g", quantity: measurement.mass_grams, massGrams: measurement.mass_grams, objectCount: null, measurementMethod: "balance-synthetic", provenance: measurement.provenance_ref, sourceKind: "field_entry", sourceReference: measurement.provenance_ref, reason: "Mesure synthétique" }, [200, 201])).body);
          const measurementId = result.result?.id ?? result.result?.measurement_id;
          if (measurementId) await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/field-operations`, { action: "measurement_decision", divisionId: division.id, measurementId, decision: "certified", rejectionReason: null }, [200, 201]);
        }
        await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/field-operations`, { action: "phase", divisionId: division.id, phase: "closed", at: at(16), reason: "Clôture terrain synthétique", provenance: "fixture:phase" }, [200, 201]);
      }
    });

    const categoryRowsByDivision = new Map([wcDivision, casualDivision].map((division) => [division.id, management.categoryRules.filter((row) => row.division_id === division.id).sort((a, b) => a.display_order - b.display_order)]));
    const measuredTeamIds = new Map();
    const latestSubmissionIds = new Map();
    await runStep("sessions-saisie-soumission-arbitrage-correction", async () => {
      for (const division of [wcDivision, casualDivision]) {
        const teamRows = teamsByDivision.get(division.id);
        for (const team of teamRows) {
          const teamRef = `${division.division_type === "world_cup" ? "WC" : "CAS"}-${String(team.team_number).padStart(2, "0")}`;
          const sourceTeam = expectedTeam(teamRef);
          const measurements = measurementsFor(teamRef);
          if (!measurements.length) continue;
          measuredTeamIds.set(teamRef, team.id);
          const grant = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}/teams/${team.id}/access`, { method: "POST" }, [201])).body);
          const accessUrl = mustLocalAppUrl(grant.accessUrl);
          const accessResponse = await fetch(accessUrl, { redirect: "manual" });
          assert.equal(accessResponse.status, 303);
          const setCookie = accessResponse.headers.getSetCookie?.()[0] ?? accessResponse.headers.get("set-cookie");
          assert(setCookie, "la session d'équipe doit être matérialisée par un cookie");
          const cookie = setCookie.split(";", 1)[0];
          const form = jsonBody((await api(appUrl, "/api/spogomi/team-form", { headers: { cookie } }, [200])).body);
          assert.equal(form.team.id, team.id);
          const categoryRows = categoryRowsByDivision.get(division.id);
          const items = categoryRows.map((category) => {
            const measurement = measurements.find((candidate) => candidate.category_code === category.code);
            assert(measurement, `${teamRef}/${category.code}: mesure manquante`);
            return { categoryRuleId: category.id, measurementKind: "mass", unit: "g", quantity: measurement.mass_grams, massGrams: measurement.mass_grams, objectCount: null, measurementMethod: "balance-synthetic", provenance: measurement.provenance_ref, arbitrationComment: null };
          });
          const draftPayload = { submissionId: null, idempotencyKey: teamSubmissionIdempotencyKey(teamRef, 3), status: "draft", correctionReason: null, items };
          const draft = jsonBody((await api(appUrl, "/api/spogomi/team-form", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(draftPayload) }, [200])).body);
          assert(draft.submission?.id, `${teamRef}: brouillon absent`);
          const draftRetry = jsonBody((await api(appUrl, "/api/spogomi/team-form", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(draftPayload) }, [200])).body);
          assert.equal(draftRetry.already_processed, true, `${teamRef}: le retry doit être reconnu comme déjà traité`);
          assert.equal(draftRetry.submission?.id, draft.submission.id, `${teamRef}: retry idempotent doit conserver la soumission`);
          assert.equal(draftRetry.submission?.version, draft.submission.version, `${teamRef}: retry idempotent ne doit pas créer de nouvelle version`);
          const submissionPayload = { submissionId: draft.submission.id, idempotencyKey: teamSubmissionIdempotencyKey(teamRef), status: "submitted", correctionReason: null, items };
          const first = jsonBody((await api(appUrl, "/api/spogomi/team-form", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(submissionPayload) }, [200])).body);
          assert(first.submission?.id, `${teamRef}: soumission absente`);
          if (sourceTeam.team_ref === "CAS-01") {
            const correction = jsonBody((await api(appUrl, "/api/spogomi/team-form", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ submissionId: null, idempotencyKey: teamSubmissionIdempotencyKey(teamRef, 2), status: "submitted", correctionReason: "Correction contrôlée du relevé synthétique", items }) }, [200])).body);
            assert(Number(correction.submission?.version) > Number(first.submission.version));
            const audit = await supabase.from("spogomi_result_audit_events").select("action, details").eq("event_id", createdEventId).eq("team_id", team.id).order("created_at");
            assert.ifError(audit.error);
            assert(audit.data.some((row) => row.action === "corrected"));
          }
          const latest = await supabase.from("spogomi_result_submissions").select("id, status").eq("event_id", createdEventId).eq("team_id", team.id).eq("division_id", division.id).order("version", { ascending: false }).limit(1).single();
          assert.ifError(latest.error);
          latestSubmissionIds.set(teamRef, latest.data.id);
          const review = jsonBody((await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/results`, { teamId: team.id, submissionId: latest.data.id, divisionId: division.id, decision: "certified", reason: "Arbitrage synthétique" }, [200])).body);
          assert.equal(review.decision, "certified");
          await api(appUrl, `/api/spogomi/events/${createdEventId}/teams/${team.id}/access`, { method: "DELETE" }, [200]);
          const revoked = await api(appUrl, "/api/spogomi/team-form", { headers: { cookie } }, [401]);
          assert.equal(revoked.response.status, 401);
        }
      }
    });

    await runStep("refus-sans-session-et-sans-habilitation", async () => {
      const noSession = await api(appUrl, "/api/spogomi/team-form", {}, [401]);
      assert.equal(noSession.response.status, 401);
      if (observerUrl) {
        await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/reviewers`, { clerkId: observerId, role: "observer" }, [201]);
        observerServer = startApp({ port: 3011, userId: observerId, role: "benevole", database });
        runtimeServers.set(observerUrl, observerServer);
        try {
          await waitForLocalApp(observerUrl, { server: observerServer, getStartupOutput: () => observerServer?.getStartupOutput?.() ?? "" });
          const response = await api(observerUrl, `/api/spogomi/events/${createdEventId}/field-operations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "configure", divisionId: casualDivision.id, timezoneName: "Europe/Paris", regulationVersion: regulationFor(casualDivision).regulationVersion, officialStartAt: operationalInstantAt(operationalDate, 9), collectionLimitAt: null, sortingLimitAt: null, weighingStartAt: null, weighingEndAt: null, reason: "negative capability check", provenance: "fixture:negative" }) }, [403]);
          assert.equal(response.response.status, 403);
        } finally {
          await stopLocalApp(observerServer);
          observerServer = null;
        }
      }
    });

    await runStep("clôture-indépendante-sport-environnement", async () => {
      for (const division of [wcDivision, casualDivision]) {
        for (const team of teamsByDivision.get(division.id)) {
          const teamRef = `${division.division_type === "world_cup" ? "WC" : "CAS"}-${String(team.team_number).padStart(2, "0")}`;
          const measured = measuredTeamIds.has(teamRef);
          await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/closure`, { action: "decide", divisionId: division.id, teamId: team.id, status: measured ? "present_measured" : "excluded", sportEligible: measured, environmentalEligibility: measured ? "eligible" : "excluded", reason: measured ? "Mesures synthétiques certifiées" : "Aucune mesure initiale ; exclusion explicite de la simulation", decisionVersion: 1 }, [200]);
        }
      }
      const decisions = await supabase.from("spogomi_team_closure_decisions").select("team_id, division_id, status, sport_eligible, environmental_eligibility, decision_version").eq("event_id", createdEventId).eq("is_current", true);
      assert.ifError(decisions.error);
      assert.equal(decisions.data.length, 11);
      assert(decisions.data.every((row) => row.decision_version === 1));
    });

    await runStep("consolidation-environnementale-et-classements", async () => {
      const preview = jsonBody((await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/consolidation`, { action: "preview" }, [200])).body);
      assert.equal(preview.projection.readyForPublication, true);
      assert.equal(preview.projection.teamsIncluded, 8);
      await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/consolidation`, { action: "publish", sourceHash: preview.projection.sourceHash }, [200]);
      const rankings = jsonBody((await jsonApi(appUrl, `/api/spogomi/events/${createdEventId}/rankings`, {}, [200])).body);
      assert.equal(rankings.status, "published");
      assert.equal(rankings.divisions.length, 2);
    });

    let slug;
    await runStep("publication-publique-export-XLSX-et-projections", async () => {
      const current = jsonBody((await api(appUrl, `/api/spogomi/events/${createdEventId}`)).body);
      slug = current.event.event_slug;
      assert(slug);
      await api(appUrl, `/api/spogomi/events/${createdEventId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ publicVisibility: "published", publicResultsVisibility: "certified" }) }, [200]);
      const exported = await api(appUrl, `/api/spogomi/events/${createdEventId}/export.xlsx`, {}, [200]);
      const workbook = XLSX.read(Buffer.from(exported.body), { type: "buffer" });
      assert(workbook.SheetNames.length > 0);
      const exportText = workbook.SheetNames.map((name) => JSON.stringify(XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 }))).join(" ");
      assert(!exportText.includes("PLACE-"));
      const publicResponse = jsonBody((await api(appUrl, `/api/spogomi/public/events/${encodeURIComponent(slug)}`)).body);
      assert(publicResponse.results);
      const publicText = JSON.stringify(publicResponse.results);
      assert(publicText.includes("World Cup") || publicText.includes("world_cup"));
      assert(publicText.includes("Casual") || publicText.includes("casual"));
      assert(!publicText.includes("PLACE-"));
      assert(!publicText.includes("display_name"));
      const dbItems = await supabase.from("spogomi_result_items").select("submission_id, quantity, mass_grams, object_count, division_id, category_rule_id").eq("event_id", createdEventId);
      assert.ifError(dbItems.error);
      assert(dbItems.data.some((item) => Number(item.mass_grams) === 0 && Number(item.quantity) === 0));
      assert(dbItems.data.some((item) => Number(item.mass_grams) === 100 && item.object_count === null));
      for (const team of fixture.teams.filter((candidate) => candidate.expected_score !== null)) {
        const expected = measurementsFor(team.team_ref).reduce((sum, item) => {
          const division = fixture.divisions.find((candidate) => candidate.division_ref === team.division_ref);
          const category = division.categories.find((candidate) => candidate.code === item.category_code);
          return sum + item.mass_grams * category.points_per_kg / 1000;
        }, 0);
        assertNear(expected, team.expected_score, `${team.team_ref} score fixture`);
        const submissionId = latestSubmissionIds.get(team.team_ref);
        assert(submissionId, `${team.team_ref}: soumission courante absente`);
        const persistedScore = dbItems.data.filter((item) => item.submission_id === submissionId).reduce((sum, item) => {
          const category = management.categoryRules.find((candidate) => candidate.id === item.category_rule_id);
          assert(category, `${team.team_ref}: catégorie persistée absente`);
          return sum + Number(item.mass_grams) * Number(category.coefficient);
        }, 0);
        assertNear(persistedScore, team.expected_score, `${team.team_ref} score équipe persisté`);
      }
    });

    if (runBrowserScenario) await runStep("rendu-navigateur-authentifié-local", async () => {
      const { chromium } = await import("playwright");
      const { createRejectedCookieConsentStorageState } = await import("./browser-validation-consent.mjs");
      const browser = await chromium.launch({ headless: true });
      const storageState = createRejectedCookieConsentStorageState(appUrl);
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        ...(storageState ? { storageState } : {}),
      });
      try {
        const page = await context.newPage();
        await page.goto(`${appUrl}/spogomi/${encodeURIComponent(slug)}/espace`, { waitUntil: "domcontentloaded" });
        await assert.rejects(async () => page.getByText("Édition introuvable").waitFor({ state: "visible", timeout: 500 }), /timeout/i);
        await page.goto(`${appUrl}/spogomi/${encodeURIComponent(slug)}`, { waitUntil: "domcontentloaded" });
        await assert.rejects(async () => page.getByText("Édition introuvable").waitFor({ state: "visible", timeout: 500 }), /timeout/i);
        assert((await page.locator("body").innerText()).includes("DEMONSTRATION / NON OFFICIEL"));
      } finally {
        await context.close();
        await browser.close();
      }
    });
    else {
      steps.push({ name: "rendu-navigateur-authentifié-local", status: "NOT_RUN" });
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "browser_outcome=NOT_RUN\n");
      console.log(`SPOGOMI_BROWSER_STATUS: ${process.env.CMM_E2E_CAMPAIGN_STATUS === "SUSPENDED" ? "SUSPENDED / NOT_RUN" : "NOT_SELECTED / NOT_RUN"}`);
    }

    console.log(`EXECUTED_SPOGOMI_BUSINESS_INTEGRATION: Cachan mixed fixture completed with ${steps.filter((step) => step.status === "PASS").length} PASS steps.`);
  } finally {
    await stopLocalApp(observerServer);
    await stopLocalApp(ownerServer);
    if (createdEventId) {
      await supabase.from("spogomi_events").delete().eq("id", createdEventId);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("SPOGOMI_CACHAN_INTEGRATION_FAIL", error instanceof Error ? error.stack ?? error.message : String(error));
    console.log(`SPOGOMI_CACHAN_SUMMARY ${JSON.stringify(steps)}`);
    process.exitCode = 1;
  });
}
