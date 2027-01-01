import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  auditMigrationTree,
  findExplicitRetrySqlstateViolations,
  findNewRetrySqlstateViolations,
  findPublishedMigrationRewriteViolations,
  findLegacySpotsRuntimeSurfaceViolations,
} from "./audit-supabase-migration-trees.mjs";

it("rejects explicit retry SQLSTATEs while preserving business codes and native errors", () => {
  const inspect = (sql) => findExplicitRetrySqlstateViolations("example.sql", sql);
  assert.equal(inspect("raise exception 'stale' using errcode = '40001';").length, 1);
  assert.equal(inspect("raise exception using errcode := '40P01', message = 'stale';").length, 1);
  assert.equal(inspect("raise sqlstate '40001' using message = 'retry';").length, 1);
  assert.equal(inspect("raise exception using errcode = 'serialization_failure';").length, 1);
  assert.equal(inspect("raise deadlock_detected;").length, 1);
  assert.equal(inspect("raise exception using errcode = 'deadlock_detected';").length, 1);
  assert.deepEqual(inspect("-- raise exception 'stale' using errcode = '40001';\nraise exception 'stale' using errcode = 'PT409';"), []);
  assert.deepEqual(inspect("exception when serialization_failure then raise;"), []);
});

it("checks changed migrations without rejecting unchanged historical SQL", () => {
  const old = "raise exception 'stale' using errcode = '40001';";
  const baseline = createView({ [`apps/web/supabase/migrations/${publishedMigration}`]: `${old}\n` });
  const candidates = new Map([
    [publishedMigration, { content: `${old}\r\n` }],
    ["20260102000000_new.sql", { content: old }],
    ["20260103000000_safe.sql", { content: "raise exception 'stale' using errcode = 'PT409';" }],
  ]);
  assert.deepEqual(findNewRetrySqlstateViolations(candidates, baseline).map((entry) => entry.split(":")[0]), ["20260102000000_new.sql"]);
});

const auditScript = fileURLToPath(new URL("./audit-supabase-migration-trees.mjs", import.meta.url));
const publishedMigration = "20260101000000_published.sql";

function git(root, args, options = {}) {
  return execFileSync("git", args, { cwd: root, ...options });
}

