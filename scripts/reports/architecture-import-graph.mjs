import path from "node:path";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const IMPORT_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const MOBILE_PLATFORM_EXTENSIONS = [".ios", ".android", ".native"];
const RESOURCE_EXTENSIONS = new Set([".css", ".scss", ".sass", ".less", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".woff", ".woff2", ".ttf", ".otf", ".json"]);

export function domainForFile(file) {
  const normalized = file.replaceAll("\\", "/");
  const prefixes = [
    ["apps/web/src/", "web"],
    ["apps/mobile/", "mobile"],
    ["scripts/", "scripts"],
  ];
  for (const [prefix, name] of prefixes) {
    if (normalized.startsWith(prefix)) return `${name}/${normalized.slice(prefix.length).split("/")[0] || "root"}`;
  }
  return normalized.split("/")[0] || "root";
}

function importSpecifiers(file, content) {
  const specs = [];
  const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX
    : file.endsWith(".jsx") ? ts.ScriptKind.JSX
      : /\.(?:mjs|cjs|js)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, scriptKind);
  const syntaxEstablished = sourceFile.parseDiagnostics.length === 0;
  const add = (node, resolutionMode) => {
    if (!ts.isStringLiteralLike(node)) return;
    specs.push({
      specifier: node.text,
      line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
      syntaxEstablished,
      resolutionMode,
    });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier) add(node.moduleSpecifier, "ESM");
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) add(node.moduleSpecifier, "ESM");
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) add(node.moduleReference.expression, "COMMONJS");
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === "require")) {
      add(node.arguments[0], node.expression.kind === ts.SyntaxKind.ImportKeyword ? "ESM" : "COMMONJS");
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal, "TYPE_ONLY");
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specs.sort((left, right) => left.line - right.line || left.specifier.localeCompare(right.specifier, "en"));
}

function nearestImportTsconfig(view, importer, scope) {
  if (scope === "web") return "apps/web/tsconfig.json";
  if (scope === "mobile") return "apps/mobile/tsconfig.json";
  if (scope !== "scripts") return null;
  let directory = path.posix.dirname(importer);
  while (directory.startsWith("scripts/")) {
    const candidate = `${directory}/tsconfig.json`;
    if (view.isFile(candidate)) return candidate;
    directory = path.posix.dirname(directory);
  }
  return null;
}

function readImportTsconfig(view, configPath, cache) {
  if (!configPath) return null;
  if (cache.has(configPath)) return cache.get(configPath);
  let parsed = null;
  if (view.isFile(configPath)) {
    try {
      parsed = ts.parseConfigFileTextToJson(configPath, view.readText(configPath)).config;
    } catch {
      parsed = null;
    }
  }
  cache.set(configPath, parsed);
  return parsed;
}

function aliasImportBases(view, importer, specifier, scope, configCache) {
  const configPath = nearestImportTsconfig(view, importer, scope);
  const config = readImportTsconfig(view, configPath, configCache);
  const options = config?.compilerOptions ?? {};
  const paths = options.paths ?? {};
  const configDirectory = path.posix.dirname(configPath ?? "");
  const baseUrl = path.posix.normalize(path.posix.join(configDirectory, options.baseUrl ?? "."));
  const target = specifier;
  const values = [];
  for (const [pattern, replacements] of Object.entries(paths)) {
    const wildcardIndex = pattern.indexOf("*");
    const prefix = wildcardIndex < 0 ? pattern : pattern.slice(0, wildcardIndex);
    const suffix = wildcardIndex < 0 ? "" : pattern.slice(wildcardIndex + 1);
    if (!target.startsWith(prefix) || !target.endsWith(suffix)) continue;
    if (wildcardIndex < 0 && target !== pattern) continue;
    const matched = target.slice(prefix.length, target.length - suffix.length || undefined);
    for (const replacement of replacements) {
      const starIndex = replacement.indexOf("*");
      const replaced = starIndex === -1
        ? replacement
        : `${replacement.slice(0, starIndex)}${matched}${replacement.slice(starIndex + 1)}`;
      values.push(path.posix.normalize(path.posix.isAbsolute(replaced) ? replaced : path.posix.join(baseUrl, replaced)));
    }
  }
  return { configPath, bases: [...new Set(values)] };
}

function importCandidates(base) {
  return [base, ...IMPORT_EXTENSIONS.map((extension) => `${base}${extension}`), ...IMPORT_EXTENSIONS.map((extension) => `${base}/index${extension}`)];
}

