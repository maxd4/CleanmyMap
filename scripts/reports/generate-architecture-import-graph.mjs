#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { gitExecutable } from "../ci/git-executable.mjs";
import { createRepositoryView, parseRepositoryRef } from "../checks/repository-view.mjs";
import { classifyRepositoryFile } from "../checks/quality-scope.mjs";
import { findCycles, propagateClientContext, summarizeDomains } from "./architecture-import-graph-analysis.mjs";
import { parseImports } from "./architecture-import-graph-parser.mjs";
import { createGraphEdges, createGraphNodes } from "./architecture-import-graph-inventory.mjs";

export { findCycles } from "./architecture-import-graph-analysis.mjs";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");
const sourceExtensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const outOfScopeAssetExtensions = new Set([
  ".json",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".md",
  ".mdx",
  ".txt",
  ".csv",
  ".geojson",
]);
const ignoredDirectoryNames = new Set([
  ".expo",
  ".next",
  "android",
  "build",
  "coverage",
  "dist",
  "ios",
  "node_modules",
  "out",
  "vendor",
]);

function createSurfaces(root) {
  return [
    {
      id: "web",
      root: path.join(root, "apps/web/src"),
      aliases: [["@/", path.join(root, "apps/web/src")]],
    },
    {
      id: "mobile",
      root: path.join(root, "apps/mobile"),
      aliases: [],
    },
  ];
}

function git(args, cwd = repositoryRoot) {
  return execFileSync(gitExecutable(), args, { cwd, encoding: "utf8" }).trim();
}

function normalizePath(filePath, root = repositoryRoot) {
  return path.relative(root, filePath).split(path.sep).join("/");
}

function sortStrings(values) {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort((left, right) => left.localeCompare(right, "en")).map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

function stableJson(value) {
  return JSON.stringify(stableValue(value), null, 2) + "\n";
}

function isSourceFile(filePath) {
  return sourceExtensions.includes(path.extname(filePath).toLowerCase());
}

function shouldIgnore(filePath) {
  return filePath.split(/[/\\]/).some((segment) => ignoredDirectoryNames.has(segment));
}

function listSourceFilesFromView(view, root, directory) {
  const prefix = normalizePath(directory, root);
  return view
    .listFiles(prefix)
    .filter((relativePath) => view.isFile(relativePath))
    .filter((relativePath) => isSourceFile(relativePath) && !shouldIgnore(relativePath))
    .map((relativePath) => path.resolve(root, ...relativePath.split("/")));
}

function isTestFile(filePath, root = repositoryRoot) {
  const relative = normalizePath(filePath, root);
  const { nature } = classifyRepositoryFile(relative);
  return nature === "test" || nature === "test-support";
}

function sourceKind(filePath, root = repositoryRoot) {
  return isTestFile(filePath, root) ? "test" : "runtime";
}

function applyAlias(surface, specifier) {
  for (const [alias, target] of surface.aliases) {
    if (specifier.startsWith(alias)) return path.join(target, specifier.slice(alias.length));
  }
  return null;
}

function resolveInternalImport(surface, importerPath, specifier, { root = repositoryRoot, view } = {}) {
  const aliased = applyAlias(surface, specifier);
  if (!specifier.startsWith(".") && !aliased) return null;
  const basePath = aliased ?? path.resolve(path.dirname(importerPath), specifier);
  const candidates = [basePath];
  for (const extension of sourceExtensions) {
    candidates.push(`${basePath}${extension}`);
  }
  for (const extension of sourceExtensions) {
    candidates.push(path.join(basePath, `index${extension}`));
  }
  const resolved = candidates.find((candidate) => {
    if (view) return view.isFile(normalizePath(candidate, root));
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  });
  if (!resolved || !resolved.startsWith(`${surface.root}${path.sep}`) || shouldIgnore(resolved)) return null;
  return resolved;
}

function isOutOfScopeInternalImport(surface, importerPath, specifier, { root = repositoryRoot, view } = {}) {
  const aliased = applyAlias(surface, specifier);
  if (!specifier.startsWith(".") && !aliased) return false;
  const basePath = aliased ?? path.resolve(path.dirname(importerPath), specifier);
  const extension = path.extname(basePath).toLowerCase();
  if (outOfScopeAssetExtensions.has(extension)) return true;

  const candidates = [basePath];
  for (const ext of sourceExtensions) candidates.push(`${basePath}${ext}`);
  for (const ext of sourceExtensions) candidates.push(path.join(basePath, `index${ext}`));
  const resolvedOutsideSurface = candidates.find((candidate) => {
    const normalized = normalizePath(candidate, root);
    if (view) return view.isFile(normalized);
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  });
  return Boolean(resolvedOutsideSurface && !resolvedOutsideSurface.startsWith(`${surface.root}${path.sep}`));
}

function classifyDomain(surface, filePath, root = repositoryRoot) {
  const relative = path.relative(surface.root, filePath).split(path.sep);
  if (surface.id === "web") {
    if (isTestFile(filePath, root)) return "tests";
    if (relative[0] === "app") return `app/${relative[1] ?? "root"}`;
    if (relative[0] === "components") return relative.length > 2 ? `components/${relative[1] ?? "root"}` : "components";
    if (relative[0] === "lib") return relative.length > 2 ? `lib/${relative[1] ?? "root"}` : "lib";
    return relative[0] ?? "root";
  }
  if (isTestFile(filePath, root)) return "tests";
  if (relative[0] === "app.tsx" || relative[0] === "index.ts") return "ui-entry";
  if (relative[0] === "screens") return `screens/${relative[1] ?? "root"}`;
  if (relative[0] === "hooks") return relative.length > 2 ? `hooks/${relative[1] ?? "root"}` : "hooks";
  if (relative[0] === "lib") return relative.length > 2 ? `lib/${relative[1] ?? "root"}` : "lib";
  return relative[0] ?? "root";
}

function hasDirective(sourceText, filePath, directive) {
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  for (const statement of sourceFile.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === directive) return true;
  }
  return false;
}