function writeMigration(root, name, content) {
  const target = path.join(root, "apps", "web", "supabase", "migrations", name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function createMigrationRepository(t, entries = { [publishedMigration]: "published v1\n" }) {
  const root = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-migration-audit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  git(root, ["config", "user.name", "Codex migration audit"]);
  git(root, ["config", "user.email", "codex-migration-audit.invalid"]);
  for (const [name, content] of Object.entries(entries)) writeMigration(root, name, content);
  git(root, ["add", "--", "."]);
  git(root, ["commit", "-qm", "published migrations"]);
  return root;
}

function currentRef(root) {
  return git(root, ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

function runAudit(root, args = []) {
  const result = spawnSync(process.execPath, [auditScript, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function createView(files) {
  const entries = new Map(Object.entries(files));
  const directories = new Set();
  for (const file of entries.keys()) {
    const parts = file.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      directories.add(parts.slice(0, index).join("/"));
    }
  }

  return {
    exists: (relativePath) => entries.has(relativePath) || directories.has(relativePath),
    listFiles: (prefix) => [...entries.keys()].filter((file) => file.startsWith(`${prefix}/`)),
    readBinary: (relativePath) => Buffer.from(entries.get(relativePath), "utf8"),
  };
}

it("accepts the canonical migration tree when no root Supabase namespace exists", () => {
  const result = auditMigrationTree(
    createView({
      "apps/web/supabase/migrations/20260101000000_safe.sql": "-- canonical migration",
    }),
  );

  assert.equal(result.status, 0);
  assert.equal(result.canonicalCount, 1);
});

it("rejects a root Supabase migrations directory", () => {
  const result = auditMigrationTree(
    createView({
      "apps/web/supabase/migrations/20260101000000_safe.sql": "-- canonical migration",
      "supabase/migrations/20260102000000_forbidden.sql": "-- duplicate root tree",
    }),
  );

  assert.equal(result.status, 2);
  assert.match(result.error, /supabase\//);
});

it("rejects any other content under the root Supabase namespace", () => {
  const result = auditMigrationTree(
    createView({
      "apps/web/supabase/migrations/20260101000000_safe.sql": "-- canonical migration",
      "supabase/.temp/cli-latest": "generated CLI state",
    }),
  );

  assert.equal(result.status, 2);
  assert.match(result.error, /root Supabase namespace/);
});

it("allows a traceable historical restoration but rejects an unreviewed rewrite", () => {
  const baselineMigrations = new Map([
    ["20261013000006_spogomi_ticket_decision_consistency.sql", { content: "published bad definition" }],
  ]);
  const candidateMigrations = new Map([
    ["20261013000006_spogomi_ticket_decision_consistency.sql", { content: "published pre-rewrite definition" }],
  ]);

  assert.deepEqual(
    findPublishedMigrationRewriteViolations({
      baselineMigrations,
      candidateMigrations,
      historicalContentsByPath: new Map([
        ["20261013000006_spogomi_ticket_decision_consistency.sql", ["published bad definition", "published pre-rewrite definition"]],
      ]),
    }),
    [],
  );

  assert.match(
    findPublishedMigrationRewriteViolations({
      baselineMigrations,
      candidateMigrations: new Map([
        ["20261013000006_spogomi_ticket_decision_consistency.sql", { content: "unreviewed rewrite" }],
      ]),
      historicalContentsByPath: new Map([
        ["20261013000006_spogomi_ticket_decision_consistency.sql", ["published bad definition"]],
      ]),
    })[0],
    /published migration content changed/,
  );
});

it("accepts a historical restore by Git blob identity without reading historical contents", () => {
  const name = "20260101000000_published.sql";
  assert.deepEqual(
    findPublishedMigrationRewriteViolations({
      baselineMigrations: new Map([[name, { blobId: "current-blob", content: "published v2\n" }]]),
      candidateMigrations: new Map([[name, { blobId: "restored-blob", content: "published v1\n" }]]),
      historicalBlobIdsByPath: new Map([[name, new Set(["restored-blob"])]]),
    }),
    [],
  );
});

it("allows only an explicitly hashed bounded migration repair", () => {
  const name = "20260101000000_published.sql";
  const content = "bounded repair\n";
  const hash = createHash("sha256").update(content, "utf8").digest("hex");

  assert.deepEqual(
    findPublishedMigrationRewriteViolations({
      baselineMigrations: new Map([[name, { content: "published v1\n" }]]),
      candidateMigrations: new Map([[name, { content }]]),
      approvedRewriteHashes: new Map([[name, new Set([hash])]]),
    }),
    [],
  );
});

it("withdraws the failed 00024/00026 repair hashes from the approved guard", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.doesNotMatch(source, /2628f5923c39cfbcf5aa1398878517985d1c0ce80deb97ebd6a862f626b1a184/);
  assert.doesNotMatch(source, /fd19d17dfa2cce0ac10a8f2193c34a32e518b9a710bb8feb920e96f0f6a51f15/);
  assert.match(source, /e04593971d7c4bea0a89645d96d1c3c8ec409e1b5e4d9b75906d6bc98d1f310c/);
  assert.match(source, /5dcec92626543ce7aff34277db4d90220404bfabdfbb6ff99452fdf90a1fa09f/);
});

it("approves only the bounded 0008 syntax-repair hash", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261101000008_public_impact_butt_mass_provenance\.sql/);
  assert.match(source, /f1c80202cb180538c1b02f2cfd6307e188e1d66af77a324e7933f5fd102425ae/);
  assert.doesNotMatch(source, /0e2abd25c59534d9c2ba9ea727c5921d4a140fa638e1699ec2530a93eef9cfff/);
});

it("approves only the bounded pre-application territorial rewards repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261103000003_territorial_legend_rewards\.sql/);
  assert.match(source, /2d3659ad43e30688ad4e09a601e976bae9f6566dc02dc8aadfdbf72a17906192/);
  assert.doesNotMatch(source, /c69e9b3b6592fe3271ae5f297205fc675094f82385d5b1aeb33587620800709b/);
});

it("approves only the bounded pre-application projection revision repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261105000015_pedestrian_risk_projection_publication_revision\.sql/);
  assert.match(source, /af7e5dd0f3464de70445cc30fe5cb55b04bcf3bcdec7c16d861b5a6d257da48a/);
  assert.doesNotMatch(source, /dd7675f2808232612bb84987145729d94bb44b31802e9c20dfe9de233a9edeb9/);
});

it("approves only the bounded pre-application SPOGOMI signature repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261109152000_spogomi_terminal_admission_immutability_and_actor_context\.sql/);
  assert.match(source, /6ab6cf64c84f4967c2e0142fd5d314fe98bf1e24422017923cdd2f34005aae4a/);
  assert.doesNotMatch(source, /6bd027f71baf58e821045deb32a80b6730fc91a0c7b5b77dd11cdae1e2a577dd/);
});

it("approves only the exact pre-application SPOGOMI team-referee repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261124000005_spogomi_team_referee_assignments\.sql/);
  assert.match(source, /b1b574385b56eeb184c8d9faffe6a013c2f6ab6aa6141584648369d5129d88e1/);
  assert.doesNotMatch(source, /90f04df9393990395ecfe10c5ccb83873407360ac5bb0b6b080b732bc7d836ea/);
  assert.doesNotMatch(source, /dfac03aed90b74bf7af47b8a9ffe9c781c2278bc543bbcfa1808b4bd6d3cbab4/);
});

