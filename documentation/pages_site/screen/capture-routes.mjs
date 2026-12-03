import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(screenRoot, "capture-manifest.json");

export const captureManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

export const screenCaptureRoutes = captureManifest.routes
  .filter((record) => record.classification === "AUTOMATED"
    && record.captureUrl
    && record.fixture?.status === "ready-for-authorized-view")
  .flatMap((record) => (record.captureViews ?? []).map((view) => {
    const ownerPath = record.ownerFiche.replace(/^\.\//u, "");
    const family = ownerPath.split(/[\\/]/u)[1];
    return {
      route: view.route,
      routePattern: record.routePattern,
      runtimeSource: record.runtimeSource,
      ownerFiche: record.ownerFiche,
      family,
      viewId: view.id,
      expectedPath: record.captureUrl,
      expectedQuery: view.expectedQuery,
      expectedAnchor: view.expectedAnchor,
      expectedAccess: view.expectedAccess,
      sessionProfile: view.sessionProfile,
      sessionRequirement: record.sessionRequirement,
      businessAuthorization: record.businessAuthorization,
      assertionPlan: record.assertionPlan,
      pageIdentity: record.assertionPlan?.pageIdentity,
      activeSubview: record.assertionPlan?.activeSubview,
    };
  }));
