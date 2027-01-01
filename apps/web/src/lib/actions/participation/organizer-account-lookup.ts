import { clerkClient } from "@clerk/nextjs/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildFallbackHandle } from "@/lib/domain/auth/identity-handle";
import { isE2EClerkAccount, type E2EClerkAccountLike } from "@/lib/auth/e2e-account";

type ProfileLookupRow = {
  id: string;
  display_name: string | null;
  handle: string | null;
  previous_handle?: string | null;
};

function normalizeComparable(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("fr");
}

export type ResolvedActionAccount = {
  userId: string;
  displayName: string;
  handle: string | null;
  previousHandle?: string | null;
  isPrimary?: boolean;
  sourceToken: string | null;
};

type ClerkUserLookup = {
  id: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddress?: {
    emailAddress?: string | null;
  } | null;
  publicMetadata?: Record<string, unknown> | null;
  emailAddresses?: Array<{ emailAddress?: string | null }> | null;
};

export type ResolvedActionOrganizer = {
  userId: string;
  displayName: string;
  handle: string | null;
  isPrimary: boolean;
  sourceToken: string | null;
};

export type ResolvedActionParticipant = ResolvedActionAccount;

export type ActionOrganizerResolution = {
  organizers: ResolvedActionOrganizer[];
  unresolvedTokens: string[];
};

export type ActionAccountResolutionParams = { supabase: SupabaseClient; creator: { userId: string; displayName: string; handle?: string | null; username?: string | null; email?: string | null } };

function normalizeToken(value: string): string {
  return value.trim().replace(/^@+/, "");
}

export function uniqueTokens(tokens: string[]): string[] {
  return [...new Set(tokens.map(normalizeToken).filter((token) => token.length > 0))];
}

function buildClerkSearchParams(normalized: string): {
  emailAddress?: string[];
  username?: string[];
} {
  return normalized.includes("@")
    ? { emailAddress: [normalized] }
    : { username: [normalized] };
}

function isClerkUserMatch(user: ClerkUserLookup, normalized: string): boolean {
  const username = user.username?.trim() ?? "";
  const email = user.primaryEmailAddress?.emailAddress?.trim() ?? "";
  return user.id === normalized || username === normalized || email === normalized;
}

function buildClerkDisplayName(user: ClerkUserLookup): string {
  return (
    [user.firstName?.trim() ?? "", user.lastName?.trim() ?? ""]
      .join(" ")
      .trim() ||
    user.username?.trim() ||
    buildFallbackHandle(user.id)
  );
}

function normalizeProfileRow(row: ProfileLookupRow): ResolvedActionAccount {
  return {
    userId: row.id,
    displayName:
      row.display_name?.trim() ||
      row.handle?.trim() ||
      buildFallbackHandle(row.id),
    handle: row.handle?.trim() || buildFallbackHandle(row.id),
    previousHandle: row.previous_handle?.trim() || null,
    sourceToken: null,
  };
}

async function lookupProfileByToken(
  supabase: SupabaseClient,
  token: string,
): Promise<ResolvedActionAccount | null> {
  const normalized = normalizeToken(token);
  if (!normalized) {
    return null;
  }

  const [directId, directHandle, directPreviousHandle] = await Promise.all([
    supabase
      .from("public_profiles")
      .select("id, display_name, handle, previous_handle")
      .eq("id", normalized)
      .maybeSingle(),
    supabase
      .from("public_profiles")
      .select("id, display_name, handle, previous_handle")
      .eq("handle", normalized)
      .maybeSingle(),
    supabase
      .from("public_profiles")
      .select("id, display_name, handle, previous_handle")
      .eq("previous_handle", normalized)
      .maybeSingle(),
  ]);

  if (directId.data) {
    return {
      ...normalizeProfileRow(directId.data as ProfileLookupRow),
      sourceToken: token,
    };
  }

  if (directHandle.data || directPreviousHandle.data) {
    return {
      ...normalizeProfileRow((directHandle.data ?? directPreviousHandle.data) as ProfileLookupRow),
      sourceToken: token,
    };
  }

  const displayNameMatch = await supabase
    .from("public_profiles")
    .select("id, display_name, handle, previous_handle")
    .ilike("display_name", normalized)
    .limit(20);

  if (!displayNameMatch.error && Array.isArray(displayNameMatch.data)) {
    const exactMatches = (displayNameMatch.data as ProfileLookupRow[]).filter(
      (row) => normalizeComparable(row.display_name) === normalizeComparable(normalized),
    );
    if (exactMatches.length === 1) {
      return {
        ...normalizeProfileRow(exactMatches[0]),
        sourceToken: token,
      };
    }
  }

  return null;
}

async function lookupClerkUserByToken(
  token: string,
): Promise<ResolvedActionAccount | null> {
  const normalized = normalizeToken(token);
  if (!normalized) {
    return null;
  }

  const client = await clerkClient();
  const searchParams = buildClerkSearchParams(normalized);

  const result = await client.users.getUserList({
    ...searchParams,
    userId: normalized.startsWith("user_") ? [normalized] : undefined,
    limit: 10,
  });

  const match = result.data.find((user: ClerkUserLookup) =>
    isClerkUserMatch(user, normalized) && !isE2EClerkAccount(user as E2EClerkAccountLike),
  );

  if (!match) {
    return null;
  }

  return {
    userId: match.id,
    displayName: buildClerkDisplayName(match),
    handle: match.username?.trim() || buildFallbackHandle(match.id),
    sourceToken: token,
  };
}

export async function resolveActionAccountsByTokens(params: {
  supabase: SupabaseClient;
  tokens: string[];
}): Promise<{ accountsByToken: Map<string, ResolvedActionAccount>; unresolvedTokens: string[] }> {
  const tokens = uniqueTokens(params.tokens);
  const accountsByToken = new Map<string, ResolvedActionAccount>();
  const {
    getVerifiedNonE2EClerkUsers,
    MAX_CLERK_ACCOUNT_VERIFICATION_IDS,
  } = await import("@/lib/auth/e2e-account-server");
  if (tokens.length > MAX_CLERK_ACCOUNT_VERIFICATION_IDS) {
    return { accountsByToken, unresolvedTokens: tokens };
  }

  const profilesByToken = new Map<string, ResolvedActionAccount>();
  for (const token of tokens) {
    const profile = await lookupProfileByToken(params.supabase, token);
    if (profile) profilesByToken.set(token, profile);
  }

  const directUserIds = tokens.filter((token) => !profilesByToken.has(token) && token.startsWith("user_"));
  const verifiedProfiles = await getVerifiedNonE2EClerkUsers([
    ...[...profilesByToken.values()].map((profile) => profile.userId),
    ...directUserIds,
  ]);
  const unresolvedTokens: string[] = [];

  for (const token of tokens) {
    const profile = profilesByToken.get(token);
    if (profile) {
      if (verifiedProfiles.has(profile.userId)) accountsByToken.set(token, profile);
      else unresolvedTokens.push(token);
      continue;
    }

    if (token.startsWith("user_")) {
      const user = verifiedProfiles.get(token);
      if (!user) {
        unresolvedTokens.push(token);
        continue;
      }
      accountsByToken.set(token, {
        userId: user.id,
        displayName: buildClerkDisplayName(user),
        handle: user.username?.trim() || buildFallbackHandle(user.id),
        sourceToken: token,
      });
      continue;
    }

    const account = await lookupClerkUserByToken(token);
    if (account) accountsByToken.set(token, account);
    else unresolvedTokens.push(token);
  }

  return { accountsByToken, unresolvedTokens };
}