it("approves only the bounded PostgreSQL-compatible Personal AI migration repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261121000002_personal_ai_declarations\.sql/);
  assert.match(source, /5012f09206e06d8fb002967310899a3d483dd7ee6fd2b29fec78de0bc62c988b/);
  assert.match(source, /c000203d13129943003e61d804d64f9e9579fd3e7d11a092fa4fe42e94604540/);
  assert.match(source, /20261122000001_personal_ai_imports_atomic\.sql/);
  assert.match(source, /ae5b1fb64815c521f1bd12e9cdf9f9155afb8e90ded6a021959e14729618b7f5/);
  assert.match(source, /20261122000003_personal_ai_chat_usage_scenarios\.sql/);
  assert.match(source, /6d2b77237ddb77abfdd99ae297a913ba555e27e7b194294246e1582c194be255/);
  assert.match(source, /1c71f6951ef553317676d0d38a9b133fb9fc7a4a6b111b20363dfff3e52eba0f/);
  assert.match(source, /20261122000008_personal_ai_import_integrity\.sql/);
  assert.match(source, /ee1c38cc5604ee07370a582caf5393d37deb17b520674f08715052ee392a4e3b/);
  assert.doesNotMatch(source, /jsonb_object_length/);
});

it("approves only the exact repair for the published but unapplied Brigade Verte migration", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261129160000_reconcile_brigade_verte_historical_actions\.sql/);
  assert.match(source, /3d5dac960566b166fafbc654651cf465d0b5dd3b65372d69a31fa522d4889451/);
  assert.match(source, /4db026bed48cf077d6a0659ae7f780cf3bdabef9129aa05b5e5ab03ca9fa9499/);
});

it("approves only the isolated pre-application team-leader SQL repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20261209000001_action_attendance_team_leader_integrity\.sql/);
  assert.match(source, /26141c2ea0f3a6c4cac149d0ef7416ab515c05bd753a55bdadf2b583af53a934/);
  assert.doesNotMatch(source, /2839ca81a5a201ae07a0889665f3a853daf36ce5427b9b87e6d83affdf5fc84a/);
  assert.doesNotMatch(source, /a2318f1f13228940a4b4fdeaf2eb55492807fa1c1ce59a299d87707215c18fd3/);
});

it("approves only the exact pre-application formula_version replay repair", () => {
  const source = readFileSync(auditScript, "utf8");
  assert.match(source, /20270103000000_require_action_participant_totals\.sql/);
  assert.match(source, /aa64874fa480a67b47916d790502e84a2471e096378cfb3ffa36b76722871566/);
  assert.doesNotMatch(source, /ed9f0d51bf224a1bcd64f261945e91efc0ba0e4feee3cde3619a71b2cd8c5747/);
});

it("normalizes Buffer and UTF-8 string contents before comparing migrations", () => {
  const name = "20260101000000_published.sql";
  assert.deepEqual(
    findPublishedMigrationRewriteViolations({
      baselineMigrations: new Map([[name, { content: Buffer.from("published\n", "utf8") }]]),
      candidateMigrations: new Map([[name, { content: "published\n" }]]),
    }),
    [],
  );
});

it("accepts an unchanged staged index and ignores an unrelated dirty worktree", (t) => {
  const root = createMigrationRepository(t);
  const unchanged = runAudit(root, ["--staged"]);
  assert.equal(unchanged.status, 0, unchanged.stderr);

  writeMigration(root, "20260101000001_additive.sql", "-- additive migration\n");
  git(root, ["add", "--", "apps/web/supabase/migrations/20260101000001_additive.sql"]);
  writeMigration(root, publishedMigration, "unrelated unstaged rewrite\n");

  const staged = runAudit(root, ["--staged"]);
  assert.equal(staged.status, 0, staged.stderr);
  assert.match(staged.stdout, /published migration history/);
});

it("accepts a staged restoration of an exact historically published version", (t) => {
  const root = createMigrationRepository(t);
  writeMigration(root, publishedMigration, "published v2\n");
  git(root, ["add", "--", "."]);
  git(root, ["commit", "-qm", "published second version"]);

  writeMigration(root, publishedMigration, "published v1\n");
  git(root, ["add", "--", `apps/web/supabase/migrations/${publishedMigration}`]);

  const result = runAudit(root, ["--staged"]);
  assert.equal(result.status, 0, result.stderr);
});

