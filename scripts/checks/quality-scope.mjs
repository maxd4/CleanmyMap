#!/usr/bin/env node

import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let cachedTs = null;

function getTypeScriptCompiler() {
  if (!cachedTs) {
    cachedTs = require("typescript");
  }
  return cachedTs;
}

/**
 * Product quality scopes and canonical repository file classification shared by
 * reports, gates and CI planning.
 *
 * `web` and `mobile` are first-party application scopes. `all` preserves the
 * historical monorepo gate and includes the two application roots. Files
 * outside those roots remain `shared`/transversal; they are never counted in
 * an application's runtime or test totals merely because they influence it.
 */

const QUALITY_SCOPES = Object.freeze(["web", "mobile", "all"]);

const QUALITY_SCOPE_ROOTS = Object.freeze({
  web: Object.freeze(["apps/web/src"]),
  mobile: Object.freeze(["apps/mobile"]),
  all: Object.freeze(["apps/web/src", "apps/mobile"]),
});

const QUALITY_SCOPE_LABELS = Object.freeze({
  web: "Web",
  mobile: "Mobile",
  all: "Monorepo (Web + Mobile)",
});

export const NEXT_RESERVED_BASENAMES = Object.freeze(new Set([
  "page", "layout", "loading", "error", "global-error", "not-found", "template", "default",
  "route", "middleware", "proxy", "instrumentation", "icon", "sitemap", "robots", "manifest",
  "opengraph-image", "twitter-image",
]));

const TEST_SUPPORT_SEGMENTS = new Set([
  "fixture", "fixtures", "helper", "helpers", "harness", "harnesses", "mock", "mocks",
  "payload", "scenario", "scenarios", "support",
]);
const TEST_CONTEXT_SEGMENTS = new Set(["__tests__", "e2e", "fixture", "fixtures", "tests"]);

