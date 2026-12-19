#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { sanitizeLogValue } from "../security/safe-log-value.mjs";

const DEFAULT_PAGE_SIZE = 500;
const DEFAULT_OUTPUT_BASE = join("artifacts", "audits", "clerk-supabase-audit");
// This is a closed projection of normalized timestamps, safe integer counters,
// booleans and allowlisted projection statuses. Keep it sanitized while
// allowing the complete JSON summary through; external values keep 256.
const AUDIT_SUMMARY_MAX_LOG_LENGTH = 2048;
const CLERK_API_BASE = "https://api.clerk.com/v1";
const ENV_FILE_CANDIDATES = [
  join(process.cwd(), "apps", "web", ".env.local"),
  join(process.cwd(), "apps", "web", ".env.vercel.local"),
  join(process.cwd(), "apps", "web", ".env.production.local"),
  join(process.cwd(), ".env.local"),
];

const ROLE_ALIASES_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../apps/web/src/lib/auth/role-aliases.json",
);
const ROLE_ALIASES = new Map(
  Object.entries(JSON.parse(readFileSync(ROLE_ALIASES_PATH, "utf8"))),
);

const BASE_PROFILE_SELECT = [
  "id",
  "display_name",
  "role_label",
  "active_role_label",
  "handle",
  "paris_arrondissement",
  "avatar_url",
  "created_at",
  "updated_at",
];
const OPTIONAL_PROFILE_PROJECTION_COLUMNS = [
  "role_projection_source",
  "role_projection_synced_at",
];

export function parseArgs(argv) {
  const options = {
    limit: DEFAULT_PAGE_SIZE,
    out: DEFAULT_OUTPUT_BASE,
  };

  for (const arg of argv.slice(2)) {
    if (arg.startsWith("--limit=")) {
      options.limit = Number(arg.slice("--limit=".length));
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
    }
  }

  return options;
}

export function parseDotEnv(content) {
  const env = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }

  return env;
}

export async function loadEnvFiles(fileCandidates = ENV_FILE_CANDIDATES) {
  const merged = {};
  for (const filePath of fileCandidates) {
    if (!existsSync(filePath)) {
      continue;
    }
    const text = await readFile(filePath, "utf8");
    const parsed = parseDotEnv(text);
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string" || value.trim().length === 0) {
        continue;
      }
      if (!(key in merged)) {
        merged[key] = value;
      }
    }
  }
  return merged;
}

export function resolveEnvValue(key, fileEnv, runtimeEnv = process.env) {
  const runtime = runtimeEnv[key];
  if (typeof runtime === "string" && runtime.trim().length > 0) {
    return runtime.trim();
  }

  const fileValue = fileEnv[key];
  if (typeof fileValue === "string" && fileValue.trim().length > 0) {
    return fileValue.trim();
  }

  return null;
}

function normalizeRole(input) {
  const normalized = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (!normalized) {
    return null;
  }
  return ROLE_ALIASES.get(normalized) ?? null;
}

function normalizeCanonicalRole(input) {
  const normalized = typeof input === "string" ? input.trim().toLowerCase() : "";
  return [
    "benevole",
    "coordinateur",
    "scientifique",
    "entreprise",
    "elu",
    "admin",
    "max",
  ].includes(normalized)
    ? normalized
    : null;
}

function extractRole(metadata) {
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  return normalizeCanonicalRole(metadata.role);
}

function extractLegacyPrivilegedRoles(...metadataSources) {
  const roles = new Set();
  for (const metadata of metadataSources) {
    if (!metadata || typeof metadata !== "object") continue;
    for (const key of ["profile", "role"]) {
      const role = normalizeRole(metadata[key]);
      if (role === "admin" || role === "elu" || role === "max") roles.add(role);
    }
  }
  return [...roles].sort((left, right) => left.localeCompare(right, "en"));
}

function extractActiveRole(...metadataSources) {
  for (const metadata of metadataSources) {
    if (!metadata || typeof metadata !== "object") {
      continue;
    }
    for (const key of ["activeRole", "activeProfile"]) {
      const role = normalizeRole(metadata[key]);
      if (role) {
        return role;
      }
    }
  }
  return null;
}