function hasUseClientDirective(sourceText, filePath) {
  return hasDirective(sourceText, filePath, "use client");
}

function hasUseServerDirective(sourceText, filePath) {
  return hasDirective(sourceText, filePath, "use server");
}

function hasServerOnlyImport(sourceText, filePath) {
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  return sourceFile.statements.some((statement) =>
    ts.isImportDeclaration(statement)
    && ts.isStringLiteral(statement.moduleSpecifier)
    && statement.moduleSpecifier.text === "server-only"
  );
}

function classifyLayer(surface, filePath, root = repositoryRoot, sourceText = "") {
  if (isTestFile(filePath, root)) return "test";
  const relative = path.relative(surface.root, filePath).split(path.sep);
  const first = relative[0] ?? "";
  const second = relative[1] ?? "";
  if (surface.id === "web") {
    // Next route/page entrypoints execute on the server boundary unless the
    // module explicitly opts into the client boundary with "use client".
    if (first === "app") return hasUseClientDirective(sourceText, filePath) ? "ui" : "application";
    // Components are server components unless they explicitly opt into the
    // client boundary. Their runtime imports (including authentication and
    // data access) execute on the server; client reachability is propagated
    // separately below. Hooks remain UI-owned entrypoints by convention.
    if (first === "components") return hasUseClientDirective(sourceText, filePath) ? "ui" : "application";
    if (first === "hooks") return "ui";
    if (first === "lib" && ["actions", "account", "admin", "chat", "community", "dashboard", "funding", "gamification", "missions", "notifications", "pilotage", "route", "spogomi", "spots"].includes(second)) return "application";
    if (first === "lib" && ["auth", "backpressure", "botid", "browser", "github", "http", "logging", "maps", "media", "observability", "persistence", "posthog", "rate-limit", "security", "storage", "supabase"].includes(second)) return "infrastructure";
    if (first === "lib" && ["domain", "contracts", "data", "geo", "impact", "learning", "reports", "sections-registry", "validation", "waste"].includes(second)) return "domain";
    return "domain";
  }
  if (["app.tsx", "index.ts", "screens", "components", "hooks"].includes(first)) return "ui";
  if (first === "tasks") return "application";
  if (first === "lib" && /(?:api|auth|network|service|storage|supabase|sync)/i.test(second)) return "infrastructure";
  if (first === "security") return "infrastructure";
  if (first === "types") return "domain";
  return "domain";
}

