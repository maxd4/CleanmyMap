import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileNoFollowSync, resolvePathWithinRoot } from "../../../scripts/ci/safe-paths.mjs";
import { resolveCaptureViewAvailability } from "./capture-availability.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(screenRoot, "capture-manifest.json");

export const captureManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

const repositoryRoot = path.resolve(screenRoot, "../../..");
const localFixturePath = path.join(repositoryRoot, "artifacts/validation/pages-site-capture-fixtures.local.json");
const SESSION_PROFILES = new Set(["anonymous", "benevole", "coordinateur", "scientifique", "entreprise", "elu", "admin", "max", "partner-session"]);
const PROFILE_LABELS = { benevole: "Bénévole", coordinateur: "Coordinateur", scientifique: "Scientifique", entreprise: "Entreprise", elu: "Élu", admin: "Administrateur", max: "IMU", anonymous: null, "partner-session": null };

export function resolveCaptureRoutes(manifest, localFixtures = {}) {
  return manifest.routes
    .filter((record) => record.classification === "AUTOMATED")
    .flatMap((record) => {
      const local = localFixtures.routes?.[record.route] ?? {};
      if (local.sessionProfile && !SESSION_PROFILES.has(local.sessionProfile)) throw new Error(`Unsupported local capture session profile for ${record.route}.`);
      if (local.sessionProfile && !record.accessScenarios?.some((scenario) => scenario.sessionProfile === local.sessionProfile)) {
        throw new Error(`Local capture session profile is not an authorized access scenario for ${record.route}.`);
      }
      const params = { ...record.fixture?.dynamicParams, ...(local.params ?? {}) };
      const unresolvedParams = Object.entries(params).filter(([, value]) => value == null || String(value).trim() === "");
      if (unresolvedParams.length) return [];
      for (const [name, value] of Object.entries(params)) {
        if (typeof value !== "string" && typeof value !== "number") throw new Error(`Local capture parameter ${name} must be a string or number.`);
        if (/[\\/\u0000-\u001f]/u.test(String(value)) || /^(?:\.|\.\.)$/u.test(String(value))) throw new Error(`Local capture parameter ${name} contains an unsafe path character.`);
      }
      const replaceParams = (value) => value.replace(/\[([^\]]+)\]/gu, (_match, name) => encodeURIComponent(String(params[name] ?? "")));
      const expectedPath = replaceParams(record.captureUrlTemplate ?? record.route);
      const localQaOnly = /local launcher only; CMM_QA_PREVIEWS=1/u.test(record.fixture?.environment ?? "");
      const eligibleViews = (record.captureViews ?? [])
        .filter((view) => (!local.sessionProfile || view.sessionProfile === local.sessionProfile)
          && resolveCaptureViewAvailability(record, view, local).status === "ready-for-authorized-view");
      if (local.sessionProfile && !eligibleViews.length) {
        throw new Error(`Local capture session profile has no canonical view for ${record.route}.`);
      }
      return eligibleViews
        .map((view) => {
        let route = replaceParams(view.route);
        const url = new URL(route, "http://capture.invalid");
        for (const key of Object.keys(view.fixture?.queryParams ?? {})) url.searchParams.set(key, String(local.params[key]));
        route = `${url.pathname}${url.search}${url.hash}`;
        const ownerPath = record.ownerFiche.replace(/^\.\//u, "");
        const family = ownerPath.split(/[\\/]/u)[1];
        return {
          route,
          routePattern: record.routePattern,
          surfaceId: record.surface_id,
          captureId: view.capture_id,
          captureType: view.type,
          captureTitle: view.title,
          pageTitle: view.pageTitle ?? record.pageTitle,
          runtimeSource: record.runtimeSource,
          ownerFiche: record.ownerFiche,
          family,
          viewId: view.id,
          viewKind: view.kind,
          expectedPath,
          expectedQuery: Object.fromEntries(Object.entries(view.expectedQuery ?? {}).map(([key, value]) => [key, value === "<fixture-required>" ? String(local.params?.[key] ?? value) : value])),
          expectedAnchor: view.expectedAnchor,
          expectedAccess: view.expectedAccess,
          businessRequirements: view.fixture?.businessRequirements ?? view.businessRequirements ?? [],
          sessionProfile: view.sessionProfile,
          expectedRole: view.expectedRole ?? record.assertionPlan?.role?.expectedProfile,
          sessionRequirement: record.sessionRequirement,
          businessAuthorization: record.businessAuthorization,
          requiredHarnesses: [...(view.requiredHarnesses ?? [])],
          localQaOnly,
          assertionPlan: {
            ...record.assertionPlan,
            pageIdentity: { ...record.assertionPlan?.pageIdentity, expectedPath },
            role: { ...record.assertionPlan?.role, expectedProfile: view.expectedRole ?? record.assertionPlan?.role?.expectedProfile, expectedLabel: PROFILE_LABELS[view.expectedRole ?? record.assertionPlan?.role?.expectedProfile] ?? null, evidence: (view.expectedRole ?? record.assertionPlan?.role?.expectedProfile) === "anonymous" ? "explicit anonymous session and absence of the active-profile menu" : record.assertionPlan?.role?.evidence },
          },
          pageIdentity: { ...record.assertionPlan?.pageIdentity, expectedPath },
          activeSubview: view.activeSubview ?? null,
          captureActions: view.actions ?? [],
        };
      });
    });
}

export function loadLocalCaptureFixtures({ env = process.env, cwd = repositoryRoot } = {}) {
  const requestedPath = env.CMM_PAGES_SITE_FIXTURES_FILE?.trim();
  const target = requestedPath ? path.resolve(cwd, requestedPath) : localFixturePath;
  const allowedRoot = path.resolve(cwd, "artifacts/validation");
  if (target !== allowedRoot && !target.startsWith(`${allowedRoot}${path.sep}`)) {
    throw new Error("Capture fixture files must stay under ignored artifacts/validation/.");
  }
  let parsed;
  try {
    const safeTarget = resolvePathWithinRoot(allowedRoot, path.relative(allowedRoot, target));
    const realAllowedRoot = fs.realpathSync.native(allowedRoot);
    const realTarget = fs.realpathSync.native(safeTarget);
    if (!realTarget.startsWith(`${realAllowedRoot}${path.sep}`)) {
      throw new Error("Resolved capture fixture file escaped ignored artifacts/validation/.");
    }
    try { execFileSync("git", ["check-ignore", "--quiet", "--", path.relative(cwd, safeTarget)], { cwd, stdio: "ignore" }); }
    catch { throw new Error("Local capture fixture file is not ignored by Git."); }
    const { bytes } = readFileNoFollowSync(safeTarget, { maxBytes: 64 * 1024, label: "local capture fixture" });
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    if (requestedPath) throw new Error("Configured local capture fixture file does not exist.");
    return {};
  }
  if (!parsed || parsed.version !== 1 || typeof parsed.routes !== "object" || Array.isArray(parsed.routes)) {
    throw new Error("Local capture fixture file must use schema version 1 and a routes object.");
  }
  return parsed;
}

export const DEFAULT_LOCAL_FIXTURE_FILE = "artifacts/validation/pages-site-capture-fixtures.local.json";

export const screenCaptureRoutes = resolveCaptureRoutes(captureManifest, loadLocalCaptureFixtures());
