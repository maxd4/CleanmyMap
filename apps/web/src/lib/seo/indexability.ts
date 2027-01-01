import { RUBRIQUE_REGISTRY } from "@/lib/sections-registry";
import { resolveSafeAuthRedirect } from "@/lib/auth/redirect-url";
import { LEGACY_JOIN_FORM_ROUTE } from "@/lib/sections/join-action-routes";
import {
  ADMIN_ROUTE,
  ACCOUNT_EVOLUTION_ROUTE,
  DASHBOARD_ROUTE,
  PARCOURS_ROUTE,
  PILOTAGE_ROUTE,
  PROFIL_ROUTE,
  SPONSOR_PORTAL_ROUTE,
} from "@/lib/accueil-pilotage-routes";

export const PUBLIC_APP_SITEMAP_PATHS = [
  "/",
  "/actions/map",
  "/actions/new",
  "/a-propos",
  "/contact",
  "/conditions-generales-utilisation",
  "/learn/ateliers",
  "/learn/bonnes-pratiques",
  "/learn/comprendre",
  "/learn/ecole",
  "/learn/s-entrainer",
  "/mentions-legales",
  "/methodologie",
  "/politique-confidentialite",
  "/politique-cookies",
  "/reports",
  "/estimateur-token-ia",
  "/signalement",
  "/spogomi",
  "/spogomi/reglements-documents",
  "/signaler-contenu-illicite",
] as const;

export const PRIVATE_APP_ROUTE_PREFIXES = [
  ADMIN_ROUTE,
  "/actions/history",
  "/onboarding",
  ACCOUNT_EVOLUTION_ROUTE,
  DASHBOARD_ROUTE,
  PARCOURS_ROUTE,
  "/partners/dashboard",
  "/partners/onboarding",
  PILOTAGE_ROUTE,
  "/impressions/brigade-verte",
  "/impressions/rapport",
  PROFIL_ROUTE,
  "/reglages",
  SPONSOR_PORTAL_ROUTE,
] as const;

const PRIVATE_SPOGOMI_STATIC_PATHS = [
  "/spogomi/nouveau",
  "/spogomi/mes-evenements",
  "/spogomi/assistance",
] as const;

const PRIVATE_SPOGOMI_DYNAMIC_SUFFIXES = ["gestion", "espace", "equipe"] as const;
const PRIVATE_SPOGOMI_DYNAMIC_PATH = new RegExp(
  `^/spogomi/[^/]+/(?:${PRIVATE_SPOGOMI_DYNAMIC_SUFFIXES.join("|")})$`,
);

export const PRIVATE_SPOGOMI_ROBOTS_PATHS = [
  ...PRIVATE_SPOGOMI_STATIC_PATHS,
  ...PRIVATE_SPOGOMI_DYNAMIC_SUFFIXES.map((suffix) => `/spogomi/*/${suffix}`),
] as const;

const PUBLIC_NOINDEX_ROUTE_PREFIXES = [
  "/docs",
  "/error/429",
  "/explorer",
  "/preview/actions/new",
  "/sign-in",
  "/sign-up",
] as const;

export const SEO_REDIRECT_TARGETS = {
  "/admin/godmode": "/admin/console",
  "/en": "/",
  "/conditions-utilisation": "/conditions-generales-utilisation",
  "/community": "/sections/rejoindre-une-action",
  "/sections/community": "/sections/rejoindre-une-action",
  "/open-data": "/sections/open-data",
  "/messagerie": "/sections/messagerie",
  "/gamification": "/sections/gamification",
  "/sections/dm": "/sections/messagerie?tab=dm",
  "/sections/actors": "/sections/annuaire?tab=map",
  "/sections/guide": "/actions/new?panel=meteo",
  "/sections/route": "/actions/new?panel=itineraire",
  "/sections/weather": "/actions/new?panel=meteo",
  [LEGACY_JOIN_FORM_ROUTE]: "/sections/rejoindre-une-action",
  "/learn/sentrainer": "/learn/s-entrainer",
  "/partners/network": "/sections/annuaire",
  "/partners/network/pepite": "/sections/annuaire",
  "/prints/report": "/impressions/rapport",
  "/prints/brigade-verte": "/impressions/brigade-verte",
  "/learn/empreinte-ia": "/reports?tab=empreinte-ia",
  "/onboarding/localisation": "/onboarding",
} as const;

