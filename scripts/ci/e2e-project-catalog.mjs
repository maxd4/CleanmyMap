// Canonical E2E project catalog shared by select-e2e-sql-plan.mjs and
// e2e/run-github-actions-persistent.mjs.

export const CI_EXECUTABLE_PROJECTS = Object.freeze([
  {
    name: "local public",
    requiresAuth: false,
    specPatterns: [
      /^e2e\/(?:smoke-public|reports-public|ui-consistency-geometry|footer-responsive-public|navigation-ribbon-variants|network-demand-public|public-first-campaign|public-interactions-campaign-3a|public-locale-explorer-campaign-3a1|public-campaign-3b|learn-vulgarisation-browser|security-boundaries|accessibility-lighthouse-controls|personal-ai-public|annuaire-public-cleanliness|annuaire-catalog|open-data-science|funding-transparency|page-layout-fluid|formalities-interface)\.(?:spec|test)\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/app/learn/comprendre/",
      "apps/web/src/app/learn/sentrainer/",
      "apps/web/src/components/learn/",
      "apps/web/src/components/sections/rubriques/methodologie-",
      "apps/web/src/components/ui/cookie-consent-banner",
      "apps/web/src/styles/methodologie.css",
      "apps/web/src/lib/learning/",
      "apps/web/src/data/content/giec-reports",
      "apps/web/src/data/content/sustainable-goals",
      "apps/web/src/lib/gamification/progression/impact-proxy-config",
      "apps/web/src/components/ui/site-preferences-provider",
      "apps/web/src/lib/partners/",
      "apps/web/src/components/sections/rubriques/annuaire/",
      "apps/web/src/lib/funding/",
      "apps/web/src/app/api/funding/",
      "apps/web/src/components/sections/rubriques/funding-section",
      "apps/web/src/components/sections/rubriques/use-funding-public-summary",
      "apps/web/src/components/sections/rubriques/open-data-",
      "apps/web/src/app/(app)/actions/new/",
      "apps/web/src/components/actions/action-creation-",
      "apps/web/src/components/actions/use-action-creation-",
      "apps/web/src/components/actions/action-declaration/",
      "apps/web/src/components/chat/",
      "apps/web/src/lib/chat/",
      "apps/web/src/app/api/chat/",
      "apps/web/src/app/api/admin/codex-usage/",
      "apps/web/src/app/api/email/test/",
      "apps/web/src/app/api/send/",
      "apps/web/src/app/api/missions/",
      "apps/web/src/components/actions/action-creation-legal-panel",
      "apps/web/src/components/actions/action-formalities-",
      "apps/web/src/lib/actions/formalities/",
      "apps/web/src/app/(app)/actions/map/",
      "apps/web/src/app/api/actions/map/",
      "apps/web/src/components/map/",
      "apps/web/src/lib/actions/map/",
      "apps/web/src/lib/maps/",
      "apps/web/src/lib/data/map-records",
      "apps/web/src/styles/maps.css",
    ],
    // Narrow, verified source-to-spec relationships. Any matching source path
    // without an entry intentionally falls back to the full project spec set.
    dependencySelections: [
      {
        prefixes: [
          "apps/web/src/app/(app)/actions/map/",
          "apps/web/src/components/map/",
          "apps/web/src/lib/actions/map/",
          "apps/web/src/lib/maps/",
          "apps/web/src/lib/data/map-records",
          "apps/web/src/styles/maps.css",
        ],
        specs: [{
          file: "e2e/public-first-campaign.spec.ts",
          titles: [
            "public map renders anonymously",
            "empty public map keeps the export unavailable",
            "map exports produce inspectable files matching the public map response",
            "map zone filtering updates the visible dataset and its CSV without changing global KPIs",
            "map controls, layers, attribution and scrollable panels fit representative widths",
          ],
        }],
      },
      {
        prefixes: ["apps/web/src/app/api/actions/map/"],
        specs: [{
          file: "e2e/public-first-campaign.spec.ts",
          titles: [
            "empty public map keeps the export unavailable",
            "map exports produce inspectable files matching the public map response",
            "map zone filtering updates the visible dataset and its CSV without changing global KPIs",
          ],
        }],
      },
      {
        prefixes: [
          "apps/web/src/components/sections/rubriques/annuaire/",
          "apps/web/src/lib/partners/",
        ],
        specs: [
          { file: "e2e/annuaire-public-cleanliness.test.ts" },
          { file: "e2e/annuaire-catalog.test.ts" },
        ],
      },
      {
        prefixes: [
          "apps/web/src/lib/funding/",
          "apps/web/src/app/api/funding/",
          "apps/web/src/components/sections/rubriques/funding-section",
          "apps/web/src/components/sections/rubriques/use-funding-public-summary",
        ],
        specs: [{ file: "e2e/funding-transparency.test.ts" }],
      },
      {
        prefixes: ["apps/web/src/components/sections/rubriques/open-data-"],
        specs: [{ file: "e2e/open-data-science.test.ts" }],
      },
      {
        prefixes: [
          "apps/web/src/components/actions/action-creation-legal-panel",
          "apps/web/src/components/actions/action-formalities-",
          "apps/web/src/lib/actions/formalities/",
        ],
        specs: [{ file: "e2e/formalities-interface.test.ts" }],
      },
      {
        prefixes: [
          "apps/web/src/app/(app)/actions/new/",
          "apps/web/src/components/actions/action-creation-",
          "apps/web/src/components/actions/use-action-creation-",
          "apps/web/src/components/actions/action-declaration/",
        ],
        specs: [
          { file: "e2e/public-first-campaign.spec.ts" },
          { file: "e2e/formalities-interface.test.ts" },
          { file: "e2e/public-interactions-campaign-3a.spec.ts" },
        ],
      },
      {
        prefixes: [
          "apps/web/src/app/api/admin/codex-usage/",
          "apps/web/src/app/api/email/test/",
          "apps/web/src/app/api/send/",
          "apps/web/src/app/api/missions/",
        ],
        specs: [{ file: "e2e/security-boundaries.spec.ts" }],
      },
    ],
  },
  {
    name: "spogomi public",
    requiresAuth: false,
    specPatterns: [/^e2e\/spogomi-navigation\.(?:spec|test)\.ts$/],
    dependencyPrefixes: [
      "apps/web/src/app/(app)/spogomi/",
      "apps/web/src/components/spogomi/public-",
    ],
  },
  {
    name: "spogomi authenticated",
    requiresAuth: true,
    specPatterns: [/^e2e\/authenticated-spogomi\.(?:spec|test)\.ts$/],
    dependencyPrefixes: [
      "apps/web/src/lib/spogomi/",
      "apps/web/src/app/api/spogomi/",
      "apps/web/src/app/api/gamification/spogomi/",
      "apps/web/src/components/spogomi/",
      "apps/web/src/app/(app)/spogomi/",
      "apps/web/src/app/(app)/dashboard/spogomi/",
    ],
  },
  {
    name: "action sharing",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/(?:action-sharing|action-route-reference-images)\.spec\.ts$/,
      /^e2e\/(?:action-finalization|route-reference-action-sharing)\.test\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/lib/actions/",
      "apps/web/src/app/api/actions/",
      "apps/web/src/app/(app)/actions/new/",
      "apps/web/src/components/actions/action-creation-",
      "apps/web/src/components/actions/use-action-creation-",
      "apps/web/src/components/actions/action-declaration/",
      "apps/web/src/components/chat/",
      "apps/web/src/lib/chat/",
      "apps/web/src/app/api/chat/",
    ],
    dependencySelections: [
      {
        prefixes: ["apps/web/src/app/api/actions/map/"],
        specs: [{
          file: "e2e/action-sharing.spec.ts",
          titles: ["shares externally, then opens and joins through canonical action flow"],
        }],
      },
    ],
  },
  {
    name: "authenticated campaign",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/(?:authenticated-campaign|learn-sentrainer-authenticated)\.(?:spec|test)\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/app/learn/sentrainer/",
      "apps/web/src/components/learn/learn-block-journey-section",
      "apps/web/src/components/learn/learn-deferred-panels",
      "apps/web/src/components/learn/learn-page-visit-tracker",
      "apps/web/src/components/learn/learn-rubric-shell",
      "apps/web/src/components/learn/learn-sentrainer-quiz-entry",
      "apps/web/src/components/learn/quiz/",
      "apps/web/src/lib/learning/quiz/",
      "apps/web/src/components/ui/site-preferences-provider",
      "apps/web/src/app/(app)/actions/new/",
      "apps/web/src/components/actions/action-creation-",
      "apps/web/src/components/actions/use-action-creation-",
      "apps/web/src/components/actions/action-declaration/",
      "apps/web/src/app/(app)/signalement/",
    ],
  },
  {
    name: "enterprise organization",
    requiresAuth: true,
    specPatterns: [/^e2e\/authenticated-enterprise-(?:organization|collections)\.(?:spec|test)\.ts$/],
    dependencyPrefixes: [
      "e2e/enterprise-organization-scenario.ts",
      "apps/web/src/app/api/organizations/",
      "apps/web/src/app/api/admin/organizations/",
      "apps/web/src/app/api/reports/organization/",
      "apps/web/src/lib/organizations/",
      "apps/web/src/components/pilotage/enterprise-organization-workspace",
      "apps/web/src/components/pilotage/organization-team-panel",
      "apps/web/src/components/pilotage/organization-collections-panel",
      "apps/web/src/app/(app)/dashboard/page.tsx",
      "apps/web/src/app/(app)/sponsor-portal/page.tsx",
      "apps/web/src/app/admin/organizations/",
    ],
  },
  {
    name: "signalement campaign 2",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/signalement-campaign-2\.spec\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/lib/signalements/",
      "apps/web/src/app/api/signalements/",
    ],
  },
  {
    name: "route campaign 3c",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/route-campaign-3c\.spec\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/app/(app)/actions/new/",
      "apps/web/src/app/api/route/",
      "apps/web/src/components/actions/action-declaration/",
      "apps/web/src/lib/route/",
    ],
  },
  {
    name: "personal AI authenticated",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/personal-ai-authenticated\.test\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/lib/personal-ai/",
      "apps/web/src/app/api/personal-ai/",
    ],
  },
  {
    name: "settings authenticated",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/settings-canonical\.spec\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/app/reglages/",
      "apps/web/src/components/account/",
      "apps/web/src/app/api/users/profile/",
      "apps/web/src/app/api/account/age-band/",
    ],
  },
  {
    name: "reports authenticated",
    requiresAuth: true,
    specPatterns: [
      /^e2e\/reports-authenticated\.spec\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/app/(app)/reports/",
      "apps/web/src/components/reports/",
      "apps/web/src/app/api/reports/",
      "apps/web/src/lib/reports/",
    ],
  },
  {
    name: "gamification clerk acceptance",
    requiresAuth: true,
    specPatterns: [/^e2e\/dashboard-clerk-validation\.(?:spec|test)\.ts$/],
    dependencyPrefixes: [
      "apps/web/src/proxy.ts",
      "apps/web/src/app/api/gamification/",
      "apps/web/src/components/sections/rubriques/gamification/",
    ],
  },
  {
    name: "security authenticated",
    requiresAuth: true,
    specPatterns: [/^e2e\/security-authenticated-boundaries\.(?:spec|test)\.ts$/],
    dependencyPrefixes: [
      "apps/web/src/app/api/actions/route.ts",
      "apps/web/src/app/api/actions/[actionId]/route.ts",
      "apps/web/src/app/api/chat/",
      "apps/web/src/lib/chat/",
      "apps/web/src/app/api/reports/",
      "apps/web/src/lib/reports/",
      "apps/web/src/app/api/admin/",
      "apps/web/src/lib/auth/",
      "apps/web/src/lib/authz.ts",
      "apps/web/src/lib/actions/permissions.ts",
      "apps/web/src/app/api/admin/codex-usage/",
      "apps/web/src/app/api/actions/[actionId]/publish/",
      "apps/web/src/app/api/actions/[actionId]/cancel/",
      "apps/web/src/app/api/actions/[actionId]/media/",
      "apps/web/src/app/api/signalements/[signalementId]/media/",
      "apps/web/src/app/api/reports/generations/[id]/share/",
    ],
  },
  {
    name: "homepage chromium",
    requiresAuth: false,
    specPatterns: [
      /^e2e\/homepage-reveal\.spec\.ts$/,
    ],
    dependencyPrefixes: [
      "apps/web/src/app/page.tsx",
      "apps/web/src/app/api/homepage/",
      "apps/web/src/components/accueil/",
      "apps/web/src/lib/accueil/",
    ],
  },
]);