it("rejects a staged rewrite with content absent from published history", (t) => {
  const root = createMigrationRepository(t);
  writeMigration(root, publishedMigration, "unreviewed novel rewrite\n");
  git(root, ["add", "--", `apps/web/supabase/migrations/${publishedMigration}`]);

  const result = runAudit(root, ["--staged"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /published migration content changed/);
});

it("rejects deletion of a published migration from the staged index", (t) => {
  const root = createMigrationRepository(t, {
    [publishedMigration]: "published v1\n",
    "20260101000001_survivor.sql": "-- survivor\n",
  });
  const target = path.join(root, "apps", "web", "supabase", "migrations", publishedMigration);
  rmSync(target);
  git(root, ["add", "-u", "--", `apps/web/supabase/migrations/${publishedMigration}`]);

  const result = runAudit(root, ["--staged"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /published migration deletion is not allowed/);
});

it("preserves immutable-history checks when comparing two Git refs", (t) => {
  const root = createMigrationRepository(t);
  const baseRef = currentRef(root);

  writeMigration(root, "20260101000001_additive.sql", "-- additive migration\n");
  git(root, ["add", "--", "."]);
  git(root, ["commit", "-qm", "candidate additive migration"]);
  const additiveRef = currentRef(root);
  const additiveResult = runAudit(root, [`--ref=${additiveRef}`, `--base-ref=${baseRef}`]);
  assert.equal(additiveResult.status, 0, additiveResult.stderr);

  writeMigration(root, publishedMigration, "unreviewed ref rewrite\n");
  git(root, ["add", "--", "."]);
  git(root, ["commit", "-qm", "candidate rewrite"]);
  const rewriteRef = currentRef(root);
  const rewriteResult = runAudit(root, [`--ref=${rewriteRef}`, `--base-ref=${baseRef}`]);
  assert.equal(rewriteResult.status, 2);
  assert.match(rewriteResult.stderr, /published migration content changed/);
});

function normalizeSql(sql) {
  return sql.replace(/\s+/g, " ");
}

it("accepts the PERF-01 SELECT-only spots policy alteration", () => {
  const migration = readFileSync(
    new URL(
      "../../apps/web/supabase/migrations/20260827120000_close_performance_advisor_rls_initplan_and_duplicate_indexes.sql",
      import.meta.url,
    ),
    "utf8",
  );

  assert.deepEqual(
    findLegacySpotsRuntimeSurfaceViolations(
      "20260827120000_close_performance_advisor_rls_initplan_and_duplicate_indexes.sql",
      normalizeSql(migration),
    ),
    [],
  );
});

it("still rejects reintroducing the legacy write function", () => {
  assert.equal(
    findLegacySpotsRuntimeSurfaceViolations(
      "fixture.sql",
      "create or replace function public.create_spot_with_progression(uuid) returns uuid;",
    ).length,
    1,
  );
});

it("rejects altering a legacy public.spots write policy", () => {
  assert.equal(
    findLegacySpotsRuntimeSurfaceViolations(
      "fixture.sql",
      "alter policy spots_insert_authenticated on public.spots using (true);",
    ).length,
    1,
  );
});

for (const [title, sql] of [
  ["CREATE POLICY FOR INSERT", "create policy spots_write on public.spots for insert with check (true);"],
  ["CREATE POLICY FOR UPDATE", "create policy spots_write on public.spots for update using (true);"],
  ["CREATE POLICY FOR ALL", "create policy spots_write on public.spots for all using (true);"],
  ["INSERT grant", "grant insert on table public.spots to anon;"],
  ["column UPDATE grant", "grant update (label) on table public.spots to authenticated;"],
  ["ALL privileges grant", "grant all privileges on public.spots to anon, authenticated;"],
]) {
  it(`rejects ${title} on public.spots for client roles`, () => {
    assert.equal(findLegacySpotsRuntimeSurfaceViolations("fixture.sql", normalizeSql(sql)).length, 1);
  });
}

it("keeps malformed grants rejected without scanning superlinearly", () => {
  const adversarialSql = normalizeSql(`grant ${"update ".repeat(20_000)} public.spots to anon;`);
  const startedAt = performance.now();
  const violations = findLegacySpotsRuntimeSurfaceViolations("fixture.sql", adversarialSql);
  const elapsedMs = performance.now() - startedAt;

  assert.deepEqual(violations, []);
  assert.ok(elapsedMs < 1_000, `bounded grant analysis took ${elapsedMs.toFixed(1)}ms`);
});
