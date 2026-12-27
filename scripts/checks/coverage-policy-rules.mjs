import { createHash } from "node:crypto";
import { COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SCHEMA_VERSION, COVERAGE_PER_FILE_TOLERANCE_PP, COVERAGE_RISK_FAMILIES, NODE_PYTHON_RISK_FAMILIES } from "./coverage-policy-config.mjs";

export const COVERAGE_RISK_CLASSIFICATION_RULES = Object.freeze([
  Object.freeze({
    domain: "security",
    patterns: Object.freeze([
      "src/lib/clerk-supabase-token.ts",
      "src/lib/chat/runtime-contracts.ts",
      "src/lib/admin/role-management.ts",
      "src/lib/account/",
      "src/lib/auth/",
      "src/lib/authz",
      "src/lib/security/",
      // Organization report source rechecks active membership and resolves
      // only rows permitted by the current organization/site scope.
      "src/lib/organizations/report.ts",
      "src/lib/validation/",
      "src/lib/rate-limit/",
      "src/proxy",
      "src/app/api/account/",
      // P2-A: authenticated conversations, notification ownership and
      // account/admin surfaces have server-side identity or disclosure
      // consequences even when the file is a client-facing component.
      "src/lib/chat/",
      "src/components/chat/",
      "src/lib/notifications/",
      "src/components/notifications/",
      "src/lib/account-setup/",
      "src/lib/clerk-session-config.ts",
      "src/lib/minor-consent",
      "src/lib/user-location-preference.ts",
      "src/lib/server-preferences.ts",
      "src/lib/analytics-consent.ts",
      "src/lib/client-identifier.ts",
      "src/lib/profiles.ts",
      "src/lib/analytics/",
      "src/lib/analytics.server.ts",
      "src/lib/posthog/",
      "src/lib/env.ts",
      "src/lib/errors/",
      "src/lib/observability/",
      "src/lib/feature-flags.ts",
      "src/lib/domain-language.ts",
      "src/hooks/use-submission-lock.ts",
      "src/components/auth/",
      "src/components/account/",
      "src/components/admin/",
      "src/components/profil/",
      "src/components/posthog-provider.tsx",
      "src/components/reports/admin-workflow/",
      "src/components/sections/rubriques/feedback/",
      "src/components/partners/",
      "src/app/(app)/admin/",
      "src/app/(app)/profil/",
      "src/lib/admin/access.ts",
      "src/lib/admin/role-management.ts",
      "src/lib/admin/audit/",
      "src/lib/admin/import/",
      "src/lib/admin/promotion-requests-store.ts",
      "src/lib/admin/referral-lineage-export.ts",
      "src/lib/admin/response.ts",
      "src/lib/admin/admin-dashboard",
      "src/lib/admin/vision-training",
      "src/lib/community/creator-inbox",
      "src/lib/community/discussion-rate-limit.ts",
      "src/lib/community/event-notification-targets.ts",
      "src/lib/community/creator-inbox-email.ts",
      "src/lib/community/bug-report-screenshot-validation.ts",
      "src/lib/community/feedback-history-contract.ts",
      "src/components/analytics/",
      "src/lib/logging/",
    ]),
  }),
  Object.freeze({
    domain: "api-persistence",
    patterns: Object.freeze([
      "src/app/api/",
      "src/lib/http/",
      "src/lib/persistence/",
      "src/lib/storage/",
      "src/lib/supabase/",
      // P2-A: server services, external adapters and persistence-backed data
      // modules are API/persistence owners even outside app/api.
      "src/lib/services/",
      "src/lib/data/",
      "src/lib/community/http.ts",
      "src/lib/community/bug-reports-store",
      "src/lib/community/bug-report-screenshot",
      "src/lib/community/creator-inbox-loader.ts",
      "src/lib/community/creator-inbox-pagination.ts",
      "src/lib/community/feedback-export.ts",
      "src/lib/community/event-cache-invalidation.ts",
      "src/lib/partners/",
      "src/lib/contact/",
      "src/lib/media/",
      "src/lib/photo-upload.ts",
      "src/lib/github/",
      "src/lib/email-config.ts",
      "src/lib/funding/",
      "src/lib/public-surface-snapshots",
      "src/lib/public-surface-snapshot-service.ts",
      "src/lib/backpressure/",
      "src/lib/feedback-discovery.ts",
      "src/lib/botid/",
      "src/lib/periodic/",
      "src/lib/dashboard/",
      "src/lib/governance/",
      "src/lib/community/events-pagination.ts",
      "src/lib/community/report-events.ts",
      "src/lib/legal-content-report/",
      "src/lib/weather/",
      "src/lib/community/feedback-screenshot-client.ts",
      "src/types/database.ts",
    ]),
  }),
  Object.freeze({
    domain: "business",
    patterns: Object.freeze([
      "src/lib/admin/moderation/transition.ts",
      "src/lib/actions/",
      "src/lib/environmental-impact-estimator/",
      "src/lib/geo/",
      "src/lib/impact/",
      "src/lib/maps/",
      "src/lib/recycling/",
      "src/lib/route/",
      "src/lib/time/civil-date.ts",
      "src/lib/time/utc-runtime.ts",
      "src/lib/spogomi/",
      "src/lib/waste/",
      "src/lib/organizations/report-summary.ts",
      "src/components/environmental-impact-estimator/",
      "src/components/map/",
      "src/components/maps/",
      "src/components/actions/action-declaration/action-drawing-validation",
      "src/components/actions/action-declaration/action-location.model",
      "src/components/actions/action-declaration/operational-route",
      "src/components/actions/action-declaration/payload",
      "src/components/actions/action-drawing-map.geometry",
      "src/components/actions/map/layers/actions-map-geometry",
      // P2-A: these folders are traced to business owners in the feature and
      // route matrices; their UI is part of the domain workflow, not generic
      // presentational chrome.
      "src/components/actions/",
      "src/components/spogomi/",
      "src/components/gamification/",
      "src/lib/gamification/",
      "src/config/gamification.config.ts",
      "src/components/learn/",
      "src/lib/learning/",
      "src/app/learn/",
      "src/lib/community/engagement",
      "src/lib/community/event-ops.ts",
      "src/lib/community/event-rsvp-summaries.ts",
      "src/lib/community/event-links.ts",
      "src/lib/community/event-item.ts",
      "src/lib/community/event-location.ts",
      "src/lib/reports/",
      "src/components/reports/",
      "src/components/pilotage/",
      "src/lib/pilotage/",
      "src/components/dashboard/",
      "src/lib/missions/",
      "src/components/missions/",
      "src/lib/plastic-origins/",
      "src/components/waste/",
      "src/lib/pdf-export/",
      "src/components/sections/rubriques/",
      "src/lib/admin/moderation/",
      "src/lib/community/feedback-similarity.ts",
      "src/app/(app)/actions/",
      "src/app/(app)/reports/",
      "src/app/(app)/signalement/",
      "src/fixtures/public-action.ts",
    ]),
  }),
  Object.freeze({
    domain: "ui-presentational",
    patterns: Object.freeze([
      "src/components/brand/",
      "src/components/layout/",
      "src/components/ui/",
      // P2-A: pure navigation/content/formatting owners with no persistence
      // or authorization responsibility in the traced runtime.
      "src/components/accueil/",
      "src/components/navigation/",
      "src/components/seo/",
      "src/lib/ui/",
      "src/lib/i18n/",
      "src/lib/content/",
      "src/lib/metadata.ts",
      "src/lib/seo/",
      "src/lib/formatters/",
      "src/lib/navigation.ts",
      "src/lib/home-routes.ts",
      "src/lib/accueil/",
      "src/lib/sections/",
      "src/lib/sections-registry/",
      "src/data/content/",
      "src/locales/",
      "src/lib/animations/",
      "src/lib/utils.ts",
      "src/lib/time-scopes.ts",
      "src/lib/browser/",
      "src/lib/swr-config.ts",
      "src/lib/documentation/",
      "src/lib/profiles-cta.ts",
      "src/lib/accueil-pilotage-routes.ts",
      "src/app/docs/",
      "src/app/conditions-generales-utilisation/",
      "src/app/politique-confidentialite/",
    ]),
  }),
  // No path is implicitly non-critical. A future qualification must add an
  // explicit prefix here; every other unmatched instrumented file is
  // classified as `unclassified` and remains visible to the policy.
  Object.freeze({
    domain: "new-code-non-critical",
    patterns: Object.freeze([]),
  }),
]);