function normalizePath(file, repositoryRoot = null) {
  let normalized = String(file ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
  if (repositoryRoot) {
    const cleanRoot = String(repositoryRoot).replaceAll("\\", "/").replace(/\/+$/, "");
    if (cleanRoot && normalized.toLowerCase().startsWith(`${cleanRoot.toLowerCase()}/`)) {
      normalized = normalized.slice(cleanRoot.length + 1);
    }
  }
  return normalized;
}

function fileBaseName(normalized) {
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function extensionlessName(name) {
  return name.replace(/\.(?:[cm]?ts|tsx|[cm]?js|jsx|py|sql|json|ya?ml|mdx?|txt|toml|ini)$/i, "");
}

function isPureStaticDataOrTypesContent(content, filePath) {
  const text = Buffer.isBuffer(content) ? content.toString("utf8") : String(content ?? "");
  if (!text.trim()) return null;
  const ts = getTypeScriptCompiler();
  const ext = path.posix.extname(filePath).toLowerCase();
  const scriptKind = ext === ".tsx"
    ? ts.ScriptKind.TSX
    : ext === ".jsx"
      ? ts.ScriptKind.JSX
      : ext === ".js" || ext === ".mjs" || ext === ".cjs"
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, false, scriptKind);
  if (Array.isArray(sourceFile.parseDiagnostics) && sourceFile.parseDiagnostics.length > 0) {
    return "executable";
  }
  let hasLogic = false;
  let hasRuntimeDataValue = false;
  let hasTypeOnlyDecl = false;

  for (const stmt of sourceFile.statements) {
    if (!isAllowedStaticDataStatement(stmt, ts)) {
      return "executable";
    }
  }

  const visit = (node) => {
    if (hasLogic) return;
    if (
      ts.isFunctionDeclaration(node)
      || ts.isFunctionExpression(node)
      || ts.isArrowFunction(node)
      || ts.isClassDeclaration(node)
      || ts.isClassExpression(node)
      || ts.isMethodDeclaration(node)
      || ts.isCallExpression(node)
      || ts.isNewExpression(node)
      || ts.isIfStatement(node)
      || ts.isForStatement(node)
      || ts.isForInStatement(node)
      || ts.isForOfStatement(node)
      || ts.isWhileStatement(node)
      || ts.isSwitchStatement(node)
      || ts.isThrowStatement(node)
      || ts.isTryStatement(node)
    ) {
      hasLogic = true;
      return;
    }
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      hasTypeOnlyDecl = true;
    } else if (ts.isVariableDeclaration(node) || ts.isExportAssignment(node)) {
      hasRuntimeDataValue = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  if (hasLogic) return "executable";
  if (hasTypeOnlyDecl && !hasRuntimeDataValue) return "type-declaration";
  if (hasRuntimeDataValue) return "static-data";
  return null;
}

function isAllowedStaticDataStatement(statement, ts) {
  const declarations = [
    ts.isImportDeclaration,
    ts.isExportDeclaration,
    ts.isExportAssignment,
    ts.isTypeAliasDeclaration,
    ts.isInterfaceDeclaration,
    ts.isEnumDeclaration,
    ts.isVariableStatement,
  ];
  if (declarations.some((isDeclaration) => isDeclaration(statement))) return true;
  if (!ts.isExpressionStatement(statement) || !ts.isVoidExpression(statement.expression)) return false;
  return ts.isIdentifier(statement.expression.expression);
}

function classifyRuntime(normalized, name) {
  if (/\.sql$/i.test(name) || ((normalized === "apps/web/supabase" || normalized.startsWith("apps/web/supabase/"))
    && !/\.(?:[cm]?[jt]sx?|py)$/i.test(name))) {
    return "postgresql";
  }
  if (normalized === "maintenance/python" || normalized.startsWith("maintenance/python/") || name.endsWith(".py")) {
    return "python";
  }
  if (
    normalized === "scripts"
    || normalized.startsWith("scripts/")
    || normalized === "apps/web/scripts"
    || normalized.startsWith("apps/web/scripts/")
    || normalized === "apps/mobile/scripts"
    || normalized.startsWith("apps/mobile/scripts/")
    || normalized === "e2e"
    || normalized.startsWith("e2e/")
    || /\.config\.[cm]?[jt]s$/i.test(name)
  ) {
    return "node";
  }
  if (normalized === "apps/web" || normalized.startsWith("apps/web/")) return "web";
  if (normalized === "apps/mobile" || normalized.startsWith("apps/mobile/")) return "mobile";
  return "unknown";
}

function isConfigFilename(name) {
  return /^(?:package(?:-lock)?|tsconfig(?:\.[^.]+)?|next\.config|vite\.config|vitest\.config|eslint\.config|prettier\.config|postcss\.config|tailwind\.config|vercel|docker-compose|turbo|Makefile|Dockerfile|\.env[^/]*|\.editorconfig|\.gitignore|\.gitattributes|\.npmrc|\.nvmrc|pnpm-workspace|biome\.json)/.test(name)
    || /\.(?:ya?ml|toml|ini|config\.[cm]?[jt]s)$/i.test(name);
}

function classifyNature(normalized, name, content) {
  if (/(?:^|\/)(?:generated|__generated__)(?:\/|$)|(?:^|\/)next-env\.d\.ts$|\.generated\./i.test(normalized)) {
    return "generated";
  }
  if (/(?:^|\/)documentation(?:\/|$)|\.(?:md|mdx|txt)$/i.test(normalized)) {
    return "documentation";
  }
  if (/(?:^|\/)apps\/web\/supabase\/migrations\/.*\.sql$/i.test(normalized)) {
    return "migration";
  }
  if (/\.d\.(?:[cm]?ts)$/i.test(name)) {
    return "type-declaration";
  }

  const hasExecTestSuffix = /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/i.test(name)
    || /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/i.test(normalized)
    || /\.pgtap\.sql$/i.test(name);
  if (hasExecTestSuffix) {
    return "test";
  }

  const segments = normalized.split("/");
  const tokens = name.split(".").slice(0, -1).flatMap((part) => part.split("-"));
  const hasTestContext = segments.some((segment) => TEST_CONTEXT_SEGMENTS.has(segment));
  const hasSupportDirectory = segments.some((segment) => TEST_SUPPORT_SEGMENTS.has(segment));
  const hasTestMarker = tokens.includes("test") || tokens.includes("tests");
  const hasSupportMarker = tokens.some((token) => TEST_SUPPORT_SEGMENTS.has(token));
  if (name === "conftest.py" || (hasTestContext && (hasSupportDirectory || hasSupportMarker)) || (hasTestMarker && hasSupportMarker)) {
    return "test-support";
  }

  if (/(?:^|\/)(?:__tests__|tests)(?:\/|$)/.test(normalized)) {
    return "test";
  }

  if (/\.(?:fixtures?|test-fixtures?|snap)(?:\.[^.]+)?$/i.test(name) || /(?:^|\/)snapshots(?:\/|$)/i.test(normalized)) {
    return "fixture";
  }

  if (isConfigFilename(name) || (name.endsWith(".json") && !/(?:^|\/)data(?:\/|$)/i.test(normalized))) {
    return "configuration";
  }

  if (/\.(?:csv|geojson|json)$/i.test(name)) {
    return "static-data";
  }

  if (/\.(?:[cm]?[jt]sx?)$/i.test(name)) {
    if (content !== null && content !== undefined) {
      const contentKind = isPureStaticDataOrTypesContent(content, normalized);
      if (contentKind) return contentKind;
    }
    return "executable";
  }

  if (/\.(?:py|sql)$/i.test(name)) {
    return "executable";
  }

  return "other";
}

function classifyResponsibilityAndCriticality(normalized, nature) {
  if (nature === "documentation") {
    return { responsibility: "documentation", criticality: "low" };
  }
  if (nature === "generated" || nature === "type-declaration" || nature === "configuration" || nature === "static-data") {
    return { responsibility: "data-config", criticality: "low" };
  }
  if (nature === "test" || nature === "test-support" || nature === "fixture") {
    return { responsibility: "test-verification", criticality: "standard" };
  }
  if (
    /(?:^|\/)(?:auth|authz|security|clerk|rls|secret-audit|pre_push_guard|pre_commit_guard|publish-commit-attribution|publish-main)(?:\/|\.|$)/i.test(normalized)
    || nature === "migration"
  ) {
    return { responsibility: "security-authz", criticality: "critical" };
  }
  if (/(?:^|\/)(?:app\/api|supabase|persistence|storage|http)(?:\/|$)/i.test(normalized)) {
    return { responsibility: "api-persistence", criticality: "high" };
  }
  if (/(?:^|\/)(?:scripts\/ci|scripts\/checks|\.github\/workflows)(?:\/|$)/i.test(normalized)) {
    return { responsibility: "ci-publication", criticality: "high" };
  }
  if (/(?:^|\/)(?:components|app\/\(app\)|features)(?:\/|$)/i.test(normalized) && /\.tsx$/i.test(normalized)) {
    return { responsibility: "ui-presentational", criticality: "standard" };
  }
  return { responsibility: "business-domain", criticality: "standard" };
}

export function classifyRepositoryFile(file, { content = null, repositoryRoot = null } = {}) {
  const normalized = normalizePath(file, repositoryRoot);
  const name = fileBaseName(normalized);
  const stem = extensionlessName(name);
  const productScope = normalized === "apps/web" || normalized.startsWith("apps/web/")
    ? "web"
    : normalized === "apps/mobile" || normalized.startsWith("apps/mobile/")
      ? "mobile"
      : "shared";
  const product = productScope === "shared" ? "transversal" : productScope;
  const runtime = classifyRuntime(normalized, name);
  const nature = classifyNature(normalized, name, content);
  const runtimeDataModule = (normalized.startsWith("apps/web/data/")
    || normalized.startsWith("apps/web/src/data/content/"))
    && /\.(?:[cm]?ts|tsx)$/i.test(name);
  const { responsibility, criticality } = classifyResponsibilityAndCriticality(normalized, nature);
  const isNextReserved = /\.(?:[cm]?ts|tsx)$/i.test(name) && NEXT_RESERVED_BASENAMES.has(stem);
  return {
    path: normalized,
    product,
    productScope,
    runtime,
    nature,
    runtimeDataModule,
    responsibility,
    criticality,
    isNextReserved,
  };
}

export function normalizeQualityScope(scope = "all") {
  const value = String(scope ?? "all").trim().toLowerCase();
  if (!QUALITY_SCOPES.includes(value)) {
    throw new Error(`Unsupported quality scope '${scope}'. Use --scope=web|mobile|all.`);
  }
  return value;
}

export function qualityScopeRoots(scope = "all") {
  return QUALITY_SCOPE_ROOTS[normalizeQualityScope(scope)];
}

export function productScopeForPath(file) {
  return classifyRepositoryFile(file).productScope;
}

export function pathInQualityScope(file, scope = "all") {
  const normalizedScope = normalizeQualityScope(scope);
  if (normalizedScope === "all") return true;
  return productScopeForPath(file) === normalizedScope;
}

export function filterPathsByQualityScope(files, scope = "all") {
  return [...new Set((files ?? []).map(normalizePath))]
    .filter((file) => pathInQualityScope(file, scope));
}

export function scopeMetadata(scope = "all") {
  const normalizedScope = normalizeQualityScope(scope);
  return {
    scope: normalizedScope,
    label: QUALITY_SCOPE_LABELS[normalizedScope],
    roots: [...qualityScopeRoots(normalizedScope)],
    transverse: normalizedScope === "all" ? ["scripts", "e2e", "documentation", "configuration", "vendor", ".github"] : [],
  };
}
