import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractIndexEntries } from "../../../scripts/checks/pages-site-route-drift-routes.mjs";
import { closeCookieBanner } from "./capture-actions.mjs";

const pagesSiteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const routesRoot = path.join(pagesSiteRoot, "routes");
const screenRoot = path.resolve("artifacts/screenshots/pages-site");
const indexEntries = extractIndexEntries(fs.readFileSync(path.join(pagesSiteRoot, "INDEX.md"), "utf8"));

const DEFAULT_ACTIONS = [closeCookieBanner("pre")];

const routeOverrides = new Map([
  ["/", { actions: [closeCookieBanner("pre")] }],
  ["/explorer", { actions: [closeCookieBanner("pre")] }],
  ["/dashboard", { actions: [closeCookieBanner("pre")] }],
  ["/profil", { actions: [closeCookieBanner("pre")] }],
  ["/admin", { actions: [closeCookieBanner("pre")] }],
  ["/admin/godmode", { actions: [closeCookieBanner("pre")] }],
  ["/sign-in", { actions: [closeCookieBanner("pre")] }],
  ["/sign-up", { actions: [closeCookieBanner("pre")] }],
  ["/onboarding", { actions: [closeCookieBanner("pre")] }],
  ["/onboarding/localisation", { actions: [closeCookieBanner("pre")] }],
]);

export const screenCaptureRoutes = indexEntries
  .filter((entry) => entry.readmePath && !entry.isAliasOrRedirect && !entry.isAwaitingClassification && !/\[[^\]]+\]/.test(entry.route))
  .map((entry) => {
    const ownerDirectory = path.dirname(path.resolve(pagesSiteRoot, entry.readmePath));
    const [family, slug] = path.relative(routesRoot, ownerDirectory).split(path.sep);
    const override = routeOverrides.get(entry.route);

    return {
      route: entry.route,
      slug,
      family,
      actions: override?.actions ?? DEFAULT_ACTIONS,
      outputPath: path.join(screenRoot, family, slug, "desktop.png"),
    };
  });