// Unmatched instrumentable files remain visible through the generic
// `requires-risk-qualification` attribution in classifyCoverageFile().
export const COVERAGE_RISK_CLASSIFICATION_REQUIRED_REASONS = Object.freeze({});

export const NODE_RISK_CLASSIFICATION_RULES = Object.freeze([
  Object.freeze({
    domain: "security-authz-integrity",
    patterns: Object.freeze([
      "scripts/checks/coverage-policy.mjs",
      "scripts/checks/coverage-evidence.mjs",
      "scripts/checks/reception-gate.mjs",
      "scripts/checks/check-reception.mjs",
      "scripts/checks/check-agent-governance.mjs",
      "scripts/checks/check-documentation-governance.mjs",
      "scripts/ci/behavioral-validation-proof.mjs",
      "scripts/ci/coverage-publication.mjs",
      "scripts/ci/remote-commit-attribution.mjs",
      "scripts/ci/publish-commit-attribution.mjs",
      "scripts/ci/publish-main.mjs",
      "scripts/ci/recover-unpublished-chain.mjs",
      "scripts/ci/validation-evidence.mjs",
      "scripts/audits/audit-clerk-supabase.mjs",
      "apps/web/scripts/supabase-security-advisors.mjs",
    ]),
    regexes: Object.freeze([
      /(?:^|\/)(?:security|auth|authz|secret|rls|sql-proof|clerk|e2e-artifact-security)/i,
    ]),
  }),
  Object.freeze({
    domain: "ui-presentational",
    patterns: Object.freeze([
      "scripts/design/",
    ]),
  }),
  Object.freeze({
    domain: "ci-migrations-publication",
    patterns: Object.freeze([
      "scripts/ci/",
      "scripts/checks/",
      "apps/web/scripts/supabase-",
      "apps/web/scripts/vercel-",
      "apps/web/scripts/restore-actions-backup.mjs",
      "apps/web/scripts/smoke-tests.mjs",
    ]),
  }),
  Object.freeze({
    domain: "business-api-persistence",
    patterns: Object.freeze([
      "scripts/reports/",
      "scripts/data/",
      "scripts/audits/",
      "apps/web/scripts/",
    ]),
  }),
]);