// Explicitly reserved for local/manual validation runs (not part of the
// ephemeral CI persistent lane).
const LOCAL_ONLY_E2E_SPECS = Object.freeze([
  /^e2e\/local-authenticated\.spec\.ts$/,
  /^e2e\/qa-preview-isolation\.spec\.ts$/,
  /^e2e\/messagerie-information-architecture\.spec\.ts$/,
  /^e2e\/mobile-header-authenticated\.test\.ts$/,
  /^e2e\/onboarding-progressive\.spec\.ts$/,
  /^e2e\/pdf-export-browser-report\.(?:spec|test)\.ts$/,
  /^e2e\/route-additionality\.spec\.ts$/,
  /^e2e\/soft-gate-authentication\.spec\.ts$/,
  /^e2e\/visual-regression-primitives\.spec\.ts$/,
]);

export const ALL_CI_E2E_PROJECTS = Object.freeze(
  CI_EXECUTABLE_PROJECTS.map((project) => project.name),
);

// Full/release validation adds only the non-Chromium engines. The existing
// CI project set already exercises Chromium, so including compat chromium here
// would run the same curated public suites twice.
export const FULL_COMPATIBILITY_PROJECTS = Object.freeze([
  "compat firefox",
  "compat webkit",
]);

export function matchCiProjectsForFile(filePath) {
  const isSourceTest = /\.(?:test|spec)\.[^/]+$/i.test(filePath);
  const matched = [];
  for (const project of CI_EXECUTABLE_PROJECTS) {
    const matchesSpec = project.specPatterns.some((pattern) => pattern.test(filePath));
    const matchesDep = !isSourceTest && project.dependencyPrefixes.some((prefix) => filePath.startsWith(prefix));
    if (matchesSpec || matchesDep) {
      matched.push(project.name);
    }
  }
  return matched;
}

