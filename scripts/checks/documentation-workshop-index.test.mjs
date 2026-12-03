import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const actionGuide = "documentation/pages_site/routes/02-agir/actions-new/actions-new-README.md";
const workshopIndex = "documentation/plans/ateliers-sensibilisation/README.md";
const resourceIndex = "documentation/plans/ateliers-sensibilisation/ressources/README.md";
const privateGoogleDocumentHostnames = new Set(["docs.google.com", "drive.google.com"]);

function containsPrivateGoogleDocumentUrl(content) {
  for (const match of content.matchAll(/(?:https?:)?\/\/[^\s<>"']+/gi)) {
    try {
      const url = new URL(match[0], "https://url-check.invalid");
      if (privateGoogleDocumentHostnames.has(url.hostname.toLowerCase())) return true;
    } catch {
      // Invalid URL text is not a private Google Docs or Drive link.
    }
  }
  return false;
}

function readRepositoryFile(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), "utf8");
}

function localMarkdownLinks(relativePath, content) {
  const links = [];
  for (const match of content.matchAll(/\[[^\]]+\]\((<[^>]+>|[^\s)]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1].replace(/^<|>$/g, "");
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(target)) continue;
    const fileTarget = decodeURIComponent(target.split(/[?#]/, 1)[0]);
    if (!fileTarget) continue;
    links.push({ target, exists: fs.existsSync(path.resolve(repositoryRoot, path.dirname(relativePath), fileTarget)) });
  }
  return links;
}

test("les liens documentaires locaux des actions et des ateliers existent", () => {
  const actionContent = readRepositoryFile(actionGuide);
  const methodLink = "../../../../product/methodologie-carte-actions.md";
  assert.ok(actionContent.includes(`](${methodLink})`));
  assert.ok(fs.existsSync(path.join(repositoryRoot, "documentation/product/methodologie-carte-actions.md")));
  for (const file of [actionGuide, workshopIndex, resourceIndex, "documentation/plans/ateliers-sensibilisation/04-quiz-et-petit-bac.md"]) {
    assert.deepEqual(localMarkdownLinks(file, readRepositoryFile(file)).filter((link) => !link.exists), []);
  }
});

test("le catalogue contient les 20 concepts numérotés et leurs frontières actuelles", () => {
  const workshops = readRepositoryFile(workshopIndex);
  const rows = [...workshops.matchAll(/^\|\s*(\d{2})\s*\|\s*([^|]+)\|/gm)];
  assert.deepEqual(rows.map((row) => row[1]), Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, "0")));
  assert.match(rows[10][2], /Propreté urbaine/);
  assert.match(rows[11][2], /Mini-Assemblée/);
  assert.match(rows[18][0], /2tonnes/);
  assert.match(workshops, /partenariat non confirmé/);
  assert.match(workshops, /04\.2.*ÉcoBac/);
  assert.match(workshops, /PLAN \/ INVENTAIRE PRODUIT/);
});

test("détecte les liens Google Docs/Drive sans rejeter les domaines imitateurs", () => {
  for (const link of [
    "https://docs.google.com/document/d/private-id/edit",
    "https://drive.google.com/file/d/private-id/view",
    "[document privé](https://docs.google.com/document/d/private-id/edit)",
    "Voir https://drive.google.com/drive/folders/private-id pour le dossier.",
    "//docs.google.com/document/d/private-id/edit",
    "HTTPS://DRIVE.GOOGLE.COM/file/d/private-id/view",
  ]) {
    assert.equal(containsPrivateGoogleDocumentUrl(link), true, link);
  }

  for (const link of [
    "https://docs.google.com.evil.example/document/d/fake/edit",
    "https://drive.google.com.attacker.example/file/d/fake/view",
    "https://evil-docs.google.com/document/d/fake/edit",
    "https://google.com/drive/folders/public-id",
    "https://example.com/?next=https://docs.google.com.evil.example/",
  ]) {
    assert.equal(containsPrivateGoogleDocumentUrl(link), false, link);
  }
});

test("l'organisation et les ressources privées ne deviennent pas un catalogue GitHub", () => {
  const folder = path.join(repositoryRoot, "documentation/plans/ateliers-sensibilisation");
  assert.deepEqual(fs.readdirSync(folder).sort(), ["04-quiz-et-petit-bac.md", "README.md", "ressources"]);
  assert.deepEqual(fs.readdirSync(path.join(folder, "ressources")), ["README.md"]);
  const resources = readRepositoryFile(resourceIndex);
  assert.match(resources, /R22.*sans fiche/);
  for (const file of [workshopIndex, resourceIndex, "documentation/plans/ateliers-sensibilisation/04-quiz-et-petit-bac.md"]) {
    assert.equal(containsPrivateGoogleDocumentUrl(readRepositoryFile(file)), false, file);
  }
});