export function resolveStoredActiveRole({ metadataActiveRole, storedRole }) {
  const switchableRoles = {
    benevole: ["benevole", "coordinateur", "scientifique", "entreprise"],
    coordinateur: ["benevole", "coordinateur", "scientifique", "entreprise"],
    scientifique: ["benevole", "coordinateur", "scientifique", "entreprise"],
    entreprise: ["benevole", "coordinateur", "scientifique", "entreprise"],
    elu: ["benevole", "coordinateur", "scientifique", "entreprise", "elu"],
    admin: ["benevole", "coordinateur", "scientifique", "entreprise", "admin"],
    max: ["benevole", "coordinateur", "scientifique", "entreprise", "elu", "admin", "max"],
  };
  const candidate = normalizeRole(metadataActiveRole);
  return candidate && switchableRoles[storedRole]?.includes(candidate)
    ? candidate
    : storedRole;
}

function extractBadgeIds(metadata) {
  if (!metadata || typeof metadata !== "object") {
    return [];
  }

  const badges = metadata.badges;
  if (!Array.isArray(badges)) {
    return [];
  }

  return badges
    .filter((value) => typeof value === "string")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 0);
}

function getPrimaryEmail(user) {
  return (
    user?.primaryEmailAddress?.emailAddress ??
    user?.primary_email_address?.email_address ??
    user?.emailAddresses?.[0]?.emailAddress ??
    user?.emailAddresses?.[0]?.email_address ??
    user?.email_addresses?.[0]?.email_address ??
    user?.email_address ??
    ""
  );
}

function isPrimaryEmailVerified(user) {
  const primaryId = user?.primary_email_address_id ?? user?.primaryEmailAddressId ?? null;
  const addresses = user?.email_addresses ?? user?.emailAddresses ?? [];
  const primary = primaryId
    ? addresses.find((address) => address?.id === primaryId)
    : user?.primaryEmailAddress ?? user?.primary_email_address ?? addresses[0];
  return primary?.verification?.status === "verified";
}

function asIso(value) {
  if ((value ?? null) === null || value === "") {
    return "";
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
  }
  return String(value);
}