function resolveImport(view, importer, specifier, scope, resolutionMode, configCache) {
  if (!specifier.startsWith(".") && !specifier.startsWith("@/")) return null;
  const resourceSpecifier = specifier.split(/[?#]/, 1)[0];
  const bases = resourceSpecifier.startsWith("@/")
    ? aliasImportBases(view, importer, resourceSpecifier, scope, configCache).bases
    : [path.posix.normalize(path.posix.join(path.posix.dirname(importer), resourceSpecifier))];
  const configPath = nearestImportTsconfig(view, importer, scope);
  const usesNodeEsmResolution = scope === "scripts" && !configPath && resolutionMode !== "COMMONJS"
    && !path.posix.extname(resourceSpecifier);
  const candidates = bases.flatMap((base) => usesNodeEsmResolution ? [base] : importCandidates(base));
  return candidates.find((candidate) => view.isFile(candidate)) ?? null;
}

function importScope(file) {
  if (file.startsWith("apps/web/src/")) return "web";
  if (file.startsWith("apps/mobile/")) return "mobile";
  if (file.startsWith("scripts/")) return "scripts";
  return "other";
}

function unresolvedAliasFinding(view, unresolved, scope) {
  if (!unresolved.specifier.startsWith("@/")) return null;
  const alias = aliasImportBases(view, unresolved.from, unresolved.specifier, scope, new Map());
  if (alias.bases.length > 0) return null;
  return {
    ...unresolved,
    classification: "RESOLVER_LIMITATION",
    reason: `ALIAS_NOT_RESOLVED_FROM_SCOPE_TSCONFIG:${alias.configPath ?? "NO_SCOPED_TSCONFIG"}`,
  };
}

function unresolvedImporterBase(view, unresolved, scope) {
  const resourceSpecifier = unresolved.specifier.split(/[?#]/, 1)[0];
  const importerBase = unresolved.specifier.startsWith("@/")
    ? aliasImportBases(view, unresolved.from, resourceSpecifier, scope, new Map()).bases[0]
      ?? `apps/web/src/${resourceSpecifier.slice(2)}`
    : path.posix.normalize(path.posix.join(path.posix.dirname(unresolved.from), resourceSpecifier));
  return { resourceSpecifier, importerBase };
}

function existingResourceFinding(view, unresolved, resourceSpecifier, importerBase) {
  const extension = path.posix.extname(resourceSpecifier).toLowerCase();
  const candidates = RESOURCE_EXTENSIONS.has(extension)
    ? [importerBase]
    : !extension ? [...RESOURCE_EXTENSIONS].map((item) => `${importerBase}${item}`) : [];
  const resolvedPath = candidates.find((candidate) => view.isFile(candidate));
  return resolvedPath
    ? { ...unresolved, classification: "EXPECTED_EXTERNAL_OR_ASSET", reason: "RESOURCE_FILE_EXISTS_OUTSIDE_CODE_GRAPH", resolvedPath }
    : null;
}

function generatedImportFinding(unresolved, resourceSpecifier, importerBase) {
  const generated = /(?:^|\/)(?:generated|__generated__|\.next|\.expo|dist|build)(?:\/|$)|\.(?:generated|gen)\.(?:[cm]?[jt]sx?)$/i;
  return generated.test(resourceSpecifier)
    ? { ...unresolved, classification: "RESOLVER_LIMITATION", reason: "GENERATED_OR_BUILD_OUTPUT_NOT_IN_REPOSITORY_VIEW", targetPath: importerBase }
    : null;
}

function mobileVariantFinding(view, unresolved, importerBase, scope) {
  if (scope !== "mobile" || path.posix.extname(importerBase)) return null;
  const variants = MOBILE_PLATFORM_EXTENSIONS.flatMap((platform) =>
    IMPORT_EXTENSIONS.map((extension) => `${importerBase}${platform}${extension}`));
  const targetPath = variants.find((candidate) => view.isFile(candidate));
  return targetPath
    ? { ...unresolved, classification: "RESOLVER_LIMITATION", reason: "MOBILE_PLATFORM_SUFFIX_CANDIDATE_REQUIRES_METRO_CONTEXT", targetPath }
    : null;
}

function scriptExtensionFinding(view, unresolved, importerBase, resourceSpecifier, scope, resolutionMode) {
  if (scope !== "scripts" || nearestImportTsconfig(view, unresolved.from, scope)
    || resolutionMode === "COMMONJS" || path.posix.extname(resourceSpecifier)) return null;
  const targetPath = importCandidates(importerBase).find((candidate) => view.isFile(candidate));
  return targetPath
    ? { ...unresolved, classification: "BROKEN_REFERENCE", reason: "NODE_ESM_REQUIRES_EXPLICIT_EXTENSION", targetPath }
    : null;
}

function unresolvedImportClassification(view, imported) {
  const { from, specifier, line, scope, syntaxEstablished, resolutionMode } = imported;
  const unresolved = { from, specifier, line, scope };
  if (!syntaxEstablished) {
    return { ...unresolved, classification: "NOT_MEASURED", reason: "IMPORT_SOURCE_HAS_AST_PARSE_DIAGNOSTICS" };
  }
  if (/(?:^|\/)(?:fixtures?|__fixtures__)(?:\/|$)/i.test(from)) {
    return { ...unresolved, classification: "NOT_MEASURED", reason: "FIXTURE_SOURCE_HAS_NO_RUNTIME_IMPORT_RESOLUTION_SCOPE" };
  }
  const aliasFinding = unresolvedAliasFinding(view, unresolved, scope);
  if (aliasFinding) return aliasFinding;
  const { resourceSpecifier, importerBase } = unresolvedImporterBase(view, unresolved, scope);
  return existingResourceFinding(view, unresolved, resourceSpecifier, importerBase)
    ?? generatedImportFinding(unresolved, resourceSpecifier, importerBase)
    ?? mobileVariantFinding(view, unresolved, importerBase, scope)
    ?? scriptExtensionFinding(view, unresolved, importerBase, resourceSpecifier, scope, resolutionMode)
    ?? { ...unresolved, classification: "BROKEN_REFERENCE", reason: "NO_FILE_MATCHES_LOCAL_IMPORT_CANDIDATES", targetPath: importerBase };
}

function summarizeUnresolvedImports(items) {
  const classifications = ["BROKEN_REFERENCE", "EXPECTED_EXTERNAL_OR_ASSET", "RESOLVER_LIMITATION", "NOT_MEASURED"];
  const counts = Object.fromEntries(classifications.map((classification) => [classification, 0]));
  for (const item of items) counts[item.classification] = (counts[item.classification] ?? 0) + 1;
  return { total: items.length, classifications: counts };
}

export function formatUnresolvedImportSummary({ sourceSha, importGraph, maxExamples = 2 }) {
  const audit = importGraph?.unresolvedImportAudit;
  if (!audit?.available) return `Imports non résolus — SHA ${sourceSha ?? "NOT_MEASURED"} | NOT_MEASURED: ${audit?.reason ?? "IMPORT_GRAPH_UNAVAILABLE"}.`;
  const lines = [
    `Imports internes non résolus — SHA ${sourceSha} | scope: web, mobile, scripts`,
    [
      `Total: ${audit.summary.total} (compteur historique du graphe: ${importGraph.unresolvedLocalImports})`,
      `BROKEN_REFERENCE ${audit.summary.classifications.BROKEN_REFERENCE}`,
      `EXPECTED_EXTERNAL_OR_ASSET ${audit.summary.classifications.EXPECTED_EXTERNAL_OR_ASSET}`,
      `RESOLVER_LIMITATION ${audit.summary.classifications.RESOLVER_LIMITATION}`,
      `NOT_MEASURED ${audit.summary.classifications.NOT_MEASURED}`,
    ].join(" | "),
  ];
  for (const classification of ["BROKEN_REFERENCE", "RESOLVER_LIMITATION", "EXPECTED_EXTERNAL_OR_ASSET", "NOT_MEASURED"]) {
    const examples = audit.items.filter((item) => item.classification === classification).slice(0, maxExamples);
    if (examples.length === 0) continue;
    lines.push(`${classification}:`);
    for (const item of examples) lines.push(`- ${item.from}:L${item.line} [${item.scope}] ${item.specifier} — ${item.reason}${item.targetPath ? ` (${item.targetPath})` : ""}`);
  }
  lines.push("Détail reproductible: imports.unresolvedImportAudit.items dans architecture.json. Aucune correction ni exclusion automatique.");
  return lines.join("\n");
}

export function collectImportGraph(view, rows) {
  const sourceFiles = rows
    .map((row) => row.file)
    .filter((file) => CODE_EXTENSIONS.has(path.posix.extname(file)));
  const sourceFileSet = new Set(sourceFiles);
  const outgoing = new Map(sourceFiles.map((file) => [file, new Set()]));
  const edges = [];
  const edgeKeys = new Set();
  const unresolvedImports = [];
  const importConfigCache = new Map();
  let unresolvedLocalImports = 0;
  let excludedLocalImports = 0;
  for (const file of sourceFiles) {
    const scope = importScope(file);
    for (const imported of importSpecifiers(file, view.readText(file))) {
      const { specifier } = imported;
      const resolved = resolveImport(view, file, specifier, scope, imported.resolutionMode, importConfigCache);
      if (resolved && sourceFileSet.has(resolved)) {
        outgoing.get(file).add(resolved);
        const edgeKey = `${file}\0${resolved}`;
        if (!edgeKeys.has(edgeKey)) {
          edgeKeys.add(edgeKey);
          edges.push({ from: file, to: resolved, fromDomain: domainForFile(file), toDomain: domainForFile(resolved) });
        }
      }
      else if (resolved) excludedLocalImports += 1;
      else if (specifier.startsWith(".") || specifier.startsWith("@/")) {
        unresolvedLocalImports += 1;
        unresolvedImports.push(unresolvedImportClassification(view, { from: file, ...imported, scope }));
      }
    }
  }
  const incoming = new Map(sourceFiles.map((file) => [file, 0]));
  for (const targets of outgoing.values()) for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  const modules = sourceFiles.map((file) => ({
    file,
    domain: domainForFile(file),
    importsOut: outgoing.get(file).size,
    importsIn: incoming.get(file) ?? 0,
  }));
  const byDomain = {};
  for (const module of modules) {
    byDomain[module.domain] ??= { importsIn: 0, importsOut: 0, modules: 0 };
    byDomain[module.domain].importsIn += module.importsIn;
    byDomain[module.domain].importsOut += module.importsOut;
    byDomain[module.domain].modules += 1;
  }
  return {
    method: "static-relative-and-alias-imports",
    available: true,
    unresolvedLocalImports,
    excludedLocalImports,
    unresolvedImportAudit: {
      available: true,
      method: "collectImportGraph",
      items: unresolvedImports.sort((left, right) => `${left.from}:${left.line}:${left.specifier}`.localeCompare(`${right.from}:${right.line}:${right.specifier}`, "en")),
      summary: summarizeUnresolvedImports(unresolvedImports),
    },
    edges: edges.sort((left, right) => `${left.from}:${left.to}`.localeCompare(`${right.from}:${right.to}`, "en")),
    byDomain: Object.fromEntries(Object.entries(byDomain).sort(([left], [right]) => left.localeCompare(right))),
    modules,
  };
}

// Project the shared graph onto the structure audit's source inventory.
// Fall back to the original collector when the graph does not cover that inventory.
export function projectSharedImportGraph(view, rows, graph, auditedSha) {
  if (!graph?.provenance?.verified || graph.gitSha !== auditedSha) return null;
  const files = rows.map((row) => row.file).filter((file) => CODE_EXTENSIONS.has(path.posix.extname(file)));
  const nodes = new Set(graph.nodes.map((node) => node.path));
  if (files.some((file) => !nodes.has(file))) return null;
  const included = new Set(files);
  const outgoing = new Map(files.map((file) => [file, new Set()]));
  const incoming = new Map(files.map((file) => [file, 0]));
  const edges = [];
  for (const edge of graph.edges) {
    if (!included.has(edge.from) || !included.has(edge.to) || outgoing.get(edge.from).has(edge.to)) continue;
    outgoing.get(edge.from).add(edge.to);
    incoming.set(edge.to, incoming.get(edge.to) + 1);
    edges.push({ from: edge.from, to: edge.to, fromDomain: domainForFile(edge.from), toDomain: domainForFile(edge.to) });
  }
  const modules = files.map((file) => ({ file, domain: domainForFile(file), importsOut: outgoing.get(file).size, importsIn: incoming.get(file) }));
  const byDomain = {};
  for (const module of modules) {
    byDomain[module.domain] ??= { importsIn: 0, importsOut: 0, modules: 0 };
    byDomain[module.domain].importsIn += module.importsIn;
    byDomain[module.domain].importsOut += module.importsOut;
    byDomain[module.domain].modules += 1;
  }
  const unresolved = graph.findings.unresolvedInternal.filter((entry) => included.has(entry.from)).map((entry) =>
    unresolvedImportClassification(view, { ...entry, scope: importScope(entry.from), syntaxEstablished: false }));
  return {
    method: "shared-architecture-import-graph",
    available: true,
    unresolvedLocalImports: unresolved.length,
    excludedLocalImports: (graph.findings.outOfScopeImports ?? []).filter((entry) => included.has(entry.from)).length,
    unresolvedImportAudit: { available: true, method: "shared-architecture-import-graph", items: unresolved, summary: summarizeUnresolvedImports(unresolved) },
    edges, modules, byDomain,
  };
}
