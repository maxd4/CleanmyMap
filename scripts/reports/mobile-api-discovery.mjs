#!/usr/bin/env node
// Static discovery only. No application imports or network calls.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { gitExecutable } from "../ci/git-executable.mjs";
import { createGitRepositoryView } from "../checks/repository-view.mjs";
import { scanVercelSurface } from "../vercel-audit-core.mjs";
import { resolveRouteMethodsFromSource } from "../../apps/web/src/app/api/api-boundary-route-methods.mjs";

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function verifyCommitSha(root, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Full 40-hex Git SHA required");
  const resolved = execFileSync(gitExecutable(), ["rev-parse", "--verify", `${sha}^{commit}`], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (resolved !== sha) throw new Error(`Commit SHA mismatch: ${sha} resolved to ${resolved}`);
}

function routeSegments(file) {
  const prefix = "apps/web/src/app/api/";
  if (!file.startsWith(prefix) || !/\/route\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file)) return null;
  const parts = file.slice(prefix.length).split("/").slice(0, -1);
  if (parts.some((p) => p.startsWith("@") || /^\(\.{1,3}\)/.test(p))) return null;
  return ["api", ...parts.filter((p) => !/^\([^()]+\)$/.test(p))];
}

function routeContractKey(file) {
  const prefix = "apps/web/src/app/api/";
  if (!file.startsWith(prefix)) return null;
  return file.slice(prefix.length).replace(/\/route\.(?:ts|tsx|js|jsx|mjs|cjs)$/, "");
}

function matchingSegments(route, actual, i = 0, j = 0) {
  if (i === route.length) return j === actual.length;
  const segment = route[i];
  if (/^\[\[\.\.\.[^\]]+\]\]$/.test(segment)) return i === route.length - 1;
  if (/^\[\.\.\.[^\]]+\]$/.test(segment)) return i === route.length - 1 && j < actual.length;
  if (j === actual.length) return false;
  const dynamic = /^\[[^\]]+\]$/.test(segment);
  if (actual[j] !== "{param}" && !dynamic && segment !== actual[j]) return false;
  return matchingSegments(route, actual, i + 1, j + 1);
}

export function matchApiReference(routeFiles, reference) {
  if (typeof reference !== "string" || !reference.startsWith("/api/")) return { status: "UNRESOLVED_PATH", candidates: [] };
  const cleanPath = reference.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  const actual = cleanPath.slice(1).split("/");
  if (actual.some((p) => !p || (p.includes("{param}") && p !== "{param}"))) return { status: "UNRESOLVED_PATH", candidates: [] };
  const candidates = [...new Set(routeFiles.filter((file) => {
    const route = routeSegments(file);
    return route && matchingSegments(route, actual);
  }))].sort();
  return { status: candidates.length === 0 ? "UNMATCHED" : candidates.length === 1 ? "CANDIDATE" : "AMBIGUOUS", candidates };
}

function collectAuthContractMethods(view) {
  const byRoute = new Map();
  const unwrap = (node) => (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node);
  const propName = (name) => (ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : null);

  for (const file of view.listFiles("apps/web/src/lib/auth")) {
    if (!/^apps\/web\/src\/lib\/auth\/api-authorization-contract(?:\.[^.]+)?\.ts$/.test(file)) continue;
    const content = view.readText(file);
    const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    for (const stmt of sf.statements) {
      if (!ts.isVariableStatement(stmt)) continue;
      for (const decl of stmt.declarationList.declarations) {
        if (!decl.initializer) continue;
        const obj = unwrap(decl.initializer);
        if (!ts.isObjectLiteralExpression(obj)) continue;
        for (const routeProp of obj.properties) {
          if (!ts.isPropertyAssignment(routeProp)) continue;
          const routeKey = propName(routeProp.name);
          if (!routeKey) continue;
          const methodsObj = unwrap(routeProp.initializer);
          if (!ts.isObjectLiteralExpression(methodsObj)) continue;
          const methodSet = byRoute.get(routeKey) ?? new Set();
          for (const methodProp of methodsObj.properties) {
            if (!ts.isPropertyAssignment(methodProp)) continue;
            const httpMethod = propName(methodProp.name)?.toUpperCase();
            if (httpMethod && HTTP_METHODS.has(httpMethod)) {
              methodSet.add(httpMethod);
            }
          }
          if (methodSet.size > 0) {
            byRoute.set(routeKey, methodSet);
          }
        }
      }
    }
  }
  return byRoute;
}

