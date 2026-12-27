import assert from "node:assert/strict";
import test from "node:test";

import { findVisibleCopyJargon, isExcludedUiPath, scanUiCopyJargon } from "./check-ui-copy-jargon.mjs";

test("detects listed jargon in visible JSX copy and text attributes", () => {
  const source = `export function Card() {
    return <p>Le snapshot local ne satisfait pas son contrat de provenance</p>;
  };
  export function Label() { return <input aria-label="Version de modèle" />; }`;
  const findings = findVisibleCopyJargon("apps/web/src/components/card.tsx", source);
  assert.deepEqual([...new Set(findings.map(({ term }) => term))].sort(), ["contrat", "provenance", "snapshot", "version de modèle"]);
  assert.equal(findings.find(({ term }) => term === "snapshot")?.line, 2);
});

test("ignores comments and code identifiers while scanning visible JSX only", () => {
  const source = `// snapshot provenance audit
    const snapshot = data;
    /* Le contrat de provenance n'est pas affiché. */
    export function Card() { return <p>{snapshot.value}</p>; }`;
  assert.deepEqual(findVisibleCopyJargon("apps/web/src/components/card.tsx", source), []);
});

test("allows secondary details inside CmmDisclosure but still checks its summary", () => {
  const source = `<CmmDisclosure summary="Détails">
    Le snapshot ne mesure pas l'impact; voici sa provenance.
  </CmmDisclosure>`;
  const findings = findVisibleCopyJargon("apps/web/src/components/card.tsx", source);
  assert.deepEqual(findings.map(({ term }) => term), []);

  const summary = `<CmmDisclosure summary="Le snapshot">
    Le calcul détaillé est disponible à la demande.
  </CmmDisclosure>`;
  assert.deepEqual(findVisibleCopyJargon("apps/web/src/components/card.tsx", summary).map(({ term }) => term), ["snapshot"]);
});

test("allows native details content but still scans its summary", () => {
  const details = `<details><summary>Détails</summary><p>Le snapshot ne mesure pas l’impact.</p></details>`;
  assert.deepEqual(findVisibleCopyJargon("apps/web/src/components/card.tsx", details), []);

  const summary = `<details><summary>Le snapshot</summary><p>Le calcul est consultable.</p></details>`;
  assert.deepEqual(findVisibleCopyJargon("apps/web/src/components/card.tsx", summary).map(({ term }) => term), ["snapshot"]);
});

test("does not report authorized pages, tests, homepage, chat, admin, or legal routes", () => {
  for (const file of [
    "apps/web/src/app/page.tsx",
    "apps/web/src/app/(public)/methodologie/page.tsx",
    "apps/web/src/app/open-data/page.tsx",
    "apps/web/src/app/(app)/messagerie/page.tsx",
    "apps/web/src/app/chat/conversation/page.tsx",
    "apps/web/src/app/admin/page.tsx",
    "apps/web/src/app/mentions-legales/page.tsx",
    "apps/web/src/app/conditions-generales-utilisation/page.tsx",
    "apps/web/src/components/chat/card.tsx",
    "apps/web/src/components/card.test.tsx",
  ]) {
    assert.equal(isExcludedUiPath(file), true, file);
    assert.deepEqual(findVisibleCopyJargon(file, "<p>Le snapshot ne mesure pas.</p>"), []);
  }
});

test("scans only TSX files below the two declared UI roots", () => {
  const report = scanUiCopyJargon(process.cwd());
  assert.ok(report.scannedFiles > 0);
  assert.ok(report.findings.every(({ file }) => file.startsWith("apps/web/src/components/") || file.startsWith("apps/web/src/app/")));
  assert.equal(report.occurrenceCount, report.findings.length);
});
