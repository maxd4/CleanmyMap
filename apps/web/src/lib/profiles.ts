import type { Locale } from "@/lib/ui/preferences";
import type { ActiveRole, GrantedRole, Parcours, Role, SessionRole } from "@/lib/domain-language";
import { buildProfileRoute } from "@/lib/accueil-pilotage-routes";
import { PROFILE_CTA_CONFIG, type ProfileAction } from "./profiles-cta";
import roleAliases from "./auth/role-aliases.json";
export type { ProfileAction } from "./profiles-cta";

// Alias legacy conservés pour compatibilité; vocabulaire canonique: Role/Parcours/SessionRole.
export type AppProfile = ActiveRole;
export type AppRoleLabel = SessionRole;
export type AppGrantedRole = GrantedRole;
export type DisplayNameMode = "full_name" | "pseudo";

const RESERVED_PUBLIC_HANDLES = new Set([
  "admin", "api", "auth", "cleanmymap", "support", "system", "user",
]);

function resolvePublicHandle(value: string): string {
  const handle = value.trim();
  return handle.length >= 3 && handle.length <= 30
    && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(handle)
    && !RESERVED_PUBLIC_HANDLES.has(handle)
    ? handle
    : "";
}

export function resolveActivePreviousHandle(params: {
  previousHandle: string | null | undefined;
  expiresAt: string | null | undefined;
  now?: Date;
}): string | null {
  const previousHandle = resolvePublicHandle(params.previousHandle ?? "");
  const expiresAt = params.expiresAt ? Date.parse(params.expiresAt) : Number.NaN;
  const now = params.now ?? new Date();
  return previousHandle && Number.isFinite(expiresAt) && expiresAt > now.getTime()
    ? previousHandle
    : null;
}

export function formatPreviousHandleSuffix(previousHandle: string | null | undefined): string | null {
  const handle = resolvePublicHandle(previousHandle ?? "");
  return handle ? `[ex ${handle}]` : null;
}

type Localized = Record<Locale, string>;

type ProfileDefinition = {
  id: Parcours;
  label: Localized;
  subtitle: Localized;
};

export function normalizeDisplayNameMode(
  mode: string | null | undefined,
): DisplayNameMode {
  return mode === "pseudo" ? "pseudo" : "full_name";
}

export function resolveAccountDisplayName(params: {
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  userId: string;
  mode?: DisplayNameMode | null;
}): string {
  const firstName = params.firstName?.trim() ?? "";
  const lastName = params.lastName?.trim() ?? "";
  const fullName = `${firstName} ${lastName}`.trim();
  const pseudo = resolvePublicHandle(params.username ?? "");
  const mode = normalizeDisplayNameMode(params.mode);

  if (mode === "pseudo") {
    // An explicit pseudonym preference must not expose the real name or Clerk ID.
    return pseudo || "Membre";
  }

  return fullName || pseudo || "Membre";
}

export const PROFILE_ORDER: AppProfile[] = [
  "benevole",
  "coordinateur",
  "scientifique",
  "entreprise",
  "elu",
  "admin",
  "max",
];

export const OPEN_PROFILE_ORDER = [
  "benevole",
  "coordinateur",
  "scientifique",
  "entreprise",
] as const satisfies readonly AppProfile[];

export type SelfServiceProfile = (typeof OPEN_PROFILE_ORDER)[number];

export const PROFILE_DEFINITIONS: Record<AppProfile, ProfileDefinition> = {
  benevole: {
    id: "benevole",
    label: { fr: "Bénévole", en: "Volunteer" },
    subtitle: {
      fr: "Déclaration terrain et suivi local",
      en: "Field declaration and local follow-up",
    },
  },
  coordinateur: {
    id: "coordinateur",
    label: { fr: "Coordinateur", en: "Coordinator" },
    subtitle: {
      fr: "Organisation des actions collectives",
      en: "Collective action coordination",
    },
  },
  scientifique: {
    id: "scientifique",
    label: { fr: "Scientifique", en: "Scientist" },
    subtitle: {
      fr: "Analyse des données et évidence statistique",
      en: "Data analysis and statistical evidence",
    },
  },
  entreprise: {
    id: "entreprise",
    label: { fr: "Entreprise", en: "Business" },
    subtitle: {
      fr: "Partenariats et mécénat d'entreprise",
      en: "Partnerships and corporate sponsorship",
    },
  },
  elu: {
    id: "elu",
    label: { fr: "Élu·e", en: "Elected representative" },
    subtitle: {
      fr: "Pilotage institutionnel et décisionnel",
      en: "Institutional and decision oversight",
    },
  },
  admin: {
    id: "admin",
    label: { fr: "Administrateur", en: "Administrator" },
    subtitle: {
      fr: "Modération et supervision",
      en: "Moderation and supervision",
    },
  },
  max: {
    id: "max",
    label: { fr: "IMU", en: "IMU" },
    subtitle: {
      fr: "Supervision propriétaire et arbitrage final",
      en: "Owner supervision and final arbitration",
    },
  },
};