function clientAliases(sourceFile) {
  const names = new Set();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!statement.moduleSpecifier.text.endsWith("/mobile-api-client")) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const item of bindings.elements) {
      if ((item.propertyName ?? item.name).text === "mobileRequest") names.add(item.name.text);
    }
  }
  return names;
}

function pathReference(node, allowFetchBase) {
  if (!node) return null;
  if (ts.isStringLiteralLike(node)) return node.text.startsWith("/api/") ? node.text : null;
  if (!ts.isTemplateExpression(node)) return null;
  let result = node.head.text;
  for (const [index, span] of node.templateSpans.entries()) {
    if (!(allowFetchBase && index === 0 && result === "" && span.literal.text.startsWith("/api/"))) {
      result += "{param}";
    }
    result += span.literal.text;
  }
  return result.startsWith("/api/") ? result : null;
}

function unwrapPathExpression(node) {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    node = node.expression;
  }
  return node;
}

function returnedPathTemplate(node) {
  const expression = unwrapPathExpression(node);
  if (ts.isTemplateExpression(expression) && expression.head.text.startsWith("/api/")) return expression;
  if (ts.isBlock(expression) && expression.statements.length === 1) {
    const statement = expression.statements[0];
    if (ts.isReturnStatement(statement) && statement.expression) return returnedPathTemplate(statement.expression);
  }
  return null;
}

function localPathHelpers(sourceFile) {
  const helpers = new Map();
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
      const template = returnedPathTemplate(statement.body);
      if (template) helpers.set(statement.name.text, { parameterCount: statement.parameters.length, template });
      continue;
    }
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const initializer = unwrapPathExpression(declaration.initializer);
      if (!ts.isArrowFunction(initializer) && !ts.isFunctionExpression(initializer)) continue;
      const template = returnedPathTemplate(initializer.body);
      if (template) helpers.set(declaration.name.text, { parameterCount: initializer.parameters.length, template });
    }
  }
  return helpers;
}

function resolvedPathReference(node, allowFetchBase, helpers) {
  const direct = pathReference(node, allowFetchBase);
  if (direct) return direct;
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.arguments.some(ts.isSpreadElement)) return null;
  const helper = helpers.get(node.expression.text);
  if (!helper || helper.parameterCount !== node.arguments.length) return null;
  return pathReference(helper.template, false);
}

