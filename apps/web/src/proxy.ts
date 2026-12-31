import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { getClerkRuntimeConfig } from "@/lib/clerk-session-config";
import { hasClerkSessionSignal } from "@/lib/auth/clerk-session-signal";
import { isQaPreviewAllowed } from "@/lib/security/qa-preview-policy";
import { isDevAuthBypassEnabled, isLocalhostHost } from "@/lib/auth/dev-auth";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { resolvePublicAppUrl } from "@/lib/app-url.mjs";
import {
  buildSeoRedirectTarget,
  getPublicNoindexSectionRoutes,
  getPrivateSectionRoutes,
  isPublicNoindexPath,
  isPrivateAppPath,
  PUBLIC_ROBOTS_NOINDEX_VALUE,
  ROBOTS_NOINDEX_VALUE,
  SEO_HTTP_REDIRECT_SOURCES,
  type SeoRedirectSource,
} from "@/lib/seo/indexability";
import {
  ADMIN_ROUTE,
  DASHBOARD_ROUTE,
  EXPLORER_ROUTE,
  PARCOURS_ROUTE,
  PROFIL_ROUTE,
  SPONSOR_PORTAL_ROUTE,
} from "@/lib/accueil-pilotage-routes";

export const PROTECTED_APP_PAGE_ROUTE_PREFIXES = [
  ADMIN_ROUTE,
  DASHBOARD_ROUTE,
  "/compte",
  "/missions",
  "/actions/history",
  "/onboarding",
  "/partners/dashboard",
  "/partners/onboarding",
  PARCOURS_ROUTE,
  "/impressions/rapport",
  "/impressions/brigade-verte",
  PROFIL_ROUTE,
  "/reglages",
  SPONSOR_PORTAL_ROUTE,
] as const;

export const CLERK_CONTEXT_ROUTE_PREFIXES = [
  "/pilotage",
  "/reports",
  "/estimateur-token-ia",
  "/spogomi",
  "/actions/new",
  "/signalement",
  "/sections/annuaire",
  "/sections/rejoindre-une-action",
  "/sections/rejoindre-un-formulaire",
  "/sections/gamification",
  "/sections/elus",
  "/sections/messagerie",
  "/sections/trash-spotter",
] as const;

// These API families need Clerk request context for auth() or centralized
// authz helpers. Their handlers keep the authentication/authorization decision
// and therefore remain outside auth.protect() in this proxy.
export const CLERK_CONTEXT_API_ROUTE_PREFIXES = [
  "/api/account",
  "/api/actions",
  "/api/admin",
  "/api/analytics",
  "/api/chat",
  "/api/community",
  "/api/collection-distribution",
  "/api/contact",
  "/api/email",
  "/api/environmental-goals",
  "/api/environmental-impact",
  "/api/gamification",
  "/api/legal-content-reports",
  "/api/missions",
  "/api/newsletter",
  "/api/notifications",
  "/api/organizations",
  "/api/parcours",
  "/api/personal-ai",
  "/api/partners",
  "/api/pilotage",
  "/api/recycling",
  "/api/reports",
  "/api/route",
  "/api/sandbox",
  "/api/send",
  "/api/services",
  "/api/signalements",
  "/api/spogomi",
  "/api/spots",
  "/api/users",
] as const;

export const SEO_HTTP_REDIRECT_MATCHER_PATTERNS = SEO_HTTP_REDIRECT_SOURCES;
export const LOCAL_QA_PREVIEW_MATCHER_PATTERNS = ["/preview/actions/new"] as const;

const toMatcherPatterns = (prefixes: readonly string[]) =>
  prefixes.map((prefix) => `${prefix}(.*)`);

export const PROXY_MATCHER_PATTERNS = [
  ...SEO_HTTP_REDIRECT_MATCHER_PATTERNS,
  ...toMatcherPatterns(PROTECTED_APP_PAGE_ROUTE_PREFIXES),
  ...toMatcherPatterns(CLERK_CONTEXT_ROUTE_PREFIXES),
  ...toMatcherPatterns(CLERK_CONTEXT_API_ROUTE_PREFIXES),
  ...LOCAL_QA_PREVIEW_MATCHER_PATTERNS,
] as const;

const PRIVATE_SECTION_ROUTES = getPrivateSectionRoutes();
const PUBLIC_NOINDEX_SECTION_ROUTES = getPublicNoindexSectionRoutes();

function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function isPublicNoindexRoute(pathname: string): boolean {
  return (
    isPublicNoindexPath(pathname) ||
    PUBLIC_NOINDEX_SECTION_ROUTES.some((route) => matchesRoute(pathname, route))
  );
}

function shouldNoIndex(pathname: string): boolean {
  if (isPrivateAppPath(pathname) || isPublicNoindexRoute(pathname)) {
    return true;
  }

  return PRIVATE_SECTION_ROUTES.some((route) => matchesRoute(pathname, route));
}

