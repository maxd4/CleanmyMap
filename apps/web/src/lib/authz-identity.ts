import { auth, clerkClient, type User } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { env } from "./env";
import {
  resolveActiveRole,
  resolveActivePreviousHandle,
  type AppProfile,
  type DisplayNameMode,
} from "./profiles";
import type { ActiveRole, GrantedRole, Role } from "@/lib/domain-language";
import {
  extractBadgeIds,
  getProfileBadgeId,
  getRoleBadgeId,
  mapBadgeIdsToBadges,
  type AccountBadge,
} from "./authz-badges";
import {
  resolveIdentityActorNameOptions,
  resolveIdentityDisplayName,
  resolveIdentityDisplayNameMode,
  resolveIdentityHandle,
  resolveIdentityNameParts,
} from "./authz-identity-names";
import { buildFallbackHandle } from "@/lib/domain/auth/identity-handle";
import { describeUnknownError } from "@/lib/errors/app-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { syncClerkUserToSupabase } from "@/lib/auth/sync";
import { syncActiveRoleProjectionToSupabase } from "@/lib/auth/active-role-projection";
import {
  getDisplayNameModeCookieOverride,
} from "@/lib/account/display-name-mode-store";
import {
  extractUserLocationPreferenceFromMetadataSources,
  type UserLocationPreference,
} from "@/lib/user-location-preference";
import {
  getDevAuthBypassDisplayName,
  getDevAuthBypassRole,
  getDevAuthBypassUserId,
  getDevAuthBypassUsername,
  shouldUseDevAuthBypass,
} from "@/lib/auth/dev-auth";
import {
  resolveClerkRole,
} from "@/lib/auth/role-resolution";

export type UserIdentity = {
  userId: string;
  displayName: string;
  displayNameMode?: DisplayNameMode;
  handle: string;
  previousHandle?: string | null;
  firstName: string | null;
  username: string | null;
  email: string | null;
  currentLevel: number;
  actorNameOptions: string[];
  /** Real authorization role. Never derived from activeProfile. */
  role: Role;
  /** Role used for effective capabilities. Always allowed by `role`. */
  activeRole: ActiveRole;
  /** Navigation lens derived from activeRole. Never grants permissions. */
  activeProfile: AppProfile;
  /** Neutral server projection for the private IMU owner mark; never an identifier. */
  isImuOwner?: boolean;
  badges: AccountBadge[];
  locationPreference?: UserLocationPreference | null;
};

export function buildActorNameOptions(
  firstName: string | null,
  username: string | null,
  userId: string,
): string[] {
  const candidates = [firstName ?? "", username ?? "", userId]
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return Array.from(new Set(candidates));
}

export function resolveActorNameFromClerk(
  actorNameOptions: string[],
  preferred: string | null | undefined,
): string {
  const normalizedOptions = actorNameOptions
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (normalizedOptions.length === 0) {
    return "unknown-user";
  }
  const preferredCandidate = (preferred ?? "").trim();
  if (preferredCandidate.length > 0 && normalizedOptions.includes(preferredCandidate)) {
    return preferredCandidate;
  }
  return normalizedOptions[0];
}

export async function getClerkUser(
  client: Awaited<ReturnType<typeof clerkClient>>,
  userId: string,
): Promise<User> {
  try {
    return await client.users.getUser(userId);
  } catch (error) {
    const msg =
      error instanceof Error && error.message ? error.message : `Clerk getUser failed for ${userId}`;
    throw new Error(msg, { cause: error });
  }
}

async function loadUserCurrentLevel(userId: string, strict: boolean): Promise<number> {
  try {
    const supabase = getSupabaseServerClient(true);
    const result = await supabase.from("progression_profiles").select("current_level").eq("user_id", userId).maybeSingle();
    if (result.error && strict) throw result.error;
    if (result.error) {
      return 1;
    }
    const level = Number((result.data as { current_level?: unknown } | null)?.current_level ?? 1);
    return Number.isFinite(level) && level >= 1 ? Math.trunc(level) : 1;
  } catch (error) {
    if (strict) throw error;
    return 1;
  }
}

type StoredProfileRow = {
  display_name: string | null;
  display_name_mode: string | null;
  handle: string | null;
  previous_handle: string | null;
  previous_handle_expires_at: string | null;
};