function declaredMethod(node) {
  if (!node) return "GET";
  if (!ts.isObjectLiteralExpression(node)) return null;
  if (node.properties.some((p) => !ts.isPropertyAssignment(p) || ts.isComputedPropertyName(p.name))) return null;
  const methods = node.properties.filter((p) => (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === "method");
  if (methods.length === 0) return "GET";
  if (methods.length !== 1 || !ts.isStringLiteralLike(methods[0].initializer)) return null;
  const method = methods[0].initializer.text.toUpperCase();
  return HTTP_METHODS.has(method) ? method : null;
}

export function discoverMobileReferences(file, source, routeFiles, routeMeta = null) {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const aliases = clientAliases(parsed);
  const pathHelpers = localPathHelpers(parsed);
  const references = [];
  const recordCall = (node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
    const name = node.expression.text;
    const directClient = aliases.has(name);
    const fetchHint = name === "fetch";
    if (!directClient && !fetchHint) return;
    const reference = resolvedPathReference(node.arguments[0], fetchHint, pathHelpers);
    if (!directClient && !reference) return;
    const match = matchApiReference(routeFiles, reference);
    references.push(buildMobileReference({ file, node, parsed, directClient, method: declaredMethod(node.arguments[1]), match, routeMeta }));
  };
  const visit = (node) => {
    recordCall(node);
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return references;
}

function buildMobileReference({ file, node, parsed, directClient, method, match, routeMeta }) {
  const singleRoute = match.status === "CANDIDATE" ? match.candidates[0] : null;
  const meta = singleRoute && routeMeta ? routeMeta.get(singleRoute) : null;
  const authContractMethods = meta?.authContractMethods ?? null;
  const methodMismatch = singleRoute && method && Array.isArray(meta?.serverMethods) && meta.serverMethods.length > 0
    ? !meta.serverMethods.includes(method)
    : null;
  return {
    file,
    line: parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1,
    kind: directClient ? "mobileRequest" : "fetch-path-hint",
    method,
    ...match,
    ...(meta ? {
      serverMethods: meta.serverMethods ?? null,
      authContractDeclared: authContractMethods.length > 0,
      authMethodDeclared: method ? authContractMethods.includes(method) : null,
      authContractMethods,
      methodMismatch,
    } : {}),
  };
}

function isMobileSource(file) {
  return /^apps\/mobile\/.*\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file)
    && !/(?:^|\/)(?:vendor|node_modules|\.expo|dist|build|coverage|android|ios|tests|__tests__)(?:\/|$)/.test(file)
    && !/\.(?:test|spec)(?:\.[^.]+)*\.[^.]+$/.test(file);
}

export function buildMobileApiDiscovery(view, sha, routeFiles) {
  if (!/^[a-f0-9]{40}$/.test(sha) || view.mode !== "git") throw new Error("Verified full Git SHA required");
  const authContracts = collectAuthContractMethods(view);
  const sourceAccess = {
    exists: (targetPath) => (typeof view.exists === "function" ? view.exists(targetPath) : false),
    readText: (targetPath) => view.readText(targetPath),
  };
  const routeMeta = new Map();
  for (const routeFile of routeFiles) {
    if (typeof view.exists === "function" && !view.exists(routeFile)) continue;
    const resolved = resolveRouteMethodsFromSource(routeFile, view.readText(routeFile), sourceAccess);
    const serverMethods = [...resolved.methods.keys()].sort();
    const key = routeContractKey(routeFile);
    const authContractMethods = key && authContracts.has(key) ? [...authContracts.get(key)].sort() : [];
    routeMeta.set(routeFile, {
      serverMethods,
      authContractMethods,
    });
  }
  const references = view.listFiles("apps/mobile").filter(isMobileSource)
    .flatMap((file) => discoverMobileReferences(file, view.readText(file), routeFiles, routeMeta));
  return {
    schemaVersion: 1,
    sourceSha: sha,
    measuredSource: "git",
    status: "STATIC_DISCOVERY",
    references,
    limitations: [
      "Direct imported mobileRequest calls and recognizable fetch path hints only.",
      "No symbol binding, URL precedence, authorization verdict or runtime proof.",
      "Absence of methodMismatch only means no literal method conflict was detected on a single candidate route; it is not a proof of runtime compatibility or authorization.",
      "Computed paths, wrappers, dynamic fetch origins, RPC and direct Supabase accesses require complementary review.",
    ],
  };
}

function main(args) {
  if (args.length !== 1 || !/^[a-f0-9]{40}$/.test(args[0])) throw new Error("Usage: node scripts/reports/mobile-api-discovery.mjs FULL_GIT_SHA");
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  verifyCommitSha(root, args[0]);
  const view = createGitRepositoryView(args[0], root);
  const { apiRoutes } = scanVercelSurface({ view });
  process.stdout.write(JSON.stringify(buildMobileApiDiscovery(view, args[0], apiRoutes), null, 2) + "\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
