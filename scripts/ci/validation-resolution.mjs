import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const TEST_SUFFIXES = Object.freeze([
  ".test.ts",
  ".test.tsx",
  ".spec.ts",
  ".spec.tsx",
]);

/**
 * Contracts that are intentionally not co-located with the migration which
 * they protect. Keep this registry explicit so DEVELOPMENT never falls back to all
 * Vitest or all script tests for a small database change.
 */
const MIGRATION_CONTRACT_REGISTRY = Object.freeze([
  Object.freeze({
    family: "community_subscriptions",
    migrationPattern: /community[_-]subscriptions/i,
    vitestTests: Object.freeze(["supabase/migration-contracts/community-subscriptions-migration.test.ts"]),
  }),
  Object.freeze({
    family: "action_registrations",
    migrationPattern: /action[_-]registrations/i,
    scriptTests: Object.freeze(["scripts/checks/action-registrations-contract.test.mjs"]),
  }),
  Object.freeze({
    family: "action_conversations",
    migrationPattern: /action[_-]conversations?/i,
    vitestTests: Object.freeze(["src/lib/chat/action-conversations-migration.test.ts"]),
  }),
  Object.freeze({
    family: "action_backup_restore",
    migrationPattern: /action[_-]backup[_-]restore/i,
    vitestTests: Object.freeze(["src/lib/supabase/migration-contracts/action-backup-restore-migration.test.ts"]),
  }),
  Object.freeze({
    family: "action_message_references",
    migrationPattern: /action[_-]message[_-]references?/i,
    vitestTests: Object.freeze(["src/lib/chat/action-message-reference-migration.test.ts"]),
  }),
  Object.freeze({
    family: "dm_inbox",
    migrationPattern: /dm[_-]inbox/i,
    vitestTests: Object.freeze(["src/lib/chat/dm-inbox-migration.test.ts"]),
  }),
  Object.freeze({
    family: "feedback_private_reply",
    migrationPattern: /feedback[_-]private[_-]reply/i,
    vitestTests: Object.freeze(["src/lib/chat/feedback-private-reply-migration.test.ts"]),
  }),
  Object.freeze({
    family: "territory_context",
    migrationPattern: /territory[_-]context/i,
    vitestTests: Object.freeze(["src/lib/supabase/territory-context-migration.test.ts"]),
  }),
  Object.freeze({
    family: "supabase_security_advisors",
    migrationPattern: /security|privileg|rls|advisor/i,
    vitestTests: Object.freeze(["src/lib/supabase/supabase-security-advisors.test.ts"]),
  }),
  Object.freeze({
    family: "chat_message_write_boundaries",
    migrationPattern: /chat[_-]message[_-]write[_-]boundaries/i,
    vitestTests: Object.freeze(["src/lib/chat/chat-message-write-boundaries-migration.test.ts"]),
  }),
]);

function toRepositoryPath(file) {
  return path.join(REPOSITORY_ROOT, ...file.split("/"));
}

function isWebTestPath(file) {
  return /^apps\/web\/src\/.*\.(test|spec)\.(ts|tsx)$/.test(file);
}

function getSiblingCandidates(file) {
  const extension = path.extname(file);
  const source = file.slice(0, -extension.length);
  return TEST_SUFFIXES.map((suffix) => `${source}${suffix}`);
}

function fileExists(file, existingFiles) {
  if (existingFiles) return existingFiles.has(file);
  return fs.existsSync(toRepositoryPath(file));
}

/**
 * Resolve only co-located tests for changed Web sources. The optional file
 * set makes the resolver deterministic for planner tests and candidate views.
 */
