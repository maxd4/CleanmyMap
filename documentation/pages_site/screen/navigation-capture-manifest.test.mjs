import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { captureManifest } from "./capture-routes.mjs";
import { buildCaptureManifest } from "./generate-capture-manifest.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("capture manifest keeps the Sommaire as navigation metadata and captures every owner fiche", () => {
  const generated = buildCaptureManifest();
  assert.deepEqual(captureManifest, generated);
  const expectedProfiles = ["benevole", "coordinateur", "scientifique", "entreprise", "elu", "admin", "max"];
  assert.deepEqual(Object.keys(generated.sommaireDisplayedRoutes).sort(), expectedProfiles.sort());
  for (const profile of expectedProfiles) {
    const displayed = generated.sommaireDisplayedRoutes[profile].map(({ route }) => route);
    assert.equal(new Set(displayed).size, displayed.length, `${profile} should not display duplicate routes`);
    for (const route of ["/sections/leaderboard", "/learn/ecole", "/sections/trash-spotter"]) {
      assert.ok(displayed.includes(route), `${profile} Sommaire should render ${route}`);
    }
  }
  assert.equal(generated.routes.find(({ route }) => route === "/sections/leaderboard")?.classification, "AUTOMATED");
  assert.equal(generated.routes.find(({ route }) => route === "/learn/ecole")?.classification, "AUTOMATED");
  assert.equal(generated.routes.find(({ route }) => route === "/sections/trash-spotter")?.classification, "AUTOMATED");
  assert.equal(generated.routes.find(({ route }) => route === "/sections/climate")?.classification, "AUTOMATED");
  assert.equal(generated.routes.some(({ classification }) => classification === "MANUAL_OWNER"), false);
  assert.equal(generated.manualOwnerRoutes, undefined);

  const pilotage = generated.routes.find(({ route }) => route === "/pilotage");
  assert.equal(pilotage?.classification, "AUTOMATED");
  assert.deepEqual(pilotage?.sommaireProfiles, ["coordinateur"]);
});

test("Réglages stays in runtime family systeme while its owner fiche declares Accueil & Pilotage documentation family", () => {
  const settings = captureManifest.routes.find(({ route }) => route === "/reglages");
  assert.ok(settings?.ownerFiche);
  const ownerPath = path.resolve(repoRoot, "documentation/pages_site", settings.ownerFiche.replace(/^\.\//u, ""));
  const owner = fs.readFileSync(ownerPath, "utf8");
  assert.match(owner, /Famille documentaire[^\n]*Accueil & Pilotage/u);
  assert.match(owner, /Famille runtime[^\n]*Système & Utilitaires/u);
});
