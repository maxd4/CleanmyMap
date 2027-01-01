import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  createIndexRepositoryView,
  createRepositoryView,
  parseRepositoryRef,
} from "../checks/repository-view.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

const repoRoot = process.cwd();
const canonicalDir = "apps/web/supabase/migrations";
const forbiddenRootDir = "supabase";

const HISTORICAL_TEMPORARY_EXTENSION_MIGRATIONS = new Set([
  "20260819142956_temp_enable_pg_net_for_benchmark_fetch.sql",
  "20260819143518_temp_disable_pg_net_after_benchmark_fetch.sql",
  "20260819154147_temporary_enable_http_for_benchmark_image_bridge.sql",
  "20260825130153_disable_temporary_http_extension.sql",
]);

// These migrations are the only historical definitions of the legacy spots
// runtime surface. New migrations must not recreate the RPC or public write
// access after the archive-retirement migration.
const LEGACY_SPOTS_RUNTIME_SURFACE_HISTORICAL_ALLOWLIST = new Set([
  "20260402000001_initial_modern_schema.sql",
  "20260420000005_hardened_rls.sql",
  "20260501000023_atomic_operations.sql",
  "20260520200207_apply_remaining_supabase_advisory_hardening.sql",
  "20260605000006_optimize_rls_auth_initplan_and_sql_functions.sql",
]);

// Keep this allowlist empty unless a migration and its documented exception
// have been reviewed together. Temporary benchmark/debug extension actions do
// not belong in the canonical replayable schema history.
const EXTENSION_CASCADE_ALLOWLIST = new Map();