function nextWithSeoHeaders(req: NextRequest): NextResponse {
  const pathname = req.nextUrl.pathname;
  const response = NextResponse.next();
  if (shouldNoIndex(pathname)) {
    response.headers.set(
      "X-Robots-Tag",
      isPublicNoindexRoute(pathname)
        ? PUBLIC_ROBOTS_NOINDEX_VALUE
        : ROBOTS_NOINDEX_VALUE,
    );
  }
  return response;
}

function nextForQaPreview(req: NextRequest): NextResponse {
  const response = nextWithSeoHeaders(req);
  if (isQaPreviewAllowed(process.env, req.headers)) {
    // The global report-only CSP posts violation data to Sentry. Local QA
    // renders synthetic fixtures, so keep a report-only policy without its
    // remote report-uri for this loopback-only surface.
    response.headers.set(
      "Content-Security-Policy-Report-Only",
      "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
    );
  }
  if (shouldNoIndex(req.nextUrl.pathname)) {
    response.headers.set("X-Robots-Tag", PUBLIC_ROBOTS_NOINDEX_VALUE);
  }
  return response;
}

export function getSeoHttpRedirectResponse(
  req: NextRequest,
): NextResponse | null {
  const source = req.nextUrl.pathname as SeoRedirectSource;
  if (!SEO_HTTP_REDIRECT_SOURCES.includes(source)) {
    return null;
  }

  const destination = new URL(buildSeoRedirectTarget(source, req.nextUrl.searchParams), getTrustedRequestOrigin(req));
  return NextResponse.redirect(destination, 308);
}

function getTrustedRequestOrigin(req: NextRequest): string {
  const host = req.headers.get("host");
  const forwardedHost = req.headers.get("x-forwarded-host");
  const bindHost = process.env.HOSTNAME;
  if (
    isLocalhostHost(bindHost, true) && isLocalhostHost(host) &&
    (forwardedHost === null || (isLocalhostHost(forwardedHost) && forwardedHost.toLowerCase() === host?.toLowerCase()))
  ) return req.nextUrl.origin;
  return resolvePublicAppUrl();
}