const UI_SAFE_SHARED_MODULES = new Set([
  "apps/web/src/lib/auth/redirect-url.ts",
  // Shared browser-safe utilities with no privileged credentials or server-only APIs.
  "apps/web/src/lib/http/fetch-json.ts",
  "apps/web/src/lib/http/query-params.ts",
  "apps/web/src/lib/logging/failure-log.ts",
  // Browser capability and RLS-backed browser client contracts used by UI.
  "apps/web/src/lib/browser/geolocation.ts",
  "apps/web/src/lib/supabase/client.ts",
  // Pure output sanitization and Sentry release/environment normalization.
  "apps/web/src/lib/security/html-escape.ts",
  "apps/web/src/lib/observability/sentry-metadata.mjs",
  // Browser preference stores and pure storage usage calculations/types.
  "apps/web/src/lib/storage/local-storage.ts",
  "apps/web/src/lib/storage/ui-state-storage.ts",
  "apps/web/src/lib/supabase/storage-usage-calculations.ts",
  "apps/web/src/lib/supabase/storage-usage-types.ts",
  "apps/web/src/lib/supabase/storage-size.ts",
  // Client analytics adapter and its public environment configuration.
  "apps/web/src/lib/posthog/client.ts",
  "apps/web/src/lib/posthog/config.ts",
  "apps/web/src/lib/media/image-compression.ts",
  "apps/web/src/lib/observability/sentry-client.ts",
  "apps/web/src/lib/supabase/storage-business-classification.ts",
  "apps/web/src/lib/supabase/storage-business-contribution.ts",
  "apps/web/src/lib/supabase/storage-business-contribution-policy.ts",
  "apps/web/src/lib/supabase/storage-business-taxonomy.ts",
  "apps/web/src/lib/supabase/storage-usage-cron.ts",
  "apps/web/src/lib/validation/public-input.ts",
]);

function isUiSafeSharedModule(relativePath) {
  return UI_SAFE_SHARED_MODULES.has(relativePath);
}

function isPublicFacade(relativePath) {
  return relativePath.endsWith("/index.ts")
    || relativePath.endsWith("/index.tsx")
    || [
      "apps/web/src/lib/actions/data-contract.ts",
      "apps/web/src/lib/actions/unified-source.ts",
    ].includes(relativePath);
}

function facadeOwner(relativePath) {
  if (relativePath.endsWith("/index.ts") || relativePath.endsWith("/index.tsx")) return relativePath.slice(0, relativePath.lastIndexOf("/"));
  if (relativePath.endsWith("/data-contract.ts")) return relativePath.slice(0, relativePath.lastIndexOf("/"));
  if (relativePath.endsWith("/unified-source.ts")) return relativePath.slice(0, relativePath.lastIndexOf("/"));
  return null;
}

function compareEdge(left, right) {
  return [left.from, left.to, left.kind, left.sourceKind, left.form, left.specifier, left.line].map(String).join("\0").localeCompare([right.from, right.to, right.kind, right.sourceKind, right.form, right.specifier, right.line].map(String).join("\0"));
}