// These bounded migration repairs were approved after controlled review exposed
// executable SQL defects. The exact candidate hashes are documented in ADR-006;
// no other published migration rewrite is accepted.
const APPROVED_PUBLISHED_REWRITE_HASHES = new Map([
  // The protected convergence preflight blocked pending 20261226000034 on a
  // bulk UPDATE. Preserve old rows and hide individual sources in readers.
  ["20261226000034_ai_footprint_goal_contract.sql", new Set([
    "a445533227357c03baf8ef84483b3e7cdbe8a1ae818f29460a25dfd14522e6a4",
  ])],
  ["20261012000022_spogomi_ticket_roster_and_team_composition.sql", new Set(["c272820f66ff466d42d9c4dab0fdad685b482f54927fe1df9927233d6e7e9cf4"])],
  ["20261013000007_spogomi_post_lock_mutation_guards.sql", new Set(["f4ca930cce616753addfd047badb2b96448ad8aed665b92d68f44079fbe11f1d"])],
  ["20261030000024_action_need_offers.sql", new Set(["e04593971d7c4bea0a89645d96d1c3c8ec409e1b5e4d9b75906d6bc98d1f310c"])],
  ["20261030000026_action_need_offers_need_identity.sql", new Set(["5dcec92626543ce7aff34277db4d90220404bfabdfbb6ff99452fdf90a1fa09f"])],
  ["20261101000008_public_impact_butt_mass_provenance.sql", new Set(["f1c80202cb180538c1b02f2cfd6307e188e1d66af77a324e7933f5fd102425ae"])],
  ["20261103000003_territorial_legend_rewards.sql", new Set([
    "2d3659ad43e30688ad4e09a601e976bae9f6566dc02dc8aadfdbf72a17906192",
    "2ef23664006f25b7db0d2f5d2644e911d448e5a81db6dae982f02520c71916d6",
  ])],
  ["20261103000004_territorial_legend_rewards_contract.sql", new Set(["fffc07baed3480eacddd41309af6a9992040fa55734ff34e3f4f6e5555f5f4a1"])],
  ["20261104000001_territorial_legend_annual_campaigns.sql", new Set(["612a934ecf7c6c791cc6e8ba25c13d1ddd4674c4668f75ee60ec0990887d35da"])],
  ["20261104000007_territorial_legend_annual_integrity.sql", new Set(["91fdbcc048b60296fa32262543c5081e92d909d959ec40e481c059e839c9122d"])],
  ["20261105000015_pedestrian_risk_projection_publication_revision.sql", new Set(["af7e5dd0f3464de70445cc30fe5cb55b04bcf3bcdec7c16d861b5a6d257da48a"])],
  ["20261109152000_spogomi_terminal_admission_immutability_and_actor_context.sql", new Set(["6ab6cf64c84f4967c2e0142fd5d314fe98bf1e24422017923cdd2f34005aae4a"])],
  ["20261109000007_spogomi_registration_lifecycle_and_event_changes.sql", new Set(["4c4c97b463e167e67cc0889d82fa00c9bba1e0a936db05e0e6b98f545e60f297"])],
  ["20261121000002_personal_ai_declarations.sql", new Set([
    "5012f09206e06d8fb002967310899a3d483dd7ee6fd2b29fec78de0bc62c988b",
    "c000203d13129943003e61d804d64f9e9579fd3e7d11a092fa4fe42e94604540",
  ])],
  ["20261122000001_personal_ai_imports_atomic.sql", new Set(["ae5b1fb64815c521f1bd12e9cdf9f9155afb8e90ded6a021959e14729618b7f5"])],
  ["20261122000003_personal_ai_chat_usage_scenarios.sql", new Set([
    "6d2b77237ddb77abfdd99ae297a913ba555e27e7b194294246e1582c194be255",
    "1c71f6951ef553317676d0d38a9b133fb9fc7a4a6b111b20363dfff3e52eba0f",
  ])],
  ["20261122000008_personal_ai_import_integrity.sql", new Set(["ee1c38cc5604ee07370a582caf5393d37deb17b520674f08715052ee392a4e3b"])],
  ["20261124000005_spogomi_team_referee_assignments.sql", new Set(["b1b574385b56eeb184c8d9faffe6a013c2f6ab6aa6141584648369d5129d88e1"])],
  ["20261126000006_harden_external_action_sync_mandates_and_snapshots.sql", new Set(["7ef08a705ede9ba2f0fbaae72e0d02ee245de156b53b20a6aac349f5585f34ac"])],
  // The pending 20261209 migration failed replay because batch-local JSONB
  // variables were declared in the separate leader setter. This exact repair
  // moves those declarations into the batch function before first application.
  ["20261209000001_action_attendance_team_leader_integrity.sql", new Set(["26141c2ea0f3a6c4cac149d0ef7416ab515c05bd753a55bdadf2b583af53a934"])],
  // This published migration was still pending remotely; authorized SQL
  // execution reproduced repeated metadata and then a non-idempotent note
  // replacement. These exact repairs merge equal keys and remove old markers.
  ["20261129160000_reconcile_brigade_verte_historical_actions.sql", new Set([
    "3d5dac960566b166fafbc654651cf465d0b5dd3b65372d69a31fa522d4889451",
    "4db026bed48cf077d6a0659ae7f780cf3bdabef9129aa05b5e5ab03ca9fa9499",
  ])],
  // Pending migration 20261226000024 reintroduced a SECURITY-02 regression via
  // current_profile_active_role() in private.can_view_action_conversation().
  // Repaired pre-application per ADR-006 to restore Clerk-only admin authority.
  ["20261226000024_align_action_conversation_authz.sql", new Set([
    "56e0a163865bb6d24ea9a3e5192276a4cf204121a46dbba5cbfcaf40372b6d52",
  ])],
  // Pending migration 20261226000026 failed replay (SQLSTATE 42883, run 50053576319)
  // by calling private.action_collection_identity(actions, text) instead of a row helper,
  // and dropped organizationId + UUID validation. Repaired pre-application per ADR-006.
  ["20261226000026_unique_contributive_structure_identity.sql", new Set([
    "763846d9610b0d01351121c4cdebdb6342c523ca2470a9c85f6f96f8873256a2",
  ])],
  // Exact pre-application repair for the 42P13 replay failure documented in
  // ADR-006: restore formula_version without changing the existing return contract.
  ["20270103000000_require_action_participant_totals.sql", new Set([
    "aa64874fa480a67b47916d790502e84a2471e096378cfb3ffa36b76722871566",
  ])],
]);

function normalizeMigrationContent(content) {
  return Buffer.isBuffer(content) ? content.toString("utf8") : String(content);
}