export function isProtectedAppPage(pathname: string): boolean {
  return PROTECTED_APP_PAGE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isClerkContextOnlyRoute(pathname: string): boolean {
  return CLERK_CONTEXT_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

function isSharedReportPdfRequest(req: NextRequest): boolean {
  return req.method === "GET" && /^\/api\/reports\/shared\/[^/]+$/.test(req.nextUrl.pathname);
}

function isPublicReportLibraryRequest(req: NextRequest): boolean {
  if (req.method !== "GET") return false;
  const pathname = req.nextUrl.pathname;
  return pathname === "/api/reports/library" ||
    /^\/api\/reports\/library\/[^/]+$/.test(pathname) ||
    /^\/api\/reports\/library\/[^/]+\/pdf$/.test(pathname);
}

export function isAnonymousSafeApiRequest(req: NextRequest): boolean {
  if (req.method !== "GET") {
    return req.nextUrl.pathname === "/api/spogomi/team-form";
  }

  const pathname = req.nextUrl.pathname;
  return [
    "/api/actions/map",
    "/api/actions/map/initial-nearest",
    "/api/actions/group-join",
    "/api/partners/published-directory",
    "/api/community/events",
    "/api/spogomi/team-access",
  ].includes(pathname) || pathname.startsWith("/api/spogomi/public/") || pathname === "/api/spogomi/team-form" || isSharedReportPdfRequest(req) || isPublicReportLibraryRequest(req);
}

function shouldSkipClerkForAnonymousPublicRequest(req: NextRequest): boolean {
  if (req.method === "GET" && ([
    "/api/actions/map",
    "/api/actions/map/initial-nearest",
    "/api/partners/published-directory",
  ].includes(req.nextUrl.pathname) || isSharedReportPdfRequest(req) || isPublicReportLibraryRequest(req))) {
    return true;
  }

  if (hasClerkSessionSignal(req.headers)) {
    return false;
  }

  return (
    (isClerkContextOnlyRoute(req.nextUrl.pathname) && !req.nextUrl.pathname.startsWith("/spogomi")) ||
    isAnonymousSafeApiRequest(req)
  );
}

function clerkUnavailableResponse(req: NextRequest): NextResponse {
  if (isClerkContextOnlyRoute(req.nextUrl.pathname)) {
    return nextWithSeoHeaders(req);
  }

  if (isApiRoute(req.nextUrl.pathname)) {
    if (isAnonymousSafeApiRequest(req)) {
      return nextWithSeoHeaders(req);
    }

    return NextResponse.json(
      {
        error: "Clerk authentication indisponible temporairement.",
        kind: "permission",
      },
      { status: 401 },
    );
  }

  const currentRoute = `${req.nextUrl.pathname}${req.nextUrl.search}`;
  const signInUrl = new URL(buildSignInRedirectHref(currentRoute), getTrustedRequestOrigin(req));
  return NextResponse.redirect(signInUrl);
}

export const APP_SHELL_ROUTE_PREFIXES = [
  "/actions",
  ADMIN_ROUTE,
  DASHBOARD_ROUTE,
  "/missions",
  EXPLORER_ROUTE,
  "/learn",
  "/methodologie",
  PARCOURS_ROUTE,
  "/partners",
  "/impressions",
  PROFIL_ROUTE,
  "/reports",
  "/estimateur-token-ia",
  "/sections",
  "/signalement",
  SPONSOR_PORTAL_ROUTE,
] as const;

export function isAppShellRoute(pathname: string): boolean {
  return APP_SHELL_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

const clerkRuntime = getClerkRuntimeConfig();

const clerkProxy = clerkMiddleware(
  async (auth, req) => {
    const bypassClerk = isDevAuthBypassEnabled(req.headers.get("host"), req.headers.get("x-forwarded-host"));
    if (!bypassClerk && isProtectedAppPage(req.nextUrl.pathname)) {
      await auth.protect();
    }

    return nextWithSeoHeaders(req);
  },
  {
    domain: clerkRuntime.proxyUrl ? undefined : clerkRuntime.domain,
    proxyUrl: clerkRuntime.proxyUrl,
    isSatellite: clerkRuntime.proxyUrl ? undefined : clerkRuntime.isSatellite,
    satelliteAutoSync: clerkRuntime.proxyUrl ? undefined : clerkRuntime.satelliteAutoSync,
    authorizedParties: clerkRuntime.authorizedParties,
  },
);

export async function proxy(req: NextRequest, evt: NextFetchEvent) {
  if (req.nextUrl.pathname === "/preview/actions/new") {
    return nextForQaPreview(req);
  }
  const seoRedirect = getSeoHttpRedirectResponse(req);
  if (seoRedirect) {
    return seoRedirect;
  }

  // Even when local page protection is bypassed, run Clerk middleware so
  // server components and API handlers calling auth() receive request context.
  if (
    !isDevAuthBypassEnabled(req.headers.get("host"), req.headers.get("x-forwarded-host")) &&
    shouldSkipClerkForAnonymousPublicRequest(req)
  ) {
    return nextWithSeoHeaders(req);
  }

  try {
    const response = await clerkProxy(req, evt);
    return response;
  } catch (error) {
    console.error("Proxy fallback: Clerk middleware failure", error);
    if (!isDevAuthBypassEnabled(req.headers.get("host"), req.headers.get("x-forwarded-host"))) {
      return clerkUnavailableResponse(req);
    }
    return nextWithSeoHeaders(req);
  }
}

export const config = {
  // Keep this literal: Next statically analyzes proxy matcher exports at build time.
  matcher: [
    "/admin/godmode",
    "/en",
    "/conditions-utilisation",
    "/community",
    "/sections/community",
    "/open-data",
    "/messagerie",
    "/gamification",
    "/sections/dm",
    "/sections/actors",
    "/sections/guide",
    "/sections/route",
    "/sections/weather",
    "/sections/rejoindre-un-formulaire",
    "/learn/sentrainer",
    "/partners/network",
    "/partners/network/pepite",
    "/prints/report",
    "/prints/brigade-verte",
    "/learn/empreinte-ia",
    "/onboarding/localisation",
    "/admin(.*)",
    "/dashboard(.*)",
    "/compte(.*)",
    "/missions(.*)",
    "/actions/history(.*)",
    "/onboarding(.*)",
    "/partners/dashboard(.*)",
    "/partners/onboarding(.*)",
    "/parcours(.*)",
    "/impressions/rapport(.*)",
    "/impressions/brigade-verte(.*)",
    "/profil(.*)",
    "/reglages(.*)",
    "/sponsor-portal(.*)",
    "/pilotage(.*)",
    "/reports(.*)",
    "/estimateur-token-ia(.*)",
    "/spogomi(.*)",
    "/actions/new(.*)",
    "/signalement(.*)",
    "/sections/annuaire(.*)",
    "/sections/rejoindre-une-action(.*)",
    "/sections/rejoindre-un-formulaire(.*)",
    "/sections/gamification(.*)",
    "/sections/elus(.*)",
    "/sections/messagerie(.*)",
    "/sections/trash-spotter(.*)",
    "/api/account(.*)",
    "/api/actions(.*)",
    "/api/admin(.*)",
    "/api/analytics(.*)",
    "/api/chat(.*)",
    "/api/community(.*)",
    "/api/collection-distribution(.*)",
    "/api/contact(.*)",
    "/api/email(.*)",
    "/api/environmental-goals(.*)",
    "/api/environmental-impact(.*)",
    "/api/gamification(.*)",
    "/api/legal-content-reports(.*)",
    "/api/missions(.*)",
    "/api/newsletter(.*)",
    "/api/notifications(.*)",
    "/api/organizations(.*)",
    "/api/parcours(.*)",
    "/api/personal-ai(.*)",
    "/api/partners(.*)",
    "/api/pilotage(.*)",
    "/api/recycling(.*)",
    "/api/reports(.*)",
    "/api/route(.*)",
    "/api/sandbox(.*)",
    "/api/send(.*)",
    "/api/services(.*)",
    "/api/signalements(.*)",
    "/api/spogomi(.*)",
    "/api/spots(.*)",
    "/api/users(.*)",
    "/preview/actions/new",
  ],
};