function csvEscape(value) {
  if ((value ?? null) === null) {
    return "";
  }
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export function resolveStoredRoleLabel({
  metadataRole,
  userId,
  imuOwnerUserId,
}) {
  const normalizedRole = normalizeCanonicalRole(metadataRole);
  if (normalizedRole === "max") {
    return typeof userId === "string" && userId.trim() === (imuOwnerUserId ?? "").trim()
      ? "max"
      : "benevole";
  }
  return normalizedRole ?? "benevole";
}

function collectUserIdsFromRows(rows, key) {
  const ids = new Set();
  for (const row of rows) {
    const value = row?.[key];
    if (typeof value === "string" && value.trim().length > 0) {
      ids.add(value.trim());
    }
  }
  return ids;
}

function countRowsByUserId(rows, key) {
  const counts = new Map();
  for (const row of rows) {
    const userId = row?.[key];
    if (typeof userId !== "string" || userId.trim().length === 0) {
      continue;
    }
    const normalized = userId.trim();
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  return counts;
}

function mergeSets(...sets) {
  const output = new Set();
  for (const set of sets) {
    for (const value of set) {
      output.add(value);
    }
  }
  return output;
}

export async function fetchClerkUsers(secretKey, limit, fetchImpl = fetch) {
  const users = [];
  let offset = 0;
  let totalCount = null;

  while (true) {
    const url = new URL(`${CLERK_API_BASE}/users`);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("offset", String(offset));

    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Clerk API ${response.status} ${response.statusText}: ${body}`);
    }

    const page = await response.json();
    const data = Array.isArray(page)
      ? page
      : Array.isArray(page?.data)
        ? page.data
        : Array.isArray(page?.users)
          ? page.users
          : null;

    if (!data) {
      throw new Error("Clerk API response malformed: expected an array, data array or users array.");
    }

    if (typeof page?.total_count === "number") {
      totalCount = page.total_count;
    } else if (typeof page?.totalCount === "number") {
      totalCount = page.totalCount;
    }

    users.push(
      ...data.map((user) => {
        const publicMetadata = user.publicMetadata ?? user.public_metadata ?? {};
        const privateMetadata = user.privateMetadata ?? user.private_metadata ?? {};
        const unsafeMetadata = user.unsafeMetadata ?? user.unsafe_metadata ?? {};
        return {
          id: user.id ?? "",
          username: user.username ?? "",
          firstName: user.firstName ?? user.first_name ?? "",
          lastName: user.lastName ?? user.last_name ?? "",
          primaryEmail: getPrimaryEmail(user),
          createdAt: asIso(user.createdAt ?? user.created_at),
          updatedAt: asIso(user.updatedAt ?? user.updated_at),
          lastSignInAt: asIso(user.lastSignInAt ?? user.last_sign_in_at),
          publicMetadata,
          privateMetadata,
          unsafeMetadata,
          metadataRole: extractRole(publicMetadata),
          legacyPrivilegedMetadata: extractLegacyPrivilegedRoles(
            { profile: publicMetadata.profile },
            privateMetadata,
            unsafeMetadata,
          ),
          primaryEmailVerified: isPrimaryEmailVerified(user),
          metadataActiveRole: extractActiveRole(publicMetadata, privateMetadata),
          metadataBadgeIds: Array.from(
            new Set([
              ...extractBadgeIds(publicMetadata),
              ...extractBadgeIds(privateMetadata),
            ]),
          ),
          avatarUrl: user.imageUrl ?? user.image_url ?? user.profile_image_url ?? "",
          externalId: user.externalId ?? user.external_id ?? "",
        };
      }),
    );

    if (data.length < limit) {
      break;
    }
    offset += limit;
  }

  return { users, totalCount };
}

export async function fetchAllRows(supabase, { schema = "public", table, select, orderColumn }) {
  const rows = [];
  let from = 0;

  while (true) {
    const to = from + DEFAULT_PAGE_SIZE - 1;
    const client = schema === "public" ? supabase : supabase.schema(schema);
    let query = client.from(table).select(select).range(from, to);
    if (orderColumn) {
      query = query.order(orderColumn, { ascending: false });
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`${schema}.${table} fetch failed: ${error.message}`);
    }

    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < DEFAULT_PAGE_SIZE) {
      break;
    }
    from += DEFAULT_PAGE_SIZE;
  }

  return rows;
}

function isMissingProfileColumnError(error) {
  return error?.code === "42703"
    || error?.code === "PGRST204"
    || /column .* does not exist|could not find the ['\"]?.*['\"]? column/i.test(error?.message ?? "");
}

export function buildProfileSelect(availableProjectionColumns = OPTIONAL_PROFILE_PROJECTION_COLUMNS) {
  return [...BASE_PROFILE_SELECT, ...availableProjectionColumns].join(", ");
}

export async function detectProfileProjectionColumns(supabase) {
  const available = [];
  const status = {};

  for (const column of OPTIONAL_PROFILE_PROJECTION_COLUMNS) {
    const { error } = await supabase
      .from("profiles")
      .select(`id, ${column}`)
      .limit(0);

    if (!error) {
      available.push(column);
      status[column] = "present";
      continue;
    }

    if (isMissingProfileColumnError(error)) {
      status[column] = "absent";
      continue;
    }

    throw new Error(`profiles.${column} capability probe failed: ${error.message}`);
  }

  return { available, status };
}

function safeAuditCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function safeAuditBoolean(value) {
  return value === true;
}

function safeAuditTimestamp(value) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function formatAuditSummaryLog(summary) {
  const projectionColumns = Object.fromEntries(
    Object.entries(summary?.supabase?.profileProjectionColumns ?? {})
      .filter(([column, status]) =>
        OPTIONAL_PROFILE_PROJECTION_COLUMNS.includes(column) &&
        (status === "present" || status === "absent"),
      ),
  );

  return JSON.stringify({
    generatedAt: safeAuditTimestamp(summary?.generatedAt),
    clerk: {
      totalCount: safeAuditCount(summary?.clerk?.totalCount),
      count: safeAuditCount(summary?.clerk?.count),
    },
    supabase: {
      profiles: safeAuditCount(summary?.supabase?.profiles),
      profileProjectionColumns: projectionColumns,
      progressionProfiles: safeAuditCount(summary?.supabase?.progressionProfiles),
      progressionEvents: safeAuditCount(summary?.supabase?.progressionEvents),
      checklistProgress: safeAuditCount(summary?.supabase?.checklistProgress),
      funnelEvents: safeAuditCount(summary?.supabase?.funnelEvents),
    },
    counts: {
      unionUsers: safeAuditCount(summary?.counts?.unionUsers),
      missingProfiles: safeAuditCount(summary?.counts?.missingProfiles),
      orphanProfiles: safeAuditCount(summary?.counts?.orphanProfiles),
      roleMismatches: safeAuditCount(summary?.counts?.roleMismatches),
      legacyActivityOnly: safeAuditCount(summary?.counts?.legacyActivityOnly),
      legacyPrivilegedMetadata: safeAuditCount(summary?.counts?.legacyPrivilegedMetadata),
      imuOwnerConfigured: safeAuditBoolean(summary?.counts?.imuOwnerConfigured),
    },
  });
}

export function buildRowSummary({
  id,
  clerkUser,
  profileRow,
  progressionProfile,
  progressionEventsCount,
  checklistCount,
  funnelCount,
  context,
}) {
  const metadataRole = clerkUser?.metadataRole ?? null;
  const expectedStoredRoleLabel = clerkUser
    ? resolveStoredRoleLabel({
      metadataRole,
      userId: id,
      imuOwnerUserId: context.imuOwnerUserId,
      })
    : null;
  const expectedAppProfile = expectedStoredRoleLabel ?? null;
  const expectedActiveRole = clerkUser
    ? resolveStoredActiveRole({
      metadataActiveRole: clerkUser.metadataActiveRole,
      storedRole: expectedStoredRoleLabel ?? "benevole",
    })
    : null;

  const roleMatch =
    Boolean(clerkUser && profileRow) &&
    expectedStoredRoleLabel === (profileRow?.role_label ?? null);
  const activeRoleMatch =
    clerkUser && profileRow && (profileRow?.active_role_label ?? null) !== null
      ? expectedActiveRole === profileRow.active_role_label
      : "";

  const derivedBadgeIds = expectedAppProfile
    ? [`role_${expectedAppProfile}`, `profile_${expectedAppProfile}`]
    : [];

  const metadataBadgeIds = clerkUser?.metadataBadgeIds ?? [];

  let status = "ok";
  if (clerkUser && !profileRow) {
    status = "missing_profile";
  } else if (!clerkUser && profileRow) {
    status = "orphan_profile";
  } else if (clerkUser && profileRow && (!roleMatch || activeRoleMatch === false)) {
    status = "role_mismatch";
  } else if (!clerkUser && !profileRow) {
    status = progressionEventsCount > 0 || checklistCount > 0 || funnelCount > 0
      ? "legacy_activity_only"
      : "empty";
  }

  return {
    id,
    status,
    clerk_present: Boolean(clerkUser),
    supabase_profile_present: Boolean(profileRow),
    clerk_email: clerkUser?.primaryEmail ?? "",
    clerk_username: clerkUser?.username ?? "",
    clerk_display_name:
      clerkUser && `${clerkUser.firstName ?? ""} ${clerkUser.lastName ?? ""}`.trim(),
    clerk_metadata_role: metadataRole ?? "",
    legacy_privileged_metadata: clerkUser?.legacyPrivilegedMetadata ?? [],
    clerk_active_role: clerkUser?.metadataActiveRole ?? "",
    clerk_metadata_badges: metadataBadgeIds,
    derived_badges: derivedBadgeIds,
    expected_app_profile: expectedAppProfile ?? "",
    expected_role_label: expectedStoredRoleLabel ?? "",
    supabase_role_label: profileRow?.role_label ?? "",
    role_match: clerkUser && profileRow ? roleMatch : "",
    expected_active_role: expectedActiveRole ?? "",
    supabase_active_role_label: profileRow?.active_role_label ?? "",
    active_role_match: activeRoleMatch,
    supabase_role_projection_source: profileRow?.role_projection_source ?? "",
    supabase_role_projection_synced_at: profileRow?.role_projection_synced_at ?? "",
    profile_display_name: profileRow?.display_name ?? "",
    profile_handle: profileRow?.handle ?? "",
    profile_arrondissement: profileRow?.paris_arrondissement ?? "",
    profile_updated_at: profileRow?.updated_at ?? "",
    progression_current_level: progressionProfile?.current_level ?? "",
    progression_potential_level: progressionProfile?.potential_level ?? "",
    progression_xp_total: progressionProfile?.xp_total ?? "",
    progression_xp_validated: progressionProfile?.xp_validated ?? "",
    progression_xp_pending: progressionProfile?.xp_pending ?? "",
    progression_events_count: progressionEventsCount,
    checklist_progress_count: checklistCount,
    funnel_events_count: funnelCount,
    clerk_created_at: clerkUser?.createdAt ?? "",
    clerk_updated_at: clerkUser?.updatedAt ?? "",
    clerk_last_sign_in_at: clerkUser?.lastSignInAt ?? "",
  };
}

export function toCsv(rows) {
  const header = [
    "id",
    "status",
    "clerk_present",
    "supabase_profile_present",
    "clerk_email",
    "clerk_username",
    "clerk_display_name",
    "clerk_metadata_role",
    "legacy_privileged_metadata",
    "clerk_active_role",
    "clerk_metadata_badges",
    "derived_badges",
    "expected_app_profile",
    "expected_role_label",
    "supabase_role_label",
    "role_match",
    "expected_active_role",
    "supabase_active_role_label",
    "active_role_match",
    "supabase_role_projection_source",
    "supabase_role_projection_synced_at",
    "profile_display_name",
    "profile_handle",
    "profile_arrondissement",
    "profile_updated_at",
    "progression_current_level",
    "progression_potential_level",
    "progression_xp_total",
    "progression_xp_validated",
    "progression_xp_pending",
    "progression_events_count",
    "checklist_progress_count",
    "funnel_events_count",
    "clerk_created_at",
    "clerk_updated_at",
    "clerk_last_sign_in_at",
  ];

  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      header
        .map((key) => csvEscape(Array.isArray(row[key]) ? row[key].join("|") : row[key]))
        .join(","),
    );
  }

  return `${lines.join("\n")}\n`;
}

export async function main({
  argv = process.argv,
  env = process.env,
  envFileCandidates = ENV_FILE_CANDIDATES,
  createSupabaseClient = createClient,
  fetchImpl = fetch,
  outputCwd = process.cwd(),
  mkdirImpl = mkdir,
  writeFileImpl = writeFile,
  now = () => new Date().toISOString(),
  log = console.log,
} = {}) {
  const args = parseArgs(argv);
  if (!Number.isInteger(args.limit) || args.limit <= 0) {
    throw new Error(`Invalid --limit value: ${String(args.limit)}`);
  }

  const envFiles = await loadEnvFiles(envFileCandidates);
  const clerkSecretKey = resolveEnvValue("CLERK_SECRET_KEY", envFiles, env);
  const supabaseUrl = resolveEnvValue("NEXT_PUBLIC_SUPABASE_URL", envFiles, env);
  const serviceRoleKey = resolveEnvValue("SUPABASE_SERVICE_ROLE_KEY", envFiles, env);
  const imuOwnerUserId = resolveEnvValue("CLERK_IMU_OWNER_USER_ID", envFiles, env);

  if (!clerkSecretKey) {
    throw new Error("Missing CLERK_SECRET_KEY.");
  }
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }

  const supabase = createSupabaseClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const profileProjection = await detectProfileProjectionColumns(supabase);
  const [clerkResult, profiles, progressionProfiles, progressionEvents, checklistProgress, funnelEvents] =
    await Promise.all([
      fetchClerkUsers(clerkSecretKey, args.limit, fetchImpl),
      fetchAllRows(supabase, {
        schema: "public",
        table: "profiles",
        select: buildProfileSelect(profileProjection.available),
        orderColumn: "updated_at",
      }),
      fetchAllRows(supabase, {
        schema: "public",
        table: "progression_profiles",
        select: "user_id, current_level, potential_level, xp_total, xp_validated, xp_pending, updated_at",
        orderColumn: "updated_at",
      }),
      fetchAllRows(supabase, {
        schema: "public",
        table: "progression_events",
        select: "id, user_id, event_type, status_phase, xp_awarded, created_at",
        orderColumn: "created_at",
      }),
      fetchAllRows(supabase, {
        schema: "public",
        table: "checklist_progress",
        select: "user_id, updated_at",
        orderColumn: "updated_at",
      }),
      fetchAllRows(supabase, {
        schema: "public",
        table: "funnel_events",
        select: "id, user_id, step, mode, at",
        orderColumn: "at",
      }),
    ]);

  const clerkUsersById = new Map(clerkResult.users.map((user) => [user.id, user]));
  const profilesById = new Map(profiles.map((row) => [row.id, row]));
  const progressionProfilesByUserId = new Map(
    progressionProfiles.map((row) => [row.user_id, row]),
  );
  const progressionEventsCounts = countRowsByUserId(progressionEvents, "user_id");
  const checklistCounts = countRowsByUserId(checklistProgress, "user_id");
  const funnelCounts = countRowsByUserId(funnelEvents, "user_id");

  const allIds = mergeSets(
    new Set(clerkUsersById.keys()),
    new Set(profilesById.keys()),
    new Set(progressionProfilesByUserId.keys()),
    collectUserIdsFromRows(progressionEvents, "user_id"),
    collectUserIdsFromRows(checklistProgress, "user_id"),
    collectUserIdsFromRows(funnelEvents, "user_id"),
  );

  const rows = Array.from(allIds)
    .sort((a, b) => a.localeCompare(b, "fr"))
    .map((id) =>
      buildRowSummary({
        id,
        clerkUser: clerkUsersById.get(id) ?? null,
        profileRow: profilesById.get(id) ?? null,
        progressionProfile: progressionProfilesByUserId.get(id) ?? null,
        progressionEventsCount: progressionEventsCounts.get(id) ?? 0,
        checklistCount: checklistCounts.get(id) ?? 0,
        funnelCount: funnelCounts.get(id) ?? 0,
        context: {
          imuOwnerUserId,
        },
      }),
    );

  const findings = {
    missingProfiles: rows.filter((row) => row.status === "missing_profile"),
    orphanProfiles: rows.filter((row) => row.status === "orphan_profile"),
    roleMismatches: rows.filter((row) => row.status === "role_mismatch"),
    legacyActivityOnly: rows.filter((row) => row.status === "legacy_activity_only"),
    empty: rows.filter((row) => row.status === "empty"),
  };

  const summary = {
    generatedAt: now(),
    clerk: {
      totalCount: clerkResult.totalCount,
      count: clerkResult.users.length,
    },
    supabase: {
      profiles: profiles.length,
      profileProjectionColumns: profileProjection.status,
      progressionProfiles: progressionProfiles.length,
      progressionEvents: progressionEvents.length,
      checklistProgress: checklistProgress.length,
      funnelEvents: funnelEvents.length,
    },
    counts: {
      unionUsers: rows.length,
      missingProfiles: findings.missingProfiles.length,
      orphanProfiles: findings.orphanProfiles.length,
      roleMismatches: findings.roleMismatches.length,
      legacyActivityOnly: findings.legacyActivityOnly.length,
      legacyPrivilegedMetadata: rows.filter((row) => row.legacy_privileged_metadata.length > 0).length,
      imuOwnerConfigured: Boolean(imuOwnerUserId),
    },
  };

  const outputBase = resolve(outputCwd, args.out);
  await mkdirImpl(dirname(outputBase), { recursive: true });

  const report = {
    summary,
    findings,
    users: rows,
  };

  await writeFileImpl(
    `${outputBase}.json`,
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );
  await writeFileImpl(`${outputBase}.csv`, toCsv(rows), "utf8");

  log(sanitizeLogValue(formatAuditSummaryLog(summary), AUDIT_SUMMARY_MAX_LOG_LENGTH));
  log(`JSON: ${sanitizeLogValue(resolve(`${outputBase}.json`))}`);
  log(`CSV:  ${sanitizeLogValue(resolve(`${outputBase}.csv`))}`);

  return { outputBase, report };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(
      "clerk-supabase-audit failed:",
      sanitizeLogValue(error instanceof Error ? error.message : String(error)),
    );
    process.exit(1);
  });
}