export function buildArchitectureImportGraph({ source = "worktree", root = repositoryRoot, surfaces: suppliedSurfaces, gitSha, ref, view: suppliedView } = {}) {
  const activeSurfaces = suppliedSurfaces ?? createSurfaces(root);
  const measurementView = suppliedView ?? createRepositoryView({
    root,
    ref,
    snapshotExtensions: source === "worktree" ? sourceExtensions : [],
  });
  const sha = gitSha ?? git(["rev-parse", ref ?? "HEAD"], root);
  const provenanceVerified = measurementView.mode === "git" && Boolean(ref);
  const { nodes, filePathsByRelativePath } = createGraphNodes({
    activeSurfaces,
    root,
    measurementView,
    helpers: {
      normalizePath,
      listSourceFilesFromView,
      classifyDomain,
      classifyLayer,
      sourceKind,
      hasUseClientDirective,
      hasUseServerDirective,
      hasServerOnlyImport,
      isPublicFacade,
      facadeOwner,
    },
  });
  const { edges, unresolvedInternal, outOfScopeImports } = createGraphEdges({
    nodes,
    activeSurfaces,
    root,
    measurementView,
    filePathsByRelativePath,
    helpers: { normalizePath, resolveInternalImport, isOutOfScopeInternalImport, parseImports },
  });
  propagateClientContext(nodes, edges, isUiSafeSharedModule);
  nodes.sort((a, b) => a.path.localeCompare(b.path));
  edges.sort(compareEdge);
  const runtimeEdges = edges.filter((edge) => edge.kind === "runtime");
  const typeOnlyEdges = edges.filter((edge) => edge.kind === "type-only");
  const graph = {
    schemaVersion: 1,
    report: "architecture-import-graph",
    source,
    repository: "maxd4/CleanmyMap",
    gitSha: sha,
    provenance: {
      gitRef: ref ?? null,
      measuredSource: measurementView.mode,
      verified: provenanceVerified,
    },
    generatedAt: null,
    surfaces: activeSurfaces.map((surface) => ({ id: surface.id, root: normalizePath(surface.root, root) })),
    layers: ["ui", "application", "domain", "infrastructure", "external-services", "test"],
    nodes,
    edges,
    findings: {
      crossDomainImports: edges.filter((edge) => edge.crossDomain),
      publicFacadeImports: edges.filter((edge) => edge.targetsPublicFacade),
      ownFacadeImports: edges.filter((edge) => edge.importsOwnFacade),
      uiToInfrastructure: edges.filter((edge) => edge.uiToInfrastructure),
      domainToUi: edges.filter((edge) => edge.domainToUi),
      invertedLayer: edges.filter((edge) => edge.invertedLayer),
      cyclesRuntime: findCycles(nodes, runtimeEdges),
      cyclesAll: findCycles(nodes, edges),
      unresolvedInternal,
      outOfScopeImports,
    },
    summary: {
      files: nodes.length,
      runtimeFiles: nodes.filter((node) => node.sourceKind === "runtime").length,
      testFiles: nodes.filter((node) => node.sourceKind === "test").length,
      imports: edges.length,
      runtimeImports: runtimeEdges.length,
      typeOnlyImports: typeOnlyEdges.length,
      testImports: edges.filter((edge) => edge.sourceKind === "test").length,
      crossDomainImports: edges.filter((edge) => edge.crossDomain).length,
      publicFacadeImports: edges.filter((edge) => edge.targetsPublicFacade).length,
      ownFacadeImports: edges.filter((edge) => edge.importsOwnFacade).length,
      uiToInfrastructure: edges.filter((edge) => edge.uiToInfrastructure).length,
      domainToUi: edges.filter((edge) => edge.domainToUi).length,
      invertedLayer: edges.filter((edge) => edge.invertedLayer).length,
      runtimeCycles: findCycles(nodes, runtimeEdges).length,
      allCycles: findCycles(nodes, edges).length,
      unresolvedInternalImports: unresolvedInternal.length,
      outOfScopeImports: outOfScopeImports.length,
    },
    domains: summarizeDomains(nodes, edges, sortStrings),
  };
  return graph;
}

function parseArgs(args) {
  const options = { source: "worktree", output: null, ref: parseRepositoryRef(args) };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--output") options.output = args[++index];
    else if (arg === "--source") options.source = args[++index];
    else if (arg === "--ref") options.ref = args[++index];
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const graph = buildArchitectureImportGraph(options);
  const output = stableJson(graph);
  if (options.output) {
    fs.mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true });
    fs.writeFileSync(options.output, output);
  } else {
    process.stdout.write(output);
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === path.resolve(import.meta.filename)) main();
