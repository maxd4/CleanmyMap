import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { captureManifest } from "./capture-routes.mjs";
import { buildCaptureManifest } from "./generate-capture-manifest.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("capture manifest follows current role navigation and retains coordinateur-only Pilotage", () => {
  const generated = buildCaptureManifest();
  assert.deepEqual(captureManifest, generated);
  assert.equal(generated.summary.manualOwnerSurfaces, 16);
  assert.equal(generated.sommaireDisplayedRoutes.benevole.length, 15);
  assert.equal(generated.sommaireDisplayedRoutes.admin.length, 16);

  const pilotage = generated.routes.find(({ route }) => route === "/pilotage");
  assert.equal(pilotage?.classification, "AUTOMATED");
  assert.equal(pilotage?.sessionProfile, "coordinateur");
  assert.deepEqual(pilotage?.manualOwnerProfiles, []);
});

test("Réglages stays in runtime family systeme while its owner fiche declares Accueil & Pilotage documentation family", () => {
  const settings = captureManifest.routes.find(({ route }) => route === "/reglages");
  assert.ok(settings?.ownerFiche);
  const ownerPath = path.resolve(repoRoot, "documentation/pages_site", settings.ownerFiche.replace(/^\.\//u, ""));
  const owner = fs.readFileSync(ownerPath, "utf8");
  assert.match(owner, /Famille documentaire[^\n]*Accueil & Pilotage/u);
  assert.match(owner, /Famille runtime[^\n]*Système & Utilitaires/u);
});