export const PUBLIC_INDEXABLE_SECTION_IDS: ReadonlySet<string> = new Set([
  "annuaire",
  "climate",
  "compost",
  "funding",
  "open-data",
  "recycling",
  "rejoindre-une-action",
] as const);

export const PUBLIC_NOINDEX_SECTION_IDS: ReadonlySet<string> = new Set([
  "feedback",
  "leaderboard",
  "trash-spotter",
] as const);

const PRIVATE_SECTION_IDS: ReadonlySet<string> = new Set([
  "elus",
  "gamification",
  "messagerie",
] as const);

export type SeoRedirectSource = keyof typeof SEO_REDIRECT_TARGETS;

type SeoRedirectPolicy =
  | { classification: "public_seo"; reviewedOn: "2026-12-31" }
  | { classification: "public_transition"; reviewedOn: "2026-12-31"; reviewBy: "2027-06-30" }
  | { classification: "private_transition"; reviewedOn: "2026-12-31"; reviewBy: "2027-06-30"; reason: string };

export const SEO_REDIRECT_POLICIES = {
  "/admin/godmode": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "Preserve compatibility with the protected administration surface; historical traffic is not verified." },
  "/en": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/conditions-utilisation": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/community": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/sections/community": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/open-data": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/messagerie": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "Preserve the established deep link to the authenticated messaging section." },
  "/gamification": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "Preserve the established deep link to the authenticated progression section." },
  "/sections/dm": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "Preserve the direct-message tab transition to the authenticated messaging section." },
  "/sections/actors": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/sections/guide": { classification: "public_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30" },
  "/sections/route": { classification: "public_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30" },
  "/sections/weather": { classification: "public_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30" },
  "/sections/rejoindre-un-formulaire": { classification: "public_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30" },
  "/learn/sentrainer": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/partners/network": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/partners/network/pepite": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/prints/report": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "Keep the legacy URL resolving to the authenticated report surface until references and residual traffic are verified absent." },
  "/prints/brigade-verte": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "Keep the legacy URL resolving to the authenticated report surface until references and residual traffic are verified absent." },
  "/learn/empreinte-ia": { classification: "public_seo", reviewedOn: "2026-12-31" },
  "/onboarding/localisation": { classification: "private_transition", reviewedOn: "2026-12-31", reviewBy: "2027-06-30", reason: "The Clerk sign-up fallback still emits this route; next is sanitized and ref is retained." },
} satisfies Record<SeoRedirectSource, SeoRedirectPolicy>;

export const SEO_HTTP_REDIRECT_SOURCES = Object.keys(
  SEO_REDIRECT_TARGETS,
) as SeoRedirectSource[];

export function isSeoRedirectSource(pathname: string): pathname is SeoRedirectSource {
  return Object.prototype.hasOwnProperty.call(SEO_REDIRECT_TARGETS, pathname);
}

type SeoRedirectSearchParams =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function appendPreservedSearchParams(
  target: string,
  searchParams: SeoRedirectSearchParams,
): string {
  const [pathname, query = ""] = target.split("?", 2);
  const params = new URLSearchParams(query);

  if (searchParams instanceof URLSearchParams) {
    for (const [key, value] of searchParams) {
      if (!params.has(key)) {
        params.append(key, value);
      }
    }
  } else {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value === undefined || params.has(key)) continue;
      for (const item of Array.isArray(value) ? value : [value]) {
        params.append(key, item);
      }
    }
  }
  const serialized = params.toString();
  return serialized ? `${pathname}?${serialized}` : pathname;
}

function toSearchParams(searchParams: SeoRedirectSearchParams): URLSearchParams {
  if (searchParams instanceof URLSearchParams) {
    return new URLSearchParams(searchParams);
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      params.append(key, item);
    }
  }
  return params;
}