function readCanonicalMigrations(view, { includeContent = true } = {}) {
  const files = view
    .listFiles(canonicalDir)
    .filter((file) => file.endsWith(".sql"))
    .map((file) => file.slice(`${canonicalDir}/`.length))
    .sort();

  return new Map(
    files.map((name) => {
      const path = `${canonicalDir}/${name}`;
      const blobId = view.blobId?.(path) ?? null;
      if (!includeContent) return [name, { blobId }];
      const content = normalizeMigrationContent(view.readBinary(path));
      const sha256 = crypto.createHash("sha256").update(content, "utf8").digest("hex");
      return [name, { blobId, content, sha256, size: Buffer.byteLength(content, "utf8") }];
    }),
  );
}

export function findPublishedMigrationRewriteViolations({
  baselineMigrations,
  candidateMigrations,
  historicalContentsByPath = new Map(),
  historicalBlobIdsByPath = new Map(),
  approvedRewriteHashes = new Map(),
}) {
  const violations = [];
  for (const [name, baseline] of baselineMigrations) {
    const candidate = candidateMigrations.get(name);
    if (!candidate) {
      violations.push(`${name}: published migration deletion is not allowed`);
      continue;
    }
    if (baseline.blobId && candidate.blobId && candidate.blobId === baseline.blobId) continue;
    const baselineContent = baseline.content === undefined ? null : normalizeMigrationContent(baseline.content);
    const candidateContent = candidate.content === undefined ? null : normalizeMigrationContent(candidate.content);
    if (baselineContent !== null && candidateContent !== null && candidateContent === baselineContent) continue;
    if (candidate.blobId && historicalBlobIdsByPath.get(name)?.has(candidate.blobId)) continue;
    const historicalContents = historicalContentsByPath.get(name) ?? [];
    if (candidateContent !== null && historicalContents.some((content) => normalizeMigrationContent(content) === candidateContent)) continue;
    if (candidateContent === null) {
      violations.push(`${name}: published migration content changed without a readable candidate blob`);
      continue;
    }
    const candidateHash = crypto.createHash("sha256").update(candidateContent, "utf8").digest("hex");
    if (approvedRewriteHashes.get(name)?.has(candidateHash)) continue;
    violations.push(
      `${name}: published migration content changed without restoring a previously published Git version`,
    );
  }
  return violations;
}