export const PYTHON_RISK_CLASSIFICATION_RULES = Object.freeze([
  Object.freeze({
    domain: "security-authz-integrity",
    patterns: Object.freeze([
      "src/security_utils.py",
      "src/config.py",
      "src/logging_utils.py",
    ]),
    regexes: Object.freeze([
      /(?:^|\/)(?:security|auth|authz|secret)/i,
    ]),
  }),
  Object.freeze({
    domain: "ci-migrations-publication",
    patterns: Object.freeze([
      "scripts/",
    ]),
  }),
  Object.freeze({
    domain: "business-api-persistence",
    patterns: Object.freeze([
      "src/database.py",
      "src/data_loader.py",
      "src/data_quality.py",
      "src/analytics.py",
      "src/mailer.py",
      "src/main.py",
      "src/posthog_client.py",
      "src/predictive_ai.py",
      "src/report_generator.py",
      "src/models/",
      "src/maintenance/",
    ]),
  }),
]);

export const COVERAGE_RISK_POLICY_VERSION = 2;
export const COVERAGE_UNCLASSIFIED_RISK_DOMAIN = "unclassified";
export const COVERAGE_RISK_POLICY_FINGERPRINT = createHash("sha256")
  .update(JSON.stringify({
    version: COVERAGE_RISK_POLICY_VERSION,
    families: COVERAGE_RISK_FAMILIES,
    rules: COVERAGE_RISK_CLASSIFICATION_RULES,
  }))
  .digest("hex");

export const COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT = createHash("sha256")
  .update(JSON.stringify({
    schemaVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION,
    policy: COVERAGE_ENFORCEMENT_POLICY,
    riskPolicyFingerprint: COVERAGE_RISK_POLICY_FINGERPRINT,
    perFileTolerancePp: COVERAGE_PER_FILE_TOLERANCE_PP,
  }))
  .digest("hex");

// These domains are historical, informative compatibility views. Some of
// their prefixes overlap by design and they remain tied to the existing
// baseline; risk targets use COVERAGE_RISK_CLASSIFICATION_RULES instead.
export const COVERAGE_DOMAINS = Object.freeze({
  "auth-authz": Object.freeze([
    "src/lib/auth/",
    "src/lib/authz",
    "src/proxy",
    "src/app/api/account/",
  ]),
  actions: Object.freeze([
    "src/lib/actions/",
    "src/app/api/actions/",
    "src/components/actions/",
  ]),
  formalities: Object.freeze([
    "src/app/api/actions/[actionId]/formalities/",
    "src/components/actions/action-formalities",
  ]),
  "route-calculs": Object.freeze([
    "src/lib/route/",
    "src/app/api/route/",
    "src/components/actions/action-declaration/operational-route",
    "src/components/actions/action-drawing-map.geometry",
  ]),
  persistence: Object.freeze([
    "src/lib/supabase/",
    "src/lib/storage/",
    "src/app/api/",
  ]),
});

