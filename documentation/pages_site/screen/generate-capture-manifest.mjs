import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolveCaptureViewAvailability } from "./capture-availability.mjs";
import { extractIndexEntries } from "../../../scripts/checks/pages-site-route-drift-routes.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const indexPath = path.join(repoRoot, "documentation/pages_site/INDEX.md");
const manifestPath = path.join(screenRoot, "capture-manifest.json");
const navigationPath = path.join(repoRoot, "apps/web/src/lib/navigation.ts");
const navigationLoader = path.join(repoRoot, "scripts/gamification/ts-loader.mjs");
const sommaireSourcePath = path.join(repoRoot, "apps/web/src/app/(app)/explorer/page.tsx");
const routeConstantsPath = path.join(repoRoot, "apps/web/src/lib/accueil-pilotage-routes.ts");

function loadDisplayedNavigationRoutes() {
  const sommaireSource = fs.readFileSync(sommaireSourcePath, "utf8");
  const routeConstants = fs.readFileSync(routeConstantsPath, "utf8");
  if (!/getNavigationSommaireSpacesForProfile/u.test(sommaireSource)
    || !/items\.filter\(\(item\)\s*=>\s*item\.href\s*!==\s*EXPLORER_ROUTE\)/u.test(sommaireSource)) {
    throw new Error("Sommaire navigation projection changed; refresh navigation metadata evidence");
  }
  const sommaireRoute = routeConstants.match(/EXPLORER_ROUTE\s*=\s*["']([^"']+)["']/u)?.[1];
  if (!sommaireRoute) throw new Error("Cannot resolve EXPLORER_ROUTE from runtime route constants");
  const moduleSpecifier = `./${path.relative(repoRoot, navigationPath).replaceAll(path.sep, "/")}`;
  const source = `
    import { getNavigationSommaireSpacesForProfile } from ${JSON.stringify(moduleSpecifier)};
    const profiles = ["benevole", "coordinateur", "scientifique", "entreprise", "elu", "admin", "max"];
    const result = Object.fromEntries(profiles.map((profile) => {
      const spaces = getNavigationSommaireSpacesForProfile(profile, "exhaustif", "fr");
      return [profile, spaces.flatMap((space) => space.items)
        .filter((item) => item.href !== ${JSON.stringify(sommaireRoute)})
        .map((item) => ({ route: item.href, routeId: item.routeId }))];
    }));
    console.log(JSON.stringify(result));
  `;
  const output = execFileSync(process.execPath, [
    "--no-warnings",
    "--experimental-loader",
    `./${path.relative(repoRoot, navigationLoader).replaceAll(path.sep, "/")}`,
    "--input-type=module",
    "-e",
    source,
  ], { cwd: repoRoot, encoding: "utf8" });
  return JSON.parse(output.trim());
}

function getIndexSourcePath(indexContent, lineNumber) {
  const line = indexContent.split(/\r?\n/u)[lineNumber - 1] ?? "";
  return line.match(/`(apps\/web\/src\/[^`]+)`\s*\|?\s*$/u)?.[1] ?? null;
}

function readOwnerContent(ownerPath) {
  if (!ownerPath) return "";
  if (fs.existsSync(ownerPath)) return fs.readFileSync(ownerPath, "utf8");
  const relativePath = path.relative(repoRoot, ownerPath).replaceAll(path.sep, "/");
  try { return execFileSync("git", ["show", `HEAD:${relativePath}`], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
  catch { return ""; }
}

function getDynamicParams(route) {
  return [...route.matchAll(/\[(?:\.\.\.)?([^\]]+)\]/gu)].map((match) => match[1]);
}

function routePatternAsRegex(route) {
  const source = route.split(/(\[[^\]]+\])/gu)
    .map((part) => part.startsWith("[") ? "[^/?#]+" : part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("");
  return new RegExp(`^${source}(?:[?#]|$)`, "u");
}

function collectUrlViewEvidence(route, ownerContent) {
  const routePattern = routePatternAsRegex(route);
  const urls = new Set();
  for (const match of ownerContent.matchAll(/(?:https?:\/\/[^\s`<>"']+)?\/[A-Za-z0-9_./\[\]-]+(?:\?[^\s`<>"')]+)?(?:#[A-Za-z0-9_-]+)?/gu)) {
    const candidate = match[0].replace(/[.,;:]+$/u, "");
    if (routePattern.test(candidate)) urls.add(candidate);
  }
  const queryViews = new Set();
  const anchors = new Set();
  const urlStates = new Set();
  const unresolvedQueryParams = new Set();
  for (const url of urls) {
    try {
      const parsed = new URL(url, "https://capture.invalid");
      const sensitiveParams = [...parsed.searchParams.keys()].filter((key) => /(?:token|invite|id|slug|resume|session|receipt|proof|code|secret|email|user)/iu.test(key));
      for (const key of sensitiveParams) unresolvedQueryParams.add(key);
      if ((parsed.search || parsed.hash) && sensitiveParams.length === 0) {
        urlStates.add(`${parsed.search}${parsed.hash}`);
      }
      const tab = parsed.searchParams.get("tab");
      if (tab) queryViews.add(`tab=${tab}`);
      if (parsed.hash) anchors.add(parsed.hash.slice(1));
      for (const [key, value] of parsed.searchParams) {
        if (key !== "tab") queryViews.add(sensitiveParams.includes(key) ? `${key}=<fixture-required>` : `${key}=${value}`);
      }
    } catch { /* malformed documentation links are separately caught by governance */ }
  }
  const tabEvidence = ownerContent.split(/\r?\n/u)
    .filter((line) => /\b(?:onglets?|tabs?|vues principales)\b/iu.test(line))
    .map((line) => line.trim())
    .filter(Boolean);
  return {
    default: { id: "default", expected: "owner-fiche default view" },
    queryVariants: [...queryViews].sort(),
    anchors: [...anchors].sort(),
    urlStates: [...urlStates].sort(),
    unresolvedQueryParams: [...unresolvedQueryParams].sort(),
    tabEvidence,
    source: "URL references and tab notes in the canonical owner fiche",
  };
}

export function parseCapturePlan(ownerContent, ownerPath = path.join(repoRoot, "capture-plan-test.md"), seen = new Set()) {
  const block = ownerContent.match(/```capture-plan\s*\r?\n([\s\S]*?)\r?\n```/u)?.[1];
  if (!block) return null;
  let plan;
  try { plan = JSON.parse(block); }
  catch (error) { throw new Error(`Invalid capture-plan JSON in ${path.relative(repoRoot, ownerPath)}: ${error.message}`); }
  if (typeof plan.reuse === "string") {
    const sharedPath = path.resolve(path.dirname(ownerPath), plan.reuse);
    if (seen.has(sharedPath)) throw new Error(`Cyclic capture-plan reuse in ${path.relative(repoRoot, sharedPath)}`);
    seen.add(ownerPath);
    const sharedContent = fs.readFileSync(sharedPath, "utf8");
    return parseCapturePlan(sharedContent, sharedPath, seen);
  }
  if (!Array.isArray(plan.views) || plan.views.some((view) => !view.id || !view.kind || typeof view.id !== "string")) {
    throw new Error(`Capture plan must declare named views in ${path.relative(repoRoot, ownerPath)}`);
  }
  const ids = new Set();
  for (const view of plan.views) {
    if (ids.has(view.id)) throw new Error(`Duplicate capture view ${view.id} in ${path.relative(repoRoot, ownerPath)}`);
    ids.add(view.id);
    if (view.dom && (!view.dom.selector || (!view.dom.text && !view.dom.attribute))) {
      throw new Error(`Capture view ${view.id} needs a DOM selector and text/attribute evidence`);
    }
    if (view.kind === "tab" || view.kind === "subview" || view.kind === "url-state" || view.kind === "section-state") {
      const observableSelection = /aria-(?:selected|current|expanded)|data-state/u.test(view.dom?.selector ?? "");
      const panelSelector = view.dom?.panel?.selector?.trim();
      const genericPanelOnly = Boolean(panelSelector && ["main", "[role=main]", '[role="main"]', "[role='main']"].includes(panelSelector) && !view.dom?.panel?.text?.trim());
      if (!view.dom?.selector || (!view.dom.text && !view.dom.attribute) || (!panelSelector && !observableSelection) || genericPanelOnly) {
        throw new Error(`Subview ${view.id} needs observable active-control and visible-panel evidence`);
      }
    }
    if (view.dom?.attribute && typeof view.dom.attribute === "string" && view.dom.contains) {
      view.dom.attribute = { attribute: view.dom.attribute, contains: view.dom.contains };
      delete view.dom.contains;
    }
  }
  return plan;
}

function stableId(prefix, value) {
  const slug = String(value).normalize("NFKD").replace(/[\u0300-\u036f]/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 48) || (String(value) === "/" ? "home" : "surface");
  const digest = createHash("sha256").update(String(value)).digest("hex").slice(0, 10);
  return `${prefix}-${slug}-${digest}`;
}

function captureType(route, view) {
  if (route.localQaOnly) return "QA";
  if (view.kind === "access-gate" || view.kind === "qa" || view.kind === "business-precondition") return "QA";
  if (route.compatibilityRender && (view.id === "default" || view.kind === "default")) return "COMPATIBILITY_RENDER";
  return view.id === "default" || view.kind === "default" || view.kind === "anonymous-preview" ? "PAGE" : "SUBVIEW";
}

const PROFILE_LABELS = {
  benevole: "Bénévole", coordinateur: "Coordinateur", scientifique: "Scientifique",
  entreprise: "Entreprise", elu: "Élu", admin: "Administrateur", max: "IMU",
  "partner-session": null, anonymous: null,
};

function resolveCaptureContext(entry, ownerContent, ownerPath, runtimeSource) {
  const urlViews = collectUrlViewEvidence(entry.route, ownerContent);
  const plan = ownerPath ? parseCapturePlan(ownerContent, ownerPath) : null;
  const publicRoute = entry.documentedAccessModes.includes("public-visible")
    || entry.documentedAccessModes.includes("clerk-context");
  const anonymousPreview = entry.route === "/preview/actions/new";
  const localQaOnly = entry.documentedAccessModes.includes("local-qa-only");
  let profile = anonymousPreview ? "anonymous" : plan?.sessionProfile ?? (publicRoute ? "anonymous" : "benevole");
  let session = anonymousPreview ? "anonymous-required" : plan?.sessionRequirement ?? (publicRoute ? "anonymous-required" : "authenticated");
  let businessAuthorization = plan?.businessAuthorization ?? "none documented";

  if (entry.pageType.includes("auth-entry") || ["/sign-in", "/sign-up"].includes(entry.route)) {
    profile = "anonymous";
    session = "anonymous-required";
  } else if (entry.pageType.includes("partner-session") || entry.route.endsWith("/equipe")) {
    profile = "partner-session";
    session = "revocable event/team invitation session";
    businessAuthorization = "invitation scoped to one event and team";
  } else if (entry.pageType.includes("max-only")) {
    profile = "max";
    businessAuthorization = "active max role / canonical creator access";
  } else if (entry.pageType.includes("admin-like") || entry.route === "/admin" || entry.route.startsWith("/admin/") || entry.route === "/partners/dashboard") {
    profile = "admin";
    businessAuthorization = "effective admin capability; max is used only for max-only entries";
  } else if (entry.route === "/pilotage") {
    profile = "coordinateur";
    businessAuthorization = "active coordinator role plus resource-scoped organizer mandate";
  } else if (entry.route === "/sponsor-portal") {
    profile = "entreprise";
    businessAuthorization = "organization/site/campaign mandate and capability checks from the enterprise contract";
  }
  if (entry.route === "/sections/elus") {
    profile = "elu";
    businessAuthorization = "active elected-representative role; anonymous presentation is disabled";
  } else if (entry.route === "/spogomi/[eventSlug]/espace") {
    businessAuthorization = "active organizer mandate for the selected published event; read-only authorized fixture required";
  } else if (entry.route === "/actions/invite/[token]") {
    businessAuthorization = "valid action invitation token scoped to the invited action and recipient; synthetic authorized token fixture required";
  } else if (entry.route === "/missions/[id]") {
    businessAuthorization = "mission visibility and participant eligibility scoped to the selected mission; synthetic authorized mission fixture required";
  } else if (entry.route === "/prints/brigade-verte") {
    businessAuthorization = "authenticated owner plus two verified action proofs; synthetic proof fixtures required";
  } else if (entry.route === "/admin/brigade-verte/[actionId]") {
    profile = "max";
    businessAuthorization = "active max role plus action-specific qualification permission; synthetic action fixture required";
  }

  if (entry.route === "/spogomi/[eventSlug]/equipe") {
    businessAuthorization = "revocable partner session scoped to one event and team, created from an authorized synthetic invitation";
  }

  if (plan?.sessionProfile && !anonymousPreview) profile = plan.sessionProfile;
  if (plan?.sessionRequirement && !anonymousPreview) session = plan.sessionRequirement;
  if (plan?.businessAuthorization) businessAuthorization = plan.businessAuthorization;

  const dynamicParams = getDynamicParams(entry.route);
  const knownValues = Object.fromEntries(dynamicParams
    .filter((name) => name === "profile")
    .map((name) => [name, "benevole"]));
  const unresolvedPathParams = dynamicParams.filter((name) => !(name in knownValues));
  const unresolvedParams = [...unresolvedPathParams, ...urlViews.unresolvedQueryParams.map((name) => `query:${name}`)];
  const captureUrlTemplate = entry.route.replace(/\[profile\]/gu, "benevole");
  const pageTitle = ownerContent.match(/^#\s+(.+)$/mu)?.[1]?.trim() ?? entry.route.split("/").filter(Boolean).at(-1)?.replace(/[-_]/gu, " ") ?? "Accueil";
  const captureUrl = unresolvedPathParams.length ? null : captureUrlTemplate;
  const businessFixtureRequirements = plan?.businessRequirements ?? [];
  const urlViewsAsTargets = urlViews.urlStates.map((state) => {
    const parsed = new URL(state, "https://capture.invalid");
    const query = Object.fromEntries(parsed.searchParams.entries());
    const tab = parsed.searchParams.get("tab");
    const id = ([tab, ...[...parsed.searchParams.entries()].filter(([key]) => key !== "tab").map(([key, value]) => `${key}-${value}`)]
      .filter(Boolean).join("-") || parsed.hash.slice(1) || "documented-state").replace(/[^a-zA-Z0-9_-]+/gu, "-");
    const stateId = tab ? id : `legacy-${id}`;
    return { id: stateId, kind: tab ? "tab" : "url-state", query, anchor: parsed.hash, sessionProfile: entry.route === "/reports" && ["empreinte-ia", "quotas"].includes(tab) ? "anonymous" : undefined };
  });
  const declaredViews = plan?.views ?? [];
  const viewDefinitions = [
    ...(declaredViews.some((view) => view.id === "default" || view.kind === "anonymous-preview") ? [] : [{ id: "default", kind: "default", query: {}, anchor: "", sessionProfile: plan?.sessionProfile }]),
    ...declaredViews,
    ...urlViewsAsTargets.filter((urlView) => !declaredViews.some((view) => JSON.stringify(view.query ?? {}) === JSON.stringify(urlView.query ?? {}) && (view.anchor ?? "") === (urlView.anchor ?? ""))),
  ];
  const captureViews = viewDefinitions.map((view) => {
    const query = view.query ?? {};
    const url = new URL(captureUrlTemplate, "https://capture.invalid");
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    const anchor = view.anchor ?? "";
    if (anchor) url.hash = anchor.startsWith("#") ? anchor : `#${anchor}`;
    return {
      id: view.id,
      capture_id: stableId("capture", `${entry.route}::${view.id}`),
      type: captureType({ compatibilityRender: entry.route === "/profil", localQaOnly }, view),
      title: view.title ?? view.dom?.text ?? (view.kind === "access-gate" ? `Accès anonyme · ${pageTitle}` : view.kind === "business-precondition" ? `Précondition métier · ${pageTitle}` : pageTitle),
      pageTitle,
      kind: view.kind,
      route: `${url.pathname}${url.search}${url.hash}`,
      sessionProfile: view.sessionProfile ?? profile,
      expectedQuery: query,
      expectedAnchor: url.hash,
      expectedAccess: view.expectedAccess ?? (localQaOnly ? "local QA launcher, explicit opt-in, loopback bind only" : profile === "anonymous" ? "public" : profile === "admin" || profile === "max" ? "authorized role" : "authenticated"),
      activeSubview: view.dom ?? null,
      actions: view.actions ?? [],
      businessRequirements: view.businessRequirements ?? [],
      fixture: {
        queryParams: Object.fromEntries(Object.keys(query).filter((key) => /(?:token|invite|id|slug|resume|session|receipt|proof|code|secret|email|user)/iu.test(key)).map((key) => [key, "<fixture-required>"])),
        dynamicParams: Object.fromEntries(unresolvedPathParams.map((parameter) => [parameter, null])),
        businessRequirements: [...new Set([...(plan?.businessRequirements ?? []), ...(view.businessRequirements ?? [])])],
        status: unresolvedPathParams.length || Object.keys(query).some((key) => /(?:token|invite|id|slug|resume|session|receipt|proof|code|secret|email|user)/iu.test(key)) || (plan?.businessRequirements?.length ?? 0) + (view.businessRequirements?.length ?? 0) > 0
          ? "required-before-capture"
          : "ready-for-authorized-view",
      },
      requiredHarnesses: [
        ...(localQaOnly ? ["local QA launcher: CMM_QA_PREVIEWS=1, CMM_QA_BIND_HOST=127.0.0.1, HOSTNAME=127.0.0.1; bind and browser on 127.0.0.1"] : []),
        ...((view.sessionProfile ?? profile) !== "anonymous" ? [`authorized storage state: ${view.sessionProfile ?? profile}`] : []),
        ...[...new Set([...(plan?.businessRequirements ?? []), ...(view.businessRequirements ?? [])])].map((requirement) => `approved local business fixture: ${requirement}`),
        ...unresolvedPathParams.map((parameter) => `synthetic dynamic path fixture: ${parameter}`),
        ...Object.keys(query).filter((key) => /(?:token|invite|id|slug|resume|session|receipt|proof|code|secret|email|user)/iu.test(key)).map((parameter) => `synthetic query fixture: ${parameter}`),
      ],
      expectedRole: view.expectedRole ?? (view.sessionProfile ?? profile),
    };
  });
  for (const view of captureViews) {
    if (view.type === "SUBVIEW" && !view.activeSubview) {
      throw new Error(`Subview ${entry.route}#${view.id} has no observable active-control and panel assertion`);
    }
  }
  if (entry.route === "/prints/brigade-verte" && !businessFixtureRequirements.includes("twoVerifiedActiveActions")) throw new Error("Print Brigade Verte must declare its two-proof precondition in the owner capture plan.");
  if (businessFixtureRequirements.length) unresolvedParams.push(...businessFixtureRequirements.map((name) => `business:${name}`));
  const previewOnly = entry.route === "/parcours" || entry.route === "/parcours/[profile]";
  if (previewOnly && (!plan || profile !== "anonymous")) throw new Error(`${entry.route} must define its anonymous preview capture plan.`);
  if (captureUrl && entry.documentedAccessModes.includes("auth-disabled-gate") && profile !== "anonymous") {
    captureViews.push({
      id: "anonymous-access-gate",
      capture_id: stableId("capture", `${entry.route}::anonymous-access-gate`),
      type: "QA",
      title: `Accès anonyme · ${pageTitle}`,
      pageTitle,
      kind: "access-gate",
      route: captureUrl,
      sessionProfile: "anonymous",
      expectedQuery: {},
      expectedAnchor: "",
      expectedAccess: "locked/refused view; private business data is not loaded",
      activeSubview: {
        selector: 'section[data-auth-gate-mode="disabled"]',
        text: "Connexion requise",
        panel: { selector: 'section[data-auth-gate-mode="disabled"] [data-auth-gate-card="true"]' },
      },
      actions: [],
      businessRequirements: [],
      requiredHarnesses: [],
      expectedRole: "anonymous",
      fixture: { businessRequirements: [], status: "ready-for-authorized-view" },
    });
  }

  return {
    sessionProfile: profile,
    sessionRequirement: session,
    businessAuthorization,
    accessScenarios: [
      { sessionProfile: profile, expected: localQaOnly ? "local QA launcher with CMM_QA_PREVIEWS=1, CMM_QA_BIND_HOST=127.0.0.1 and HOSTNAME=127.0.0.1; deployed and proxied requests denied" : "documented page or view access", businessAuthorization },
      ...(plan?.additionalAccessScenarios ?? []),
      ...(previewOnly
        ? [{ sessionProfile: "authenticated", expected: "conditional redirect to the active role's canonical parcours/profile; no autonomous page render", businessAuthorization }]
        : []),
      ...(entry.documentedAccessModes.includes("auth-disabled-gate")
        ? [{ sessionProfile: "anonymous", expected: "locked/refused view; private business data is not loaded", businessAuthorization: "no authenticated session" }]
        : []),
    ],
    fixture: {
      environment: localQaOnly ? "local launcher only; CMM_QA_PREVIEWS=1; CMM_QA_BIND_HOST=127.0.0.1; HOSTNAME=127.0.0.1; deployed/proxied access refused" : "local or explicitly approved non-production QA only",
      dataPolicy: "synthetic or explicitly authorized fixtures; no real personal data, no production mutation",
      dynamicParams: Object.fromEntries(dynamicParams.map((name) => [name, knownValues[name] ?? null])),
      unresolvedQueryParams: urlViews.unresolvedQueryParams,
      unresolvedParams: unresolvedPathParams,
      provisionFrom: ownerContent.includes("fixture") ? "owner fiche and its referenced contract/test fixtures" : "owner fiche, runtime test fixture, and approved QA setup",
      businessRequirements: businessFixtureRequirements,
      status: unresolvedPathParams.length || businessFixtureRequirements.length ? "required-before-capture" : "ready-for-authorized-view",
    },
    captureGaps: [
      ...unresolvedPathParams.map((requirement) => ({ requirement, status: "required-before-capture", scope: "route" })),
      ...businessFixtureRequirements.map((requirement) => ({ requirement: `business:${requirement}`, status: "required-before-capture", scope: "route" })),
    ],
    captureUrl,
    captureUrlTemplate,
    pageTitle,
    conditionalRedirect: plan?.conditionalRedirect ?? (previewOnly ? { authenticated: "redirect to role-appropriate canonical destination", anonymous: "locked preview" } : null),
    assertionPlan: {
      pageIdentity: { expectedPath: captureUrl, runtimeSource, dom: { selector: "main", visible: true, nonEmptyText: true } },
      access: { scenarios: [
        { sessionProfile: profile, expected: "documented page or view access", businessAuthorization },
        ...(entry.documentedAccessModes.includes("auth-disabled-gate")
          ? [{ sessionProfile: "anonymous", expected: "locked/refused view; private business data is not loaded", businessAuthorization: "no authenticated session" }]
          : []),
      ] },
      role: { expectedProfile: profile, expectedLabel: PROFILE_LABELS[profile] ?? null, evidence: profile === "anonymous" ? "absence of the active-profile menu" : profile === "partner-session" ? "partner-session storage state" : "active-profile menu label" },
      activeSubview: {
        default: "assert the owner-fiche default view",
        queryVariants: [...(urlViews?.queryVariants ?? [])],
        anchors: [...(urlViews?.anchors ?? [])],
        ownerTabEvidence: [...(urlViews?.tabEvidence ?? [])],
        views: captureViews.map(({ id, kind, activeSubview, expectedQuery, expectedAnchor }) => ({ id, kind, activeSubview, expectedQuery, expectedAnchor })),
      },
      sideEffects: "read-only capture; do not submit forms or execute business mutations",
    },
    captureViews,
  };
}

export function buildCaptureManifest({ indexContent = fs.readFileSync(indexPath, "utf8"), navigationRoutes = loadDisplayedNavigationRoutes() } = {}) {
  const entries = extractIndexEntries(indexContent);
  const routes = [];
  const routeByPath = new Map();
  const displayedByProfile = Object.fromEntries(Object.entries(navigationRoutes).map(([profile, items]) => [
    profile,
    items.map((item) => ({ route: item.route, routeId: item.routeId })),
  ]));
  for (const entry of entries) {
    const indexLineText = indexContent.split(/\r?\n/u)[entry.line - 1] ?? "";
    const indexSource = getIndexSourcePath(indexContent, entry.line);
    const pureRedirect = entry.isAliasOrRedirect || /\bpermanent redirect\b/iu.test(entry.pageType);
    const isGenericPattern = entry.isGenericDynamicPattern;
    const ownerPath = entry.readmePath ? path.resolve(path.dirname(indexPath), entry.readmePath) : null;
    const ownerContent = readOwnerContent(ownerPath);
    const runtimeSourcePath = indexSource ? path.join(repoRoot, indexSource) : null;
    if (ownerContent && (!runtimeSourcePath || !fs.existsSync(runtimeSourcePath))) {
      throw new Error(`Canonical owner entry is missing its runtime source: ${entry.route}`);
    }
    const dynamicParams = getDynamicParams(entry.route);
    let classification = "AUTOMATED";
    let reason = "canonical owner fiche is automatically capturable; Sommaire projection is navigation metadata only";
    if (pureRedirect) {
      classification = "PURE_REDIRECT";
      reason = "redirect/alias row; no separate page capture";
    } else if (isGenericPattern || !entry.readmePath) {
      classification = "PATTERN_ONLY";
      reason = "generic route pattern has no independent canonical owner fiche";
    }

    const record = {
      route: entry.route,
      routePattern: entry.route,
      surface_id: classification === "AUTOMATED" ? stableId("surface", entry.route) : null,
      dynamicParams,
      ownerFiche: entry.readmePath,
      runtimeSource: indexSource,
      indexLine: entry.line,
      accessDescription: entry.pageType,
      classification,
      classificationReason: reason,
      compatibilityRender: /COMPATIBILITY_RENDER/iu.test(indexLineText),
      sommaireProfiles: Object.entries(displayedByProfile)
        .filter(([, items]) => items.some((item) => item.route === entry.route))
        .map(([profile]) => profile),
      urlViews: ownerContent ? collectUrlViewEvidence(entry.route, ownerContent) : null,
    };

    if (ownerContent && indexSource && classification === "AUTOMATED") Object.assign(record, resolveCaptureContext(entry, ownerContent, ownerPath, indexSource));
    if (routeByPath.has(entry.route)) {
      throw new Error(`Duplicate INDEX route prevents an exhaustive capture manifest: ${entry.route}`);
    }
    routeByPath.set(entry.route, record);
    routes.push(record);
  }

  const automatedSurfaces = routes.filter((route) => route.classification === "AUTOMATED");
  const redirects = routes.filter((route) => route.classification === "PURE_REDIRECT");
  const patterns = routes.filter((route) => route.classification === "PATTERN_ONLY");
  const expectedCaptures = automatedSurfaces.flatMap((route) => (route.captureViews ?? []).flatMap((view) => ["desktop", "mobile"].map((viewport) => ({
    surface_id: route.surface_id,
    capture_id: `${view.capture_id}-${viewport}`,
    title: view.title,
    type: view.type,
    route: view.route,
    viewId: view.id,
    viewport,
    sessionProfile: view.sessionProfile,
    expectedRole: view.expectedRole ?? view.sessionProfile ?? route.sessionProfile,
    readiness: resolveCaptureViewAvailability(route, view).status,
    availabilityReasons: resolveCaptureViewAvailability(route, view).missing,
    requiredHarnesses: view.requiredHarnesses,
  }))));
  return {
    schemaVersion: 2,
    manifestType: "generated-capture-plan",
    canonicalRouteOwner: "documentation/pages_site/INDEX.md plus its linked owner fiches",
    runtimeNavigationSource: "apps/web/src/lib/navigation.ts#getNavigationSommaireSpacesForProfile",
    sommaireProjection: "navigation metadata only; does not exclude owner surfaces from capture",
    navigationMode: "exhaustif",
    sommaireDisplayedRoutes: displayedByProfile,
    summary: {
      indexEntries: routes.length,
      canonicalOwnedSurfaces: automatedSurfaces.length,
      automatedSurfaces: automatedSurfaces.length,
      pureRedirects: redirects.length,
      genericPatternsWithoutOwner: patterns.length,
      expectedCaptureTargets: expectedCaptures.length,
      fixtureBlockedCaptures: expectedCaptures.filter((capture) => capture.readiness !== "ready-for-authorized-view").length,
      compatibilityRendersKept: automatedSurfaces.filter((route) => route.compatibilityRender).map((route) => route.route),
    },
    expectedCaptures,
    routes,
  };
}

function writeCaptureManifest(outputPath = manifestPath) {
  const manifest = buildCaptureManifest();
  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const manifest = writeCaptureManifest();
  console.log(`CAPTURE_MANIFEST: PASS ${manifest.summary.indexEntries} INDEX entries; ${manifest.summary.canonicalOwnedSurfaces} owner surfaces; ${manifest.summary.expectedCaptureTargets} desktop/mobile targets; ${manifest.summary.pureRedirects} pure redirects; ${manifest.summary.genericPatternsWithoutOwner} generic patterns`);
}