export function resolveAssociatedWebTestFiles(changedFiles = [], { existingFiles } = {}) {
  const normalizedExisting = existingFiles
    ? new Set([...existingFiles].map((file) => String(file).replaceAll("\\", "/")))
    : undefined;
  const resolved = new Set();

  for (const rawFile of changedFiles) {
    const file = String(rawFile).replaceAll("\\", "/").replace(/^\.\//, "");
    if (!file.startsWith("apps/web/src/") || !/\.(ts|tsx)$/.test(file)) continue;
    if (isWebTestPath(file)) {
      if (fileExists(file, normalizedExisting)) {
        resolved.add(file.slice("apps/web/".length));
      }
      continue;
    }
    for (const candidate of getSiblingCandidates(file)) {
      if (fileExists(candidate, normalizedExisting)) {
        resolved.add(candidate.slice("apps/web/".length));
      }
    }
  }

  return [...resolved].sort((left, right) => left.localeCompare(right, "en"));
}

export function resolveAssociatedMobileTestFiles(changedFiles = [], { existingFiles } = {}) {
  const normalizedExisting = existingFiles
    ? new Set([...existingFiles].map((file) => String(file).replaceAll("\\", "/")))
    : undefined;
  const resolved = new Set();
  for (const rawFile of changedFiles) {
    const file = String(rawFile).replaceAll("\\", "/").replace(/^\.\//, "");
    if (!file.startsWith("apps/mobile/") || !/\.(ts|tsx|js|jsx)$/.test(file)) continue;
    if (/(\.test|\.spec)\.(ts|tsx|js|jsx)$/.test(file)) {
      if (fileExists(file, normalizedExisting)) resolved.add(file);
      continue;
    }
    const extension = path.extname(file);
    const source = file.slice(0, -extension.length);
    for (const suffix of [".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx", ".test.js", ".test.jsx", ".spec.js", ".spec.jsx"]) {
      const candidate = `${source}${suffix}`;
      if (fileExists(candidate, normalizedExisting)) resolved.add(candidate);
    }
  }
  return [...resolved].sort((left, right) => left.localeCompare(right, "en"));
}

export function resolveAssociatedPythonTestFiles(changedFiles = [], { existingFiles } = {}) {
  const normalizedExisting = existingFiles
    ? new Set([...existingFiles].map((file) => String(file).replaceAll("\\", "/")))
    : undefined;
  const resolved = new Set();
  for (const rawFile of changedFiles) {
    const file = String(rawFile).replaceAll("\\", "/").replace(/^\.\//, "");
    if (!/^maintenance\/python\/(src|scripts|tests)\/.*\.py$/.test(file)) continue;
    if (file.startsWith("maintenance/python/tests/")) {
      if (fileExists(file, normalizedExisting)) resolved.add(file);
      continue;
    }
    const name = path.basename(file, ".py");
    const candidate = `maintenance/python/tests/test_${name}.py`;
    if (fileExists(candidate, normalizedExisting)) resolved.add(candidate);
  }
  return [...resolved].sort((left, right) => left.localeCompare(right, "en"));
}

function isScriptTestPath(file) {
  return /^((?:scripts|apps\/web\/scripts)\/.*)\.(test|spec)\.(?:mjs|js|ts|tsx)$/.test(file);
}

function getScriptTestCandidates(file) {
  const extension = path.extname(file);
  const source = file.slice(0, -extension.length);
  return [
    `${source}.test.mjs`,
    `${source}.test.js`,
    `${source}.test.ts`,
    `${source}.test.tsx`,
  ];
}

/**
 * Resolve only directly associated script tests for DEVELOPMENT. FULL owns the
 * complete script suite; DEVELOPMENT must never fan out to all script tests merely
 * because one script changed.
 */
export function resolveAssociatedScriptTestFiles(changedFiles = [], { existingFiles } = {}) {
  const normalizedExisting = existingFiles
    ? new Set([...existingFiles].map((file) => String(file).replaceAll("\\", "/")))
    : undefined;
  const resolved = new Set();

  for (const rawFile of changedFiles) {
    const file = String(rawFile).replaceAll("\\", "/").replace(/^\.\//, "");
    if (!file.startsWith("scripts/") && !file.startsWith("apps/web/scripts/")) continue;
    if (isScriptTestPath(file)) {
      if (fileExists(file, normalizedExisting)) resolved.add(file);
      continue;
    }
    for (const candidate of getScriptTestCandidates(file)) {
      if (fileExists(candidate, normalizedExisting)) resolved.add(candidate);
    }
  }

  return [...resolved].sort((left, right) => left.localeCompare(right, "en"));
}

export function resolveMigrationContracts(changedFiles = []) {
  const matched = new Map();
  for (const rawFile of changedFiles) {
    const file = String(rawFile).replaceAll("\\", "/").replace(/^\.\//, "");
    if (!file.startsWith("apps/web/supabase/migrations/")) continue;
    for (const entry of MIGRATION_CONTRACT_REGISTRY) {
      if (!entry.migrationPattern.test(file)) continue;
      const current = matched.get(entry.family) ?? {
        family: entry.family,
        scriptTests: new Set(),
        vitestTests: new Set(),
      };
      for (const testFile of entry.scriptTests ?? []) current.scriptTests.add(testFile);
      for (const testFile of entry.vitestTests ?? []) current.vitestTests.add(testFile);
      matched.set(entry.family, current);
    }
  }

  return [...matched.values()]
    .map((entry) => ({
      family: entry.family,
      scriptTests: [...entry.scriptTests].sort((left, right) => left.localeCompare(right, "en")),
      vitestTests: [...entry.vitestTests].sort((left, right) => left.localeCompare(right, "en")),
    }))
    .sort((left, right) => left.family.localeCompare(right.family));
}