function readHistoricalMigrationBlobIds(repoRoot, baseRef, migrationNames) {
  const blobIdsByPath = new Map();
  for (const name of migrationNames) {
    const path = `${canonicalDir}/${name}`;
    const history = execFileSync(gitExecutable(), ["log", "--raw", "--no-abbrev", "--no-renames", "--full-history", "--format=", baseRef, "--", path], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const blobIds = new Set();
    for (const line of history.split(/\r?\n/)) {
      const match = line.match(/^:\d{6} \d{6} ([0-9a-f]+) ([0-9a-f]+) [A-Z]\d*(?:\t.*)?$/);
      if (!match) continue;
      for (const blobId of match.slice(1).filter((value) => !/^0+$/.test(value))) blobIds.add(blobId);
    }
    blobIdsByPath.set(name, blobIds);
  }
  return blobIdsByPath;
}

function auditPublishedMigrationRewrites({ repoRoot, baseRef, candidateRef, staged, candidateMigrations }) {
  const baselineMigrations = readCanonicalMigrations(createRepositoryView({ root: repoRoot, ref: baseRef }), { includeContent: false });
  const candidateView = staged
    ? null
    : createRepositoryView({ root: repoRoot, ref: candidateRef });
  const candidate = candidateMigrations ?? readCanonicalMigrations(candidateView);
  const changedMigrationNames = [...baselineMigrations.keys()].filter((name) => {
    const baseline = baselineMigrations.get(name);
    const next = candidate.get(name);
    return !next || !baseline.blobId || !next.blobId || next.blobId !== baseline.blobId;
  });
  const historicalBlobIdsByPath = readHistoricalMigrationBlobIds(
    repoRoot,
    baseRef,
    changedMigrationNames,
  );
  return findPublishedMigrationRewriteViolations({
    baselineMigrations,
    candidateMigrations,
    historicalBlobIdsByPath,
    approvedRewriteHashes: APPROVED_PUBLISHED_REWRITE_HASHES,
  });
}

function stripSqlComments(sql) {
  let output = "";
  let cursor = 0;
  while (cursor < sql.length) {
    const blockStart = sql.indexOf("/*", cursor);
    const lineStart = sql.indexOf("--", cursor);
    const nextStart = blockStart < 0 ? lineStart : lineStart < 0 ? blockStart : Math.min(blockStart, lineStart);
    if (nextStart < 0) {
      output += sql.slice(cursor);
      break;
    }
    output += sql.slice(cursor, nextStart);
    if (nextStart === lineStart) {
      const lineEnd = sql.indexOf("\n", nextStart + 2);
      cursor = lineEnd < 0 ? sql.length : lineEnd;
    } else {
      const blockEnd = sql.indexOf("*/", nextStart + 2);
      cursor = blockEnd < 0 ? sql.length : blockEnd + 2;
    }
  }
  return output;
}

// Inspect only newly introduced migration files. Historical migrations remain
// replayable, and native PostgreSQL serialization/deadlock errors propagate.
export function findExplicitRetrySqlstateViolations(name, sql) {
  const executable = stripSqlComments(sql);
  const raises = executable.matchAll(/\braise\s+(?:exception\b|(?:sqlstate|serialization_failure|deadlock_detected)\b)[^;]*;/gi);
  const violations = [];
  for (const [statement] of raises) {
    const code = statement.match(/\b(?:errcode\s*(?:=|:=)\s*|sqlstate\s+)'(40001|40P01|serialization_failure|deadlock_detected)'/i)?.[1]
      ?? statement.match(/^raise\s+(serialization_failure|deadlock_detected)\b/i)?.[1];
    if (code) violations.push(`${name}: explicit SQLSTATE ${code.toUpperCase()} may trigger automatic retries; use a business error code for permanent conflicts`);
  }
  return violations;
}

export function findNewRetrySqlstateViolations(candidateMigrations, baselineView) {
  const violations = [];
  for (const [name, migration] of candidateMigrations) {
    const file = `${canonicalDir}/${name}`;
    if (baselineView.exists(file) && baselineView.blobId?.(file) === migration.blobId && migration.blobId) continue;
    if (baselineView.exists(file)) {
      const baseline = normalizeMigrationContent(baselineView.readBinary(file));
      if (baseline.replaceAll("\r\n", "\n") === migration.content.replaceAll("\r\n", "\n")) continue;
    }
    violations.push(...findExplicitRetrySqlstateViolations(name, migration.content));
  }
  return violations;
}

export function findLegacySpotsRuntimeSurfaceViolations(name, normalizedSql) {
  const violations = [];

  if (
    /\b(?:create|alter)\s+(?:or\s+replace\s+)?function\s+public\.create_spot_with_progression\b/i.test(
      normalizedSql,
    )
  ) {
    violations.push(
      `${name}: create_spot_with_progression must not be reintroduced after legacy spots retirement`,
    );
  }

  const reintroducedWritePolicy = normalizedSql.split(";").some((statement) =>
    /\bcreate\s+policy\b/i.test(statement) &&
    /\bon\s+public\.spots\b/i.test(statement) &&
    /\bfor\s+(?:insert|update|all)\b/i.test(statement),
  );
  if (reintroducedWritePolicy) {
    violations.push(
      `${name}: public.spots INSERT/UPDATE policies must not be reintroduced after legacy spots retirement`,
    );
  }

  const alteredPolicyStatements = normalizedSql.split(";").filter((statement) =>
    /\balter\s+policy\b/i.test(statement) && /\bon\s+public\.spots\b/i.test(statement),
  );
  for (const statement of alteredPolicyStatements) {
    const policyName = statement.trim().split(/\s+/)[2]?.replaceAll('"', "").toLowerCase() ?? "";
    if (policyName !== "spots_service_select") {
      violations.push(
        `${name}: public.spots policies other than spots_service_select must not be altered after legacy spots retirement`,
      );
    }
  }

  for (const statement of normalizedSql.split(";")) {
    const trimmedStatement = statement.trim();
    const lowerStatement = trimmedStatement.toLowerCase();
    if (!lowerStatement.startsWith("grant ")) continue;

    const onIndex = lowerStatement.indexOf(" on ", "grant ".length);
    if (onIndex < 0) continue;

    const privileges = trimmedStatement
      .slice("grant ".length, onIndex)
      .split(/\s+/)
      .filter((privilege) => !["privilege", "privileges"].includes(privilege.toLowerCase()))
      .join(" ")
      .split(",")
      .map((privilege) => {
        const trimmedPrivilege = privilege.trim();
        if (!trimmedPrivilege.endsWith(")")) return trimmedPrivilege.toLowerCase();

        const openParenthesis = trimmedPrivilege.lastIndexOf("(");
        const inner = openParenthesis < 0 ? "" : trimmedPrivilege.slice(openParenthesis + 1, -1);
        return openParenthesis >= 0 && !inner.includes(")")
          ? trimmedPrivilege.slice(0, openParenthesis).trim().toLowerCase()
          : trimmedPrivilege.toLowerCase();
      });

    let targetStart = onIndex + " on ".length;
    if (lowerStatement.startsWith("table ", targetStart)) targetStart += "table ".length;
    if (!lowerStatement.startsWith("public.spots", targetStart)) continue;

    const rolesStart = targetStart + "public.spots".length;
    const rolesTail = trimmedStatement.slice(rolesStart).trimStart();
    if (!rolesTail.toLowerCase().startsWith("to ")) continue;
    const roles = rolesTail.slice(2).trimStart().toLowerCase();
    const hasWritePrivilege = privileges.some((privilege) =>
      ["all", "insert", "update", "delete", "truncate", "references", "trigger"].includes(
        privilege,
      ),
    );

    if (hasWritePrivilege && /\banon\b|\bauthenticated\b/.test(roles)) {
      violations.push(
        `${name}: public.spots write grants to anon/authenticated are not allowed after legacy spots retirement`,
      );
    }
  }

  return violations;
}

export function auditMigrationTree(view) {
  if (!view.exists(canonicalDir)) {
    return { status: 1, error: `Supabase migration audit failed: missing ${canonicalDir}` };
  }
  if (view.exists(forbiddenRootDir)) {
    return {
      status: 2,
      error: [
        "Supabase migration audit failed: the deprecated root Supabase namespace exists:",
        `- ${forbiddenRootDir}/`,
        "Remove the root namespace and use apps/web/supabase/migrations/ as the only editable migration source.",
      ].join("\n"),
    };
  }

  const canonical = readCanonicalMigrations(view);
  const duplicateVersions = [];
  const versions = new Map();
  for (const name of canonical.keys()) {
    const version = name.match(/^(\d+)_/)?.[1];
    if (!version) continue;
    const names = versions.get(version) ?? [];
    names.push(name);
    versions.set(version, names);
  }
  for (const [version, names] of versions) {
    if (names.length > 1) duplicateVersions.push(`${version}: ${names.join(", ")}`);
  }

  if (duplicateVersions.length > 0) {
    return { status: 2, canonicalCount: canonical.size, duplicateVersions, canonicalMigrations: canonical };
  }

  const migrationGuardViolations = [];
  for (const [name, migration] of canonical) {
    const executableSql = stripSqlComments(migration.content);
    const normalizedSql = executableSql.replace(/\s+/g, " ");
    const hasExtensionOperation = /\b(?:create|drop)\s+extension\b/i.test(executableSql);
    const hasCascadeDrop = /\bdrop\s+extension\b[^;]*\bcascade\b/i.test(executableSql);
    const hasTemporaryMarker = /(?:temp(?:orary)?|benchmark|debug)/i.test(`${name}\n${migration.content}`);

    if (hasCascadeDrop && !EXTENSION_CASCADE_ALLOWLIST.has(name)) {
      migrationGuardViolations.push(`${name}: DROP EXTENSION ... CASCADE is not allowed without a documented allowlist entry`);
    }
    if (hasExtensionOperation && hasTemporaryMarker) {
      migrationGuardViolations.push(`${name}: temporary/benchmark/debug extension operations are not replayable schema migrations`);
    }
    if (HISTORICAL_TEMPORARY_EXTENSION_MIGRATIONS.has(name)) {
      if (executableSql.trim().length > 0) {
        migrationGuardViolations.push(`${name}: historical temporary extension migration must remain a documented no-op`);
      } else if (!/historical no-op/i.test(migration.content)) {
        migrationGuardViolations.push(`${name}: historical no-op must document migration-history alignment`);
      }
    }
    if (!LEGACY_SPOTS_RUNTIME_SURFACE_HISTORICAL_ALLOWLIST.has(name)) {
      migrationGuardViolations.push(...findLegacySpotsRuntimeSurfaceViolations(name, normalizedSql));
    }
  }

  return { status: migrationGuardViolations.length > 0 ? 2 : 0, canonicalCount: canonical.size, migrationGuardViolations, canonicalMigrations: canonical };
}

function main() {
  const auditStartedAt = performance.now();
  const ref = parseRepositoryRef();
  const staged = process.argv.includes("--staged");
  const baseArgument = process.argv.find((value) => value.startsWith("--base-ref="));
  const baseRef = baseArgument ? baseArgument.slice("--base-ref=".length) : null;
  const retryBaseArgument = process.argv.find((value) => value.startsWith("--retry-base-ref="));
  const retryBaseRef = retryBaseArgument?.slice("--retry-base-ref=".length) || null;
  if (staged && (ref || baseRef)) {
    console.error("Supabase migration audit failed: --staged cannot be combined with Git refs.");
    process.exitCode = 2;
    return;
  }
  const view = staged
    ? createIndexRepositoryView(repoRoot)
    : createRepositoryView({ root: repoRoot, ref });
  const stagedMigrationCount = staged ? view.listFiles(canonicalDir).filter((file) => file.endsWith(".sql")).length : null;
  console.error(`[migration-audit] checking ${staged ? `${stagedMigrationCount} staged migrations` : (ref ? `Git ref ${ref}` : "working tree")}...`);
  const result = auditMigrationTree(view);
  console.error(`[migration-audit] checked ${result.canonicalCount ?? 0} canonical migrations in ${Math.round(performance.now() - auditStartedAt)} ms`);
  if (result.error) {
    console.error(result.error);
    process.exitCode = result.status;
    return;
  }
  console.log("Supabase migration tree audit");
  console.log(`- canonical files: ${result.canonicalCount}`);
  console.log("- root mirror: absent");
  console.log(`- duplicate versions: ${result.duplicateVersions?.length ?? 0}`);
  if (result.duplicateVersions?.length) {
    console.error("\nDuplicate Supabase migration versions:");
    for (const duplicate of result.duplicateVersions) console.error(`- ${duplicate}`);
    process.exitCode = 2;
    return;
  }
  if (result.migrationGuardViolations.length > 0) {
    console.error("\nSupabase migration governance violations:");
    for (const violation of result.migrationGuardViolations) console.error(`- ${violation}`);
    process.exitCode = 2;
    return;
  }
  if (staged || baseRef || retryBaseRef) {
    const baselineView = createRepositoryView({ root: repoRoot, ref: staged ? "HEAD" : retryBaseRef || baseRef });
    const retryViolations = findNewRetrySqlstateViolations(result.canonicalMigrations, baselineView);
    if (retryViolations.length) {
      console.error("\nExplicit retry SQLSTATE violations in changed migrations:");
      for (const violation of retryViolations) console.error(`- ${violation}`);
      process.exitCode = 2;
      return;
    }
    console.log("- explicit retry SQLSTATEs in changed migrations: none");
  }
  if (staged || baseRef) {
    const historyStartedAt = performance.now();
    console.error("[migration-audit] comparing published migration history...");
    const rewriteViolations = auditPublishedMigrationRewrites({
      repoRoot,
      baseRef: staged ? "HEAD" : baseRef,
      candidateRef: ref,
      staged,
      candidateMigrations: result.canonicalMigrations,
    });
    console.error(`[migration-audit] history comparison completed in ${Math.round(performance.now() - historyStartedAt)} ms`);
    if (rewriteViolations.length > 0) {
      console.error("\nPublished Supabase migration rewrite violations:");
      for (const violation of rewriteViolations) console.error(`- ${violation}`);
      process.exitCode = 2;
      return;
    }
    console.log(staged ? "- published migration history: staged changes preserve a Git-published version" : "- published migration history: candidate preserves Git-published versions");
  }
  console.log(`\nOnly apps/web/supabase/migrations/ is editable${ref ? ` for ref ${ref}` : ""}.`);
}

if (process.argv[1] && process.argv[1].endsWith("audit-supabase-migration-trees.mjs")) {
  main();
}