const ROLE_ALIASES = roleAliases as Record<string, Role>;

/**
 * Legacy values accepted only at the persistence read boundary. New writes
 * must use the canonical value `max`.
 */
export const MAX_ROLE_STORAGE_VALUES = Object.freeze(
  Object.entries(ROLE_ALIASES)
    .filter(([, role]) => role === "max")
    .map(([alias]) => alias),
);

export function normalizeProfileRole(
  input: string | null | undefined,
): Role | null {
  const normalized = (input ?? "").trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return ROLE_ALIASES[normalized] ?? null;
}

export function resolveProfile(params: {
  metadataRole: string | null | undefined;
  isMax: boolean;
  isAdmin: boolean;
}): Role {
  if (params.isMax) {
    return "max";
  }
  if (params.isAdmin) {
    return "admin";
  }
  const normalizedRole = normalizeProfileRole(params.metadataRole);
  return normalizedRole === "max" ? "benevole" : normalizedRole ?? "benevole";
}

export function toProfile(role: AppRoleLabel): AppProfile {
  if (role === "anonymous") {
    return "benevole";
  }
  return role;
}

export function isAdminLikeProfile(profile: AppProfile): boolean {
  return profile === "admin" || profile === "max";
}

export function getSwitchableProfiles(grantedRole: Role): AppProfile[] {
  switch (grantedRole) {
    case "max":
      return [...PROFILE_ORDER];
    case "admin":
      return [...OPEN_PROFILE_ORDER, "admin"];
    case "elu":
      return [...OPEN_PROFILE_ORDER, "elu"];
    default:
      return [...OPEN_PROFILE_ORDER];
  }
}

/**
 * Resolves ACTIVE_ROLE independently from GRANTED_ROLE. Invalid or
 * non-switchable persisted values fail closed to the granted open role.
 */
export function resolveActiveRole(params: {
  metadataActiveRole: string | null | undefined;
  grantedRole: Role;
}): AppProfile {
  const candidate = normalizeProfileRole(params.metadataActiveRole);
  return candidate && getSwitchableProfiles(params.grantedRole).includes(candidate)
    ? candidate
    : params.grantedRole;
}

export function resolveActiveProfileFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
  fallback: AppProfile = "benevole",
): AppProfile {
  const rawRole =
    typeof metadata?.role === "string"
      ? metadata.role
      : typeof metadata?.profile === "string"
        ? metadata.profile
        : null;
  const grantedRole = normalizeProfileRole(rawRole);

  if (!grantedRole) {
    return fallback;
  }

  const activeRole = metadata?.activeRole ?? metadata?.activeProfile;
  return resolveActiveRole({
    metadataActiveRole: typeof activeRole === "string" ? activeRole : null,
    grantedRole,
  });
}

/** @deprecated Use resolveActiveRole; retained for callers during migration. */
export function resolveActiveProfile(params: {
  metadataActiveProfile: string | null | undefined;
  role: Role;
}): AppProfile {
  return resolveActiveRole({
    metadataActiveRole: params.metadataActiveProfile,
    grantedRole: params.role,
  });
}

export function getProfileEntryPath(profile: AppProfile): string {
  return buildProfileRoute(profile);
}

export function cycleSelfServiceProfile(
  current: AppProfile,
): SelfServiceProfile {
  const index = OPEN_PROFILE_ORDER.indexOf(
    current as SelfServiceProfile,
  );
  return (
    OPEN_PROFILE_ORDER[(index + 1) % OPEN_PROFILE_ORDER.length] ??
    OPEN_PROFILE_ORDER[0]
  );
}

export function getProfileLabel(profile: AppProfile, locale: Locale): string {
  return PROFILE_DEFINITIONS[profile].label[locale];
}

export function getProfileSubtitle(
  profile: AppProfile,
  locale: Locale,
): string {
  return PROFILE_DEFINITIONS[profile].subtitle[locale];
}

export function getProfileActions(profile: AppProfile): ProfileAction[] {
  const config = PROFILE_CTA_CONFIG[profile];
  const actions: ProfileAction[] = [config.primaryCTA];
  if (config.secondaryCTA) {
    actions.push(config.secondaryCTA);
  }
  return [...actions, ...(config.additionalActions ?? [])];
}

export function getProfilePrimaryAction(profile: AppProfile): ProfileAction {
  return PROFILE_CTA_CONFIG[profile].primaryCTA;
}

export function getProfileSecondaryAction(
  profile: AppProfile,
): ProfileAction | null {
  return PROFILE_CTA_CONFIG[profile].secondaryCTA ?? null;
}

export function isAppProfile(value: string): value is AppProfile {
  return PROFILE_ORDER.includes(value as AppProfile);
}
