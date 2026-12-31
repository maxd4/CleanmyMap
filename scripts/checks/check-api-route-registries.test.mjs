import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createFilesystemRepositoryView } from "./repository-view.mjs";
import { auditApiRouteRegistries } from "./check-api-route-registries.mjs";

const roots = [];

function fixture({
  routes = ["actions/one"],
  registeredRoutes = routes,
  count = registeredRoutes.length,
  contracted = routes,
  explicitRoutes = [],
} = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "api-route-registries-"));
  roots.push(root);
  const put = (relative, content) => {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, "utf8");
  };
  for (const route of routes) put(`apps/web/src/app/api/${route}/route.ts`, "export function GET() {}\n");
  put(
    "scripts/vercel-api-routes-baseline.json",
    JSON.stringify({ apiRouteCount: count, apiRoutes: registeredRoutes.map((route) => `apps/web/src/app/api/${route}/route.ts`) }),
  );
  put("apps/web/src/app/api/api-boundary-analysis.ts", `export const contractedApiFamilies = new Set(["actions"]);\nexport const contractedApiRoutes = new Set(${JSON.stringify(explicitRoutes)});`);
  put("apps/web/src/lib/auth/api-authorization-contract.ts", 'import { actionsAuthorizationContract } from "./api-authorization-contract.actions";\nexport const API_AUTHORIZATION_CONTRACT = { ...actionsAuthorizationContract };');
  put("apps/web/src/lib/auth/api-authorization-contract.actions.ts", `export const actionsAuthorizationContract = {\n${contracted.map((route) => `  "${route}": { GET: {} },`).join("\n")}\n};`);
  return { root, view: createFilesystemRepositoryView(root) };
}

test.afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true });
});

test("passes when route files, Vercel baseline and authorization contract agree", () => {
  const { view } = fixture();
  assert.equal(auditApiRouteRegistries(view).ok, true);
});

test("fails with an actionable message for a route missing from the baseline", () => {
  const { view } = fixture({
    routes: ["actions/one", "actions/two"],
    registeredRoutes: ["actions/one"],
    count: 1,
  });
  const report = auditApiRouteRegistries(view);
  assert.equal(report.ok, false);
  assert.match(report.errors.join("\n"), /Unregistered API route apps\/web\/src\/app\/api\/actions\/two\/route\.ts; update scripts\/vercel-api-routes-baseline\.json/);
});

test("fails when a deleted route remains as an orphan baseline entry", () => {
  const { view } = fixture({
    routes: ["actions/one"],
    registeredRoutes: ["actions/one", "actions/gone"],
    count: 2,
  });
  const report = auditApiRouteRegistries(view);
  assert.match(report.errors.join("\n"), /Deleted API route remains registered: apps\/web\/src\/app\/api\/actions\/gone\/route\.ts/);
});

test("fails when apiRouteCount does not match the baseline route list inventory", () => {
  const { view } = fixture({ count: 2 });
  const report = auditApiRouteRegistries(view);
  assert.match(report.errors.join("\n"), /apiRouteCount is 2, but 1 route\.ts files exist/);
});

test("identifies an explicitly contracted route missing from the authorization registry", () => {
  const { view } = fixture({ contracted: [], explicitRoutes: ["actions/one"] });
  const report = auditApiRouteRegistries(view);
  assert.match(report.errors.join("\n"), /Explicitly contracted API route apps\/web\/src\/app\/api\/actions\/one\/route\.ts has no authorization contract entry/);
});