export const TYPE_ONLY_COVERAGE_PATHS = Object.freeze([
  "src/components/actions/action-declaration/types.ts",
  "src/components/actions/map-feed/map-feed.types.ts",
  "src/components/reports/admin-workflow/types.ts",
  "src/components/sections/rubriques/community/types.ts",
  "src/lib/actions/unified-source/types.ts",
  "src/lib/community/engagement.types.ts",
  "src/lib/community/engagement/types.ts",
  "src/lib/environmental-impact-estimator/types.ts",
  "src/lib/events/types.ts",
  "src/lib/gamification/types.ts",
  "src/lib/pilotage/overview.types.ts",
  "src/lib/reports/report-model/types.ts",
  "src/lib/sections-registry/types.ts",
  "src/lib/ui/page-families/types.ts",
  "src/lib/waste/types.ts",
]);

export const COVERAGE_SCOPE = Object.freeze({
  include: ["src/**/*.{js,jsx,ts,tsx}"],
  exclude: [
    "src/**/*.test.{js,jsx,ts,tsx}",
    "src/**/__tests__/**",
    "src/**/*.d.ts",
    "src/**/generated/**",
    "src/app/**/{page,layout,loading,error,global-error,not-found,robots,sitemap,template,default}.{js,jsx,ts,tsx}",
    ...TYPE_ONLY_COVERAGE_PATHS,
  ],
});

export const MOBILE_COVERAGE_SCOPE = Object.freeze({
  include: ["**/*.{js,jsx,ts,tsx}"],
  exclude: [
    "tests/**/*.test.{js,jsx,ts,tsx}",
    "**/*.test.{js,jsx,ts,tsx}",
    "**/__tests__/**",
    "**/*.d.ts",
    "vendor/**",
  ],
});

export const COVERAGE_POLICY_VERSION = 1;
export const COVERAGE_SCOPE_FINGERPRINT = createHash("sha256")
  .update(JSON.stringify({ version: COVERAGE_POLICY_VERSION, scope: COVERAGE_SCOPE, domains: COVERAGE_DOMAINS }))
  .digest("hex");
export const MOBILE_COVERAGE_SCOPE_FINGERPRINT = createHash("sha256")
  .update(JSON.stringify({ version: COVERAGE_POLICY_VERSION, scope: MOBILE_COVERAGE_SCOPE, domains: {} }))
  .digest("hex");

export const COVERAGE_SCOPES = Object.freeze({
  web: Object.freeze({
    root: "apps/web",
    scope: COVERAGE_SCOPE,
    domains: COVERAGE_DOMAINS,
    fingerprint: COVERAGE_SCOPE_FINGERPRINT,
    riskPolicyFingerprint: COVERAGE_RISK_POLICY_FINGERPRINT,
  }),
  mobile: Object.freeze({
    root: "apps/mobile",
    scope: MOBILE_COVERAGE_SCOPE,
    domains: Object.freeze({}),
    fingerprint: MOBILE_COVERAGE_SCOPE_FINGERPRINT,
    riskPolicyFingerprint: null,
  }),
  node: Object.freeze({
    root: ".",
    scope: Object.freeze({
      include: ["scripts/**/*.{js,mjs,cjs,ts,mts,cts}", "apps/web/scripts/**/*.{js,mjs,cjs,ts,mts,cts}"],
      exclude: ["**/*.test.*", "**/coverage/**"],
    }),
    domains: Object.freeze({}),
    fingerprint: null,
    riskPolicyFingerprint: null,
  }),
  python: Object.freeze({
    root: "maintenance/python",
    scope: Object.freeze({
      include: ["src/**/*.py", "scripts/**/*.py"],
      exclude: ["tests/**", "**/__pycache__/**", "src/fixtures/**"],
    }),
    domains: Object.freeze({}),
    fingerprint: null,
    riskPolicyFingerprint: null,
  }),
});

\n