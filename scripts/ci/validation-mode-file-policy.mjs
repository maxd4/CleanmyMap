import { isWebRelevantFile } from "../checks/validation-policy.mjs";

export function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

export function isDocumentationFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("documentation/") || /\.(md|mdx)$/.test(normalized);
}

export function isPagesSiteFile(file) {
  return normalizePath(file).startsWith("documentation/pages_site/");
}

export function isTypeScriptFile(file) {
  return /\.(ts|tsx)$/.test(normalizePath(file));
}

export function isWebSourceFile(file) {
  return normalizePath(file).startsWith("apps/web/src/");
}

export function isMobileRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/mobile/") && !isDocumentationFile(normalized);
}

export function isMotionRelevantFile(file) {
  const normalized = normalizePath(file);
  return (
    normalized === "apps/web/src/styles/base.css" ||
    normalized.startsWith("apps/web/src/styles/motion") ||
    normalized.startsWith("apps/web/src/styles/display-modes") ||
    normalized.startsWith("apps/web/src/lib/animations/") ||
    normalized.startsWith("apps/web/src/components/accueil/") ||
    normalized.startsWith("apps/web/src/components/dashboard/") ||
    normalized === "apps/web/src/app/(app)/dashboard/page.tsx" ||
    normalized === "e2e/homepage-reveal.spec.ts" ||
    normalized === "playwright.config.ts"
  );
}

export function isScriptRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("scripts/") && !isDocumentationFile(normalized);
}

export function isPythonRelevantFile(file) {
  return /^maintenance\/python\/(src|scripts|tests)\/.*\.py$/.test(normalizePath(file));
}

export function isSupabaseRelevantFile(file) {
  return normalizePath(file).startsWith("apps/web/supabase/");
}

export function isMigrationRelevantFile(file) {
  return normalizePath(file).startsWith("apps/web/supabase/migrations/");
}

export function isSecurityRelevantFile(file) {
  const normalized = normalizePath(file);
  return (
    normalized.startsWith("apps/web/src/app/api/") ||
    normalized.startsWith("apps/web/src/lib/auth") ||
    normalized.startsWith("apps/web/src/lib/security/") ||
    normalized.startsWith("apps/web/src/lib/supabase/") ||
    normalized.startsWith("apps/web/src/lib/actions/") ||
    normalized.startsWith("apps/web/src/lib/validation/") ||
    normalized.includes("/permissions") ||
    normalized.startsWith("apps/web/supabase/") ||
    normalized.startsWith("scripts/checks/secret-")
  );
}

export function isSemgrepRelevantFile(file) {
  const normalized = normalizePath(file);
  return isSecurityRelevantFile(normalized)
    || (/^apps\/mobile\/.*\.(ts|tsx|js|jsx)$/.test(normalized) && /security|auth|permission|credential|crypto|keychain/i.test(normalized))
    || isSemgrepToolingFile(normalized);
}

export function isSemgrepToolingFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("scripts/security/semgrep/")
    || [
      "scripts/security/run-semgrep-fixtures.mjs",
      "scripts/checks/check-semgrep-architecture.mjs",
      "scripts/security/semgrep/run-semgrep.mjs",
      "scripts/security/semgrep/run-semgrep.test.mjs",
    ].includes(normalized);
}

export function isArchitectureImportRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/web/src/")
    || normalized.startsWith("apps/mobile/")
    || normalized === "apps/web/eslint.config.mjs"
    || normalized === "scripts/checks/architecture-import-boundary-baseline.json"
    || normalized === "scripts/checks/check-architecture-import-boundary.mjs"
    || normalized === "scripts/checks/architecture-import-boundary.test.mjs"
    || normalized === "scripts/reports/generate-architecture-import-graph.mjs";
}

export function isRegressionRelevantFile(file) {
  const normalized = normalizePath(file);
  return (
    normalized.startsWith("apps/web/src/proxy") ||
    normalized.includes("navigation") ||
    normalized.includes("sections-registry") ||
    normalized.includes("vercel") ||
    normalized.includes("actions/contracts/")
  );
}

export function isLockfileRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized === "package-lock.json" || normalized.endsWith("/package-lock.json");
}

export function isDeploySmokeRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/web/src/app/api/")
    || normalized === "apps/web/vercel.json"
    || normalized === "apps/web/scripts/smoke-tests.mjs";
}

export function isE2eRelevantFile(file) {
  return normalizePath(file).startsWith("e2e/");
}

export function isWebRuntimeRelevantFile(file) {
  const normalized = normalizePath(file);
  return isWebRelevantFile(normalized) && !normalized.startsWith("apps/web/supabase/");
}