function serializeRedirectTarget(pathname: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function buildLegacyCommunityRedirectTarget(
  source: SeoRedirectSource,
  searchParams: SeoRedirectSearchParams,
): string {
  const params = toSearchParams(searchParams);
  const eventId = params.get("eventId")?.trim() || params.get("communityEventId")?.trim() || null;
  const isPartnerAlias =
    !eventId &&
    ((source === "/partners/network" ||
      source === "/partners/network/pepite") ||
      ((source === "/community" || source === "/sections/community") &&
        params.get("tab") === "partners"));

  if (isPartnerAlias) {
    params.delete("tab");
    return serializeRedirectTarget("/sections/annuaire", params);
  }

  if (eventId) {
    params.delete("eventId");
    params.set("communityEventId", eventId);
    if (!params.has("tab") || params.get("tab") === "partners") {
      params.set("tab", "future");
    }
  }

  return serializeRedirectTarget("/sections/rejoindre-une-action", params);
}

function buildLegacyOnboardingRedirectTarget(
  searchParams: SeoRedirectSearchParams,
): string {
  const params = toSearchParams(searchParams);
  const safeNextPath = resolveSafeAuthRedirect(params.get("next") ?? undefined);
  const nextPath = safeNextPath && !safeNextPath.startsWith("/onboarding")
    ? safeNextPath
    : "/onboarding";
  const referralCode = params.get("ref")?.trim();
  const query = new URLSearchParams();
  if (nextPath !== "/onboarding") query.set("next", nextPath);
  if (referralCode) query.set("ref", referralCode);
  const serializedQuery = query.toString().replace(/\+/g, "%20");
  return serializedQuery ? `/onboarding?${serializedQuery}` : "/onboarding";
}

export function buildSeoRedirectTarget(
  source: SeoRedirectSource,
  searchParams: SeoRedirectSearchParams,
): string {
  if (source === "/onboarding/localisation") {
    return buildLegacyOnboardingRedirectTarget(searchParams);
  }
  if (
    source === "/community" ||
    source === "/sections/community" ||
    source === "/partners/network" ||
    source === "/partners/network/pepite"
  ) {
    return buildLegacyCommunityRedirectTarget(source, searchParams);
  }
  return appendPreservedSearchParams(SEO_REDIRECT_TARGETS[source], searchParams);
}

export const ROBOTS_NOINDEX_VALUE = "noindex, nofollow, noarchive";
export const PUBLIC_ROBOTS_NOINDEX_VALUE = "noindex, follow, noarchive";

function matchesPathPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isPrivateAppPath(pathname: string): boolean {
  const isPrivateSpogomiPath = PRIVATE_SPOGOMI_STATIC_PATHS.includes(pathname as (typeof PRIVATE_SPOGOMI_STATIC_PATHS)[number]) ||
    PRIVATE_SPOGOMI_DYNAMIC_PATH.test(pathname);
  return isPrivateSpogomiPath || PRIVATE_APP_ROUTE_PREFIXES.some((prefix) =>
    matchesPathPrefix(pathname, prefix),
  );
}

export function isPublicNoindexPath(pathname: string): boolean {
  return (
    PUBLIC_NOINDEX_ROUTE_PREFIXES.some((prefix) =>
      matchesPathPrefix(pathname, prefix),
    ) || getPublicNoindexSectionRoutes().some((route) =>
      matchesPathPrefix(pathname, route),
    )
  );
}

export function getPublicSectionSitemapPaths(): string[] {
  return RUBRIQUE_REGISTRY.filter(
    (rubrique) =>
      rubrique.kind === "section" &&
      PUBLIC_INDEXABLE_SECTION_IDS.has(rubrique.id) &&
      rubrique.availability === "available" &&
      rubrique.implementation === "finalized",
  )
    .map((rubrique) => rubrique.route)
    .sort((a, b) => a.localeCompare(b, "fr"));
}

export function getPrivateSectionRoutes(): string[] {
  return RUBRIQUE_REGISTRY.filter(
    (rubrique) =>
      rubrique.kind === "section" && PRIVATE_SECTION_IDS.has(rubrique.id),
  )
    .map((rubrique) => rubrique.route)
    .sort((a, b) => a.localeCompare(b, "fr"));
}

export function getPublicNoindexSectionRoutes(): string[] {
  return RUBRIQUE_REGISTRY.filter(
    (rubrique) =>
      rubrique.kind === "section" && PUBLIC_NOINDEX_SECTION_IDS.has(rubrique.id),
  )
    .map((rubrique) => rubrique.route)
    .sort((a, b) => a.localeCompare(b, "fr"));
}