export function matchCiSpecsForFile(filePath, activeE2eFiles = []) {
  const file = String(filePath ?? "").trim().replaceAll("\\", "/");
  const active = new Set(activeE2eFiles.map((value) => String(value).trim().replaceAll("\\", "/")));
  if (/^e2e\/[^/]+\.(?:spec|test)\.ts$/.test(file)) {
    return active.has(file) && matchCiProjectsForFile(file).length > 0 ? [file] : [];
  }
  if (/\.(?:test|spec)\.[^/]+$/i.test(file)) return [];

  const selected = new Set();
  for (const project of CI_EXECUTABLE_PROJECTS) {
    if (!project.dependencyPrefixes.some((prefix) => file.startsWith(prefix))) continue;
    const matchedSelections = mostSpecificDependencySelections(project, file);
    const projectFiles = [...active].filter((spec) => project.specPatterns.some((pattern) => pattern.test(spec)));
    // An absent inventory or missing project must not narrow another project's campaign.
    if (projectFiles.length === 0) return [];
    const exact = matchedSelections.flatMap((selection) => selection.specs.map((spec) => spec.file));
    const candidates = exact.length > 0 && exact.every((spec) => projectFiles.includes(spec))
      ? exact
      : projectFiles;
    for (const candidate of candidates) selected.add(candidate);
  }
  return [...selected].sort();
}