async function loadStoredProfile(userId: string, strict: boolean): Promise<StoredProfileRow | null> {
  try {
    const supabase = getSupabaseServerClient(true);
    const result = await supabase
      .from("profiles")
      .select("display_name, display_name_mode, handle, previous_handle, previous_handle_expires_at")
      .eq("id", userId)
      .maybeSingle();
    if (result.error) {
      if (strict) throw result.error;
      return null;
    }
    return (result.data as StoredProfileRow | null) ?? null;
  } catch (error) {
    if (strict) throw error;
    return null;
  }
}

export async function getDevAuthBypassSession() {
  let host: string | null = null;
  try {
    const requestHeaders = await headers();
    host = requestHeaders.get("host");
  } catch {
    host = null;
  }

  if (!shouldUseDevAuthBypass({ hostname: host, clerkUserId: null })) {
    return null;
  }

  return {
    userId: getDevAuthBypassUserId(),
    role: getDevAuthBypassRole(),
    displayName: getDevAuthBypassDisplayName(),
    username: getDevAuthBypassUsername(),
  };
}

async function buildDevBypassIdentity(devBypass: {
  userId: string;
  role: GrantedRole;
  displayName: string;
  username: string;
}): Promise<UserIdentity> {
  const displayNameMode =
    (await getDisplayNameModeCookieOverride()) ??
    "full_name";
  // The launcher has already validated this synthetic role. Do not send it
  // through the production Clerk owner check: dev-max is intentionally not
  // the configured production IMU user.
  const role = devBypass.role;

  return {
    userId: devBypass.userId,
    displayName: displayNameMode === "pseudo" ? devBypass.username : devBypass.displayName,
    displayNameMode,
    handle: devBypass.username,
    firstName: null,
    username: devBypass.username,
    email: null,
    currentLevel: 1,
    actorNameOptions: [devBypass.displayName, devBypass.username, devBypass.userId],
    role,
    activeRole: role,
    activeProfile: role,
    isImuOwner: false,
    badges: mapBadgeIdsToBadges([getRoleBadgeId(role), getProfileBadgeId(role)]),
    locationPreference: null,
  };
}

function buildFallbackIdentity(userId: string): UserIdentity {
  const resolvedRole = "benevole" as const;
  const handle = buildFallbackHandle(userId);

  return {
    userId,
    displayName: handle,
    displayNameMode: "full_name",
    handle,
    previousHandle: null,
    firstName: null,
    username: null,
    email: null,
    currentLevel: 1,
    actorNameOptions: [handle],
    role: resolvedRole,
    activeRole: resolvedRole,
    activeProfile: resolvedRole,
    isImuOwner: false,
    badges: mapBadgeIdsToBadges([getRoleBadgeId(resolvedRole), getProfileBadgeId(resolvedRole)]),
    locationPreference: null,
  };
}

function resolveIdentityNames(
  user: User,
  userId: string,
  storedProfile: StoredProfileRow | null,
): {
  firstName: string;
  username: string | null;
  email: string | null;
  displayNameMode: DisplayNameMode;
  displayName: string;
  handle: string;
  actorNameOptions: string[];
} {
  const { firstName, lastName, username, email } = resolveIdentityNameParts(user);
  const displayNameMode = resolveIdentityDisplayNameMode(userId, storedProfile, user);
  const handle = resolveIdentityHandle(username, userId, storedProfile);
  return {
    firstName,
    username,
    email,
    displayNameMode,
    displayName: resolveIdentityDisplayName(
      firstName,
      lastName,
      username,
      handle,
      userId,
      displayNameMode,
      storedProfile,
    ),
    handle,
    actorNameOptions: resolveIdentityActorNameOptions(firstName, username, handle),
  };
}

function resolveIdentityBadges(
  user: User,
  isAdmin: boolean,
  isMax: boolean,
  role: Role,
  activeProfile: AppProfile,
): AccountBadge[] {
  const badgeIds = [
    ...extractBadgeIds(user.publicMetadata),
    ...extractBadgeIds(user.privateMetadata),
    ...(isMax ? ["max"] : isAdmin ? ["admin"] : []),
  ];

  return mapBadgeIdsToBadges([
    ...badgeIds,
    getRoleBadgeId(role),
    getProfileBadgeId(activeProfile),
  ]);
}

