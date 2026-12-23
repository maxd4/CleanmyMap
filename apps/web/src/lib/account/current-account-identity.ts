import {
  normalizeDisplayNameMode,
  resolveActiveProfile,
} from "@/lib/profiles";
import type { Role } from "@/lib/domain-language";
import type { UserIdentity } from "@/lib/authz";
import { buildFallbackHandle } from "@/lib/domain/auth/identity-handle";

export type CurrentAccountIdentity = UserIdentity;

type CurrentAccountIdentityResponse = Partial<CurrentAccountIdentity> & {
  error?: string;
};

function trimOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function hasRequiredIdentityFields(
  payload: CurrentAccountIdentityResponse | null,
): payload is CurrentAccountIdentityResponse & { userId: string; displayName: string } {
  return Boolean(payload?.userId && payload.displayName);
}

function buildCurrentAccountIdentity(
  payload: CurrentAccountIdentityResponse & { userId: string; displayName: string },
): CurrentAccountIdentity {
  const username = trimOrNull(payload.username);
  const handle = trimOrNull(payload.handle) ?? buildFallbackHandle(payload.userId);
  const role = payload.role && [
    "benevole",
    "coordinateur",
    "scientifique",
    "entreprise",
    "elu",
    "admin",
    "max",
  ].includes(payload.role)
    ? payload.role as Role
    : "benevole";
  return {
    userId: payload.userId,
    displayName: payload.displayName,
    displayNameMode: normalizeDisplayNameMode(payload.displayNameMode),
    handle,
    username,
    firstName: trimOrNull(payload.firstName),
    email: trimOrNull(payload.email),
    currentLevel:
      typeof payload.currentLevel === "number" && Number.isFinite(payload.currentLevel)
        ? Math.max(1, Math.trunc(payload.currentLevel))
        : 1,
    actorNameOptions:
      Array.isArray(payload.actorNameOptions) &&
      payload.actorNameOptions.every((value): value is string => typeof value === "string")
        ? payload.actorNameOptions
        : [handle],
    role,
    activeRole: resolveActiveProfile({
      metadataActiveProfile: payload.activeProfile,
      role,
    }),
    activeProfile: resolveActiveProfile({
      metadataActiveProfile: payload.activeProfile,
      role,
    }),
    badges: Array.isArray(payload.badges)
      ? payload.badges.filter(
          (badge): badge is UserIdentity["badges"][number] =>
            typeof badge === "object" &&
            badge !== null &&
            typeof badge.id === "string" &&
            typeof badge.label === "string" &&
            typeof badge.icon === "string",
        )
      : [],
    locationPreference: payload.locationPreference ?? null,
  };
}

function parseCurrentAccountIdentityPayload(
  payload: CurrentAccountIdentityResponse | null,
): CurrentAccountIdentity | null {
  if (!hasRequiredIdentityFields(payload)) {
    return null;
  }

  return buildCurrentAccountIdentity(payload);
}

export async function fetchCurrentAccountIdentity(): Promise<CurrentAccountIdentity | null> {
  try {
    const response = await fetch("/api/users/profile/display-name-mode", {
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json().catch(() => null)) as CurrentAccountIdentityResponse | null;
    return parseCurrentAccountIdentityPayload(payload);
  } catch {
    return null;
  }
}
