import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createRepositoryView, parseRepositoryRef, parseNamedOption } from "./repository-view.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const API_ROOT = "apps/web/src/app/api";
const BASELINE_PATH = "scripts/vercel-api-routes-baseline.json";
const ANALYSIS_PATH = `${API_ROOT}/api-boundary-analysis.ts`;
const AUTH_CONTRACT_PATH = "apps/web/src/lib/auth/api-authorization-contract.ts";

function quotedValues(source) {
  return [...source.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

function readContractedRoutes(view) {
  const analysis = view.readText(ANALYSIS_PATH);
  const familiesSource = analysis.match(/export const contractedApiFamilies\s*=\s*new Set\s*\(([\s\S]*?)\);/)?.[1];
  const routesSource = analysis.match(/export const contractedApiRoutes\s*=\s*new Set\s*\(([\s\S]*?)\);/)?.[1];
  if (!familiesSource || !routesSource) throw new Error(`Could not read contracted API scopes from ${ANALYSIS_PATH}.`);
  return { families: new Set(quotedValues(familiesSource)), routes: new Set(quotedValues(routesSource)) };
}

function readAuthorizationRouteKeys(view) {
  const routeKeys = new Set();
  const visited = new Set();
  const visit = (contractPath) => {
    if (visited.has(contractPath) || !view.isFile(contractPath)) return;
    visited.add(contractPath);
    const source = view.readText(contractPath);
    for (const match of source.matchAll(/^  (?:(?:"([^"]+)")|(?:'([^']+)')|([A-Za-z_$][\w$]*))\s*:\s*\{/gm)) {
      routeKeys.add(match[1] ?? match[2] ?? match[3]);
    }
    const directory = path.posix.dirname(contractPath);
    for (const [, fragment] of source.matchAll(/from\s+["']\.\/(api-authorization-contract\.[\w.-]+)["']/g)) {
      visit(path.posix.join(directory, `${fragment}.ts`));
    }
  };
  visit(AUTH_CONTRACT_PATH);
  if (visited.size === 0) {
    throw new Error(`Could not read authorization contract fragments imported by ${AUTH_CONTRACT_PATH}.`);
  }
  return routeKeys;
}

export function auditApiRouteRegistries(view) {
  const errors = [];
  const actualRoutes = view.listFiles(API_ROOT).filter((file) => file.endsWith("/route.ts")).sort();
  const baseline = JSON.parse(view.readText(BASELINE_PATH));
  if (!Array.isArray(baseline.apiRoutes)) throw new Error(`${BASELINE_PATH} must contain an apiRoutes array.`);
  if (!Number.isSafeInteger(baseline.apiRouteCount)) throw new Error(`${BASELINE_PATH} must contain an integer apiRouteCount.`);

  const actualSet = new Set(actualRoutes);
  const baselineSet = new Set(baseline.apiRoutes);
  if (baselineSet.size !== baseline.apiRoutes.length) errors.push(`${BASELINE_PATH} contains duplicate apiRoutes entries.`);
  const additions = actualRoutes.filter((route) => !baselineSet.has(route));
  const deleted = baseline.apiRoutes.filter((route) => !actualSet.has(route));
  for (const route of additions) errors.push(`Unregistered API route ${route}; update ${BASELINE_PATH} apiRoutes and apiRouteCount.`);
  for (const route of deleted) errors.push(`Deleted API route remains registered: ${route}; remove it from ${BASELINE_PATH} apiRoutes and update apiRouteCount.`);
  if (baseline.apiRouteCount !== actualRoutes.length) {
    errors.push(`${BASELINE_PATH} apiRouteCount is ${baseline.apiRouteCount}, but ${actualRoutes.length} route.ts files exist; update apiRouteCount.`);
  }

  const { families, routes } = readContractedRoutes(view);
  const authorizationKeys = readAuthorizationRouteKeys(view);
  for (const routeKey of routes) {
    if (!authorizationKeys.has(routeKey)) {
      errors.push(`Explicitly contracted API route ${API_ROOT}/${routeKey}/route.ts has no authorization contract entry; update ${AUTH_CONTRACT_PATH} fragments and verify ${API_ROOT}/api-boundary.test.ts.`);
    }
  }
  for (const routeKey of authorizationKeys) {
    const family = routeKey.split("/")[0];
    if (!families.has(family) && !routes.has(routeKey)) {
      errors.push(`Authorization contract route ${routeKey} is outside contractedApiFamilies and contractedApiRoutes in ${ANALYSIS_PATH}.`);
    }
    const file = `${API_ROOT}/${routeKey}/route.ts`;
    if (!actualSet.has(file)) errors.push(`Authorization contract route ${routeKey} has no route file at ${file}.`);
  }

  return { ok: errors.length === 0, actualRouteCount: actualRoutes.length, additions, deleted, errors };
}

function main(argv = process.argv.slice(2)) {
  const root = path.resolve(parseNamedOption(argv, "root") ?? DEFAULT_ROOT);
  const ref = parseRepositoryRef(argv);
  const report = auditApiRouteRegistries(createRepositoryView({ root, ref }));
  console.log(JSON.stringify({ ok: report.ok, ref: ref ?? "worktree", actualRouteCount: report.actualRouteCount, errors: report.errors }, null, 2));
  if (!report.ok) process.exitCode = 1;
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