export function resolveIdentityActiveRole(user: User, role: Role): ActiveRole {
  const publicMetadata = user.publicMetadata as Record<string, unknown> | null | undefined;
  const privateMetadata = user.privateMetadata as Record<string, unknown> | null | undefined;
  const metadataActiveRole =
    (typeof publicMetadata?.["activeRole"] === "string"
      ? publicMetadata["activeRole"]
      : null) ??
    // Read the previous UX key only as a compatibility input. New writes use
    // activeRole, so there is one canonical active-role mutation.
    (typeof publicMetadata?.["activeProfile"] === "string"
      ? publicMetadata["activeProfile"]
      : null) ??
    (typeof privateMetadata?.["activeRole"] === "string"
      ? privateMetadata["activeRole"]
      : null) ??
    (typeof privateMetadata?.["activeProfile"] === "string"
      ? privateMetadata["activeProfile"]
      : null);

  return resolveActiveRole({
    metadataActiveRole,
    grantedRole: role,
  });
}

/** @deprecated Navigation now follows ACTIVE_ROLE. */

function resolveIdentityLocationPreference(user: User) {
  return extractUserLocationPreferenceFromMetadataSources([
    user.unsafeMetadata,
    user.publicMetadata,
    user.privateMetadata,
  ]);
}

function buildResolvedIdentity(params: {
  userId: string;
  fetchedUser: User;
  currentLevel: number;
  storedProfile: StoredProfileRow | null;
}): UserIdentity {
  const { userId, fetchedUser, currentLevel, storedProfile } = params;
  const user = fetchedUser;
  const {
    firstName,
    username,
    email,
    displayNameMode,
    displayName,
    handle,
    actorNameOptions,
  } = resolveIdentityNames(user, userId, storedProfile);
  const resolvedRole = resolveClerkRole({
    user,
    imuOwnerUserId: env.CLERK_IMU_OWNER_USER_ID,
  });
  const isMax = resolvedRole === "max";
  const isAdmin = resolvedRole === "admin" || isMax;
  const activeRole = resolveIdentityActiveRole(user, resolvedRole);

  return {
    userId,
    displayName,
    displayNameMode,
    handle,
    previousHandle: resolveActivePreviousHandle({
      previousHandle: storedProfile?.previous_handle,
      expiresAt: storedProfile?.previous_handle_expires_at,
    }),
    firstName: firstName || null,
    username,
    email,
    currentLevel,
    actorNameOptions,
    role: resolvedRole,
    activeRole,
    activeProfile: activeRole,
    isImuOwner: resolvedRole === "max",
    badges: resolveIdentityBadges(user, isAdmin, isMax, resolvedRole, activeRole),
    locationPreference: resolveIdentityLocationPreference(user),
  };
}

async function buildAuthenticatedIdentity(
  userId: string,
  options: { syncActiveRole?: boolean; readOnly?: boolean; strict?: boolean } = {},
): Promise<UserIdentity | null> {
  try {
    const client = await clerkClient();
    const [fetchedUser, currentLevel, storedProfile] = await Promise.all([
      getClerkUser(client, userId),
      loadUserCurrentLevel(userId, options.strict === true),
      loadStoredProfile(userId, options.strict === true),
    ]);
    if (fetchedUser.id !== userId) {
      throw new Error("Clerk returned a different user than the authenticated session.");
    }
    if (options.syncActiveRole) {
      await syncActiveRoleProjectionToSupabase(fetchedUser);
    } else if (!options.readOnly) {
      syncClerkUserToSupabase(fetchedUser, { allowServiceRoleFallback: false }).catch((err) => {
        console.warn(`[Authz] Background sync skipped for ${userId}: ${describeUnknownError(err)}`);
      });
    }

    return buildResolvedIdentity({
      userId,
      fetchedUser,
      currentLevel,
      storedProfile,
    });
  } catch (error) {
    if (options.strict) throw error;
    console.error("Current user identity resolution failed", error);
    return buildFallbackIdentity(userId);
  }
}

export async function getCurrentUserIdentity(
  options?: { userId?: string | null; syncActiveRole?: boolean; readOnly?: boolean; strict?: boolean },
): Promise<UserIdentity | null> {
  const devBypass = options?.strict ? null : await getDevAuthBypassSession();
  if (devBypass) {
    return buildDevBypassIdentity(devBypass);
  }

  const userId =
    options && "userId" in options
      ? options.userId ?? null
      : (await auth()).userId ?? null;
  if (!userId) {
    return null;
  }

  return buildAuthenticatedIdentity(userId, options);
}

export function pickTraceableActorName(
  identity: UserIdentity | null,
  preferred: string | null | undefined,
): string | undefined {
  if (!identity) {
    return undefined;
  }
  return resolveActorNameFromClerk(identity.actorNameOptions, preferred);
}