export function matchCiScenariosForFile(filePath, activeE2eFiles = null) {
  const file = String(filePath ?? "").trim().replaceAll("\\", "/");
  const active = activeE2eFiles === null ? null : new Set(activeE2eFiles);
  const matches = [];
  for (const project of CI_EXECUTABLE_PROJECTS) {
    if (!project.dependencyPrefixes.some((prefix) => file.startsWith(prefix))) continue;
    const specs = mostSpecificDependencySelections(project, file).flatMap((selection) => selection.specs);
    // A global grep is safe only when every matched project has a complete title selection.
    if (specs.length === 0 || specs.some((spec) =>
      !Array.isArray(spec.titles) || spec.titles.length === 0
      || (active !== null && !active.has(spec.file))
      || !project.specPatterns.some((pattern) => pattern.test(spec.file)))) return [];
    for (const spec of specs) matches.push({ file: spec.file, titles: spec.titles });
  }
  return matches;
}

function mostSpecificDependencySelections(project, file) {
  const matching = (project.dependencySelections ?? []).flatMap((selection) => {
    const matchedPrefixes = selection.prefixes.filter((prefix) => file.startsWith(prefix));
    return matchedPrefixes.length > 0
      ? [{ selection, prefixLength: Math.max(...matchedPrefixes.map((prefix) => prefix.length)) }]
      : [];
  });
  if (matching.length === 0) return [];
  const longest = Math.max(...matching.map((item) => item.prefixLength));
  return matching.filter((item) => item.prefixLength === longest).map((item) => item.selection);
}

export function isLocalOnlyE2eSpec(filePath) {
  return LOCAL_ONLY_E2E_SPECS.some((pattern) => pattern.test(filePath));
}
