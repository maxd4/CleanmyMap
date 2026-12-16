import fs from "node:fs/promises";
import path from "node:path";

import {
  extractDocumentedAccessModes,
  normalizeRelativePath,
} from "./pages-site-route-drift-routes.mjs";

const ALLOWED_FAMILY_DIRECTORIES = new Set(["screenshots"]);

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function walkFiles(root, predicate) {
  const files = [];

  async function walk(current) {
    const entries = await fs.readdir(current, { withFileTypes: true });

    for (const entry of entries) {
      const absolute = path.join(current, entry.name);

      if (entry.isDirectory()) {
        await walk(absolute);
        continue;
      }

      if (entry.isFile() && predicate(absolute, entry.name)) {
        files.push(absolute);
      }
    }
  }

  await walk(root);
  return files.sort((a, b) => a.localeCompare(b, "fr"));
}

/** Contrôle non destructif des liens locaux des fiches CURRENT. */
function isHorizontalWhitespace(character) {
  return character === " " || character === "\t";
}

function scanMarkdownUntil(line, start, delimiter) {
  let position = start;
  while (position < line.length) {
    if (line[position] === delimiter) return { position, recoverAt: -1 };
    if (line[position] === "[") {
      let labelEnd = position + 1;
      while (
        labelEnd < line.length
        && line[labelEnd] !== "]"
        && line[labelEnd] !== delimiter
      ) labelEnd += 1;
      if (labelEnd < line.length && line[labelEnd] === "]" && line[labelEnd + 1] === "(") {
        return { position: line.length, recoverAt: position };
      }
      position = labelEnd;
      continue;
    }
    position += 1;
  }
  return { position: line.length, recoverAt: -1 };
}

function markdownLinkTargets(line) {
  const targets = [];
  let cursor = 0;
  while (cursor < line.length) {
    const openBracket = line.indexOf("[", cursor);
    if (openBracket < 0) break;
    const labelScan = scanMarkdownUntil(line, openBracket + 1, "]");
    if (labelScan.recoverAt >= 0) {
      cursor = labelScan.recoverAt;
      continue;
    }
    const labelEnd = labelScan.position;
    if (labelEnd >= line.length || line[labelEnd + 1] !== "(") {
      cursor = labelEnd < line.length ? labelEnd + 1 : line.length;
      continue;
    }
    let position = labelEnd + 2;
    while (position < line.length && isHorizontalWhitespace(line[position])) position += 1;
    const targetStart = position;
    if (line[position] === "<") {
      const targetScan = scanMarkdownUntil(line, position + 1, ">");
      if (targetScan.recoverAt >= 0) {
        cursor = targetScan.recoverAt;
        continue;
      }
      position = targetScan.position;
      if (position >= line.length) break;
    } else {
      while (position < line.length && line[position] !== ")" && !isHorizontalWhitespace(line[position])) position += 1;
      if (position === targetStart) {
        cursor = labelEnd + 1;
        continue;
      }
    }
    const closingScan = scanMarkdownUntil(line, position, ")");
    if (closingScan.recoverAt >= 0) {
      cursor = closingScan.recoverAt;
      continue;
    }
    position = closingScan.position;
    if (position >= line.length) {
      break;
    }
    targets.push(line.slice(targetStart, position));
    cursor = position + 1;
  }
  return targets;
}

function markdownDestination(raw) {
  for (let index = 0; index < raw.length - 1; index += 1) {
    if (isHorizontalWhitespace(raw[index]) && (raw[index + 1] === "\"" || raw[index + 1] === "'")) return raw.slice(0, index);
  }
  return raw;
}

export async function findBrokenCanonicalMarkdownLinks({ repoRoot, routesRoot }) {
  const docs = await walkFiles(
    routesRoot,
    (_file, name) => name.endsWith("-README.md") || name.endsWith("-presentation-detaillee.md"),
  );
  const broken = [];
  for (const absolute of docs) {
    const lines = (await fs.readFile(absolute, "utf8")).split(/\r?\n/u);
    for (const [index, line] of lines.entries()) {
      for (const rawTarget of markdownLinkTargets(line)) {
        const raw = markdownDestination(rawTarget.trim());
        const target = raw.replace(/^<|>$/gu, "").split(/[?#]/u, 1)[0];
        if (!target || target.startsWith("/") || /^[a-z][a-z0-9+.-]*:/iu.test(target)) continue;
        const resolved = path.resolve(path.dirname(absolute), target);
        let exists = false;
        if (isWithin(repoRoot, resolved)) {
          try { await fs.stat(resolved); exists = true; } catch { /* missing */ }
        }
        if (!exists) {
          broken.push({
            file: normalizeRelativePath(path.relative(repoRoot, absolute)),
            line: index + 1,
            target,
          });
        }
      }
    }
  }
  return broken;
}

export function hasExactCurrentScopePlaceholder(content) {
  return String(content ?? "").split(/\r?\n/).some((line) => line.trim() === "- **Scope** : à corriger");
}

export async function findForbiddenProposalLists({ repoRoot, pagesSiteRoot }) {
  try {
    const stats = await fs.stat(pagesSiteRoot);
    if (!stats.isDirectory()) return [];
  } catch {
    return [];
  }
  const files = await walkFiles(
    pagesSiteRoot,
    (_absolute, name) => name.endsWith("-liste-propositions-a-traiter.md") || name === "liste-propositions-a-traiter.md",
  );
  return files.map((absolute) => normalizeRelativePath(path.relative(repoRoot, absolute)));
}

async function fileExists(filePath) {
  try {
    const stats = await fs.stat(filePath);
    return stats.isFile();
  } catch {
    return false;
  }
}

function routeDocPackageKey(readmePath, routesRoot) {
  const relativeToRoutes = normalizeRelativePath(path.relative(routesRoot, readmePath));
  const parts = relativeToRoutes.split("/");
  if (parts.length !== 3) {
    return null;
  }

  return `${parts[0]}/${parts[1]}`;
}

export async function loadCanonicalRouteDocs({
  indexEntries,
  indexPath,
  repoRoot,
  routesRoot,
}) {
  const routeDocs = [];
  const incompleteNuclei = [];
  const canonicalReadmesWithScopePlaceholder = [];
  const indexReadmeTargetsMissing = [];
  const indexReadmeTargetsOutsideRoutes = [];

  for (const entry of indexEntries) {
    if (!entry.readmePath) {
      continue;
    }

    const readmePath = path.resolve(path.dirname(indexPath), entry.readmePath);
    const relativeReadme = normalizeRelativePath(path.relative(repoRoot, readmePath));

    if (!isWithin(routesRoot, readmePath)) {
      indexReadmeTargetsOutsideRoutes.push({
        route: entry.route,
        readme: relativeReadme,
        line: entry.line,
      });
      continue;
    }

    if (!(await fileExists(readmePath))) {
      indexReadmeTargetsMissing.push({
        route: entry.route,
        readme: relativeReadme,
        line: entry.line,
      });
      continue;
    }

    const readmeContent = await fs.readFile(readmePath, "utf8");

    if (!entry.isAliasOrRedirect && !entry.isGenericDynamicPattern && hasExactCurrentScopePlaceholder(readmeContent)) {
      canonicalReadmesWithScopePlaceholder.push({
        route: entry.route,
        readme: relativeReadme,
        line: entry.line,
      });
    }

    routeDocs.push({
      route: entry.route,
      readme: relativeReadme,
      packageKey: routeDocPackageKey(readmePath, routesRoot),
      isAlias: entry.isAliasOrRedirect,
      isGenericDynamicPattern: entry.isGenericDynamicPattern,
      documentedAccessModes: extractDocumentedAccessModes(
        readmeContent.split(/\r?\n/)
          .filter((line) => line.includes("**Accès runtime**:") || line.includes("**Statut**:"))
          .map((line) => line.slice(line.indexOf(":") + 1).trim())
          .join(" "),
      ),
      line: entry.line,
    });

    if (entry.isAliasOrRedirect || entry.isGenericDynamicPattern) {
      continue;
    }

    // Optional route companions are intentional. The canonical README is required
    // by the index/layout checks; any Markdown link to a retained companion is
    // validated by findBrokenCanonicalMarkdownLinks(). Do not require the
    // historical four-document template for each route package.

  }

  return {
    routeDocs,
    incompleteNuclei,
    canonicalReadmesWithScopePlaceholder,
    indexReadmeTargetsMissing,
    indexReadmeTargetsOutsideRoutes,
  };
}

export async function loadRoutePackages({ manifestDocKeys, routesRoot, repoRoot }) {
  const packages = [];
  const unexpectedFamilyDirectories = [];
  const familyEntries = await fs.readdir(routesRoot, { withFileTypes: true });

  for (const familyEntry of familyEntries) {
    if (!familyEntry.isDirectory()) {
      continue;
    }

    const family = familyEntry.name;
    const familyPath = path.join(routesRoot, family);
    if (!manifestDocKeys.has(family)) {
      unexpectedFamilyDirectories.push(
        normalizeRelativePath(path.relative(repoRoot, familyPath)),
      );
    }
    const childEntries = await fs.readdir(familyPath, { withFileTypes: true });

    for (const childEntry of childEntries) {
      if (!childEntry.isDirectory() || ALLOWED_FAMILY_DIRECTORIES.has(childEntry.name)) {
        continue;
      }

      const packagePath = path.join(familyPath, childEntry.name);
      // Git cannot version empty directories. Ignore filesystem-only remnants
      // while still checking any directory that contains a real artifact.
      const packageFilesOnDisk = await walkFiles(packagePath, () => true);
      if (packageFilesOnDisk.length === 0) {
        continue;
      }
      const packageFiles = await fs.readdir(packagePath, { withFileTypes: true });
      const canonicalReadmes = packageFiles
        .filter((entry) => entry.isFile() && entry.name.endsWith("-README.md"))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, "fr"));
      const legacyRedirect = canonicalReadmes.length === 1 &&
        /note de compatibilité\s+`?LEGACY\s*\/\s*REDIRECT`?/iu.test(
          await fs.readFile(path.join(packagePath, canonicalReadmes[0]), "utf8"),
        );

      packages.push({
        key: `${family}/${childEntry.name}`,
        family,
        name: childEntry.name,
        path: normalizeRelativePath(path.relative(repoRoot, packagePath)),
        canonicalReadmes,
        legacyRedirect,
      });
    }
  }

  return { packages, unexpectedFamilyDirectories };
}

function extractPageFamiliesDocKeys(content) {
  const docKeys = [];
  const taxonomy = content.split("## Routage structurant", 1)[0].split("## Taxonomie")[1] ?? "";

  for (const line of taxonomy.split(/\r?\n/)) {
    const columns = line.split("|").slice(1, -1).map((column) => column.trim());
    if (columns.length < 3) {
      continue;
    }

    const docKey = columns[0].match(/^`([^`]+)`$/)?.[1];
    const runtimeId = columns[1].match(/^`([^`]+)`$/)?.[1];
    if (docKey && runtimeId) {
      docKeys.push({ docKey, runtimeId });
    }
  }

  return docKeys;
}

export async function loadPageFamilyContract({ manifestPath, pageFamiliesDocPath }) {
  const [manifestContent, pageFamiliesContent] = await Promise.all([
    fs.readFile(manifestPath, "utf8"),
    fs.readFile(pageFamiliesDocPath, "utf8"),
  ]);
  const manifest = JSON.parse(manifestContent);
  const manifestEntries = Array.isArray(manifest) ? manifest : [];
  const manifestByRuntimeId = new Map(
    manifestEntries.map((entry) => [entry.runtimeId, entry]),
  );
  const manifestDocKeys = new Set(manifestEntries.map((entry) => entry.docKey));
  const documentedFamilies = extractPageFamiliesDocKeys(pageFamiliesContent);
  const documentedByRuntimeId = new Map(
    documentedFamilies.map((entry) => [entry.runtimeId, entry]),
  );
  const errors = [];

  if (!Array.isArray(manifest) || manifestEntries.length === 0) {
    errors.push("page-families.manifest.json doit être un tableau non vide");
  }

  if (manifestByRuntimeId.size !== manifestEntries.length) {
    errors.push("page-families.manifest.json contient des runtimeId dupliqués");
  }

  if (manifestDocKeys.size !== manifestEntries.length) {
    errors.push("page-families.manifest.json contient des docKey dupliqués");
  }

  const manifestEntriesWithoutFallback = manifestEntries.filter(
    (entry) => entry.runtimeId !== "secours",
  );

  if (documentedByRuntimeId.size !== manifestEntriesWithoutFallback.length) {
    errors.push(
      "PAGE_FAMILIES.md ne reprend pas exactement les familles documentaires du manifeste courant",
    );
  }

  for (const entry of manifestEntriesWithoutFallback) {
    const documented = documentedByRuntimeId.get(entry.runtimeId);
    if (!documented || documented.docKey !== entry.docKey) {
      errors.push(
        `PAGE_FAMILIES.md diverge du manifeste pour ${entry.runtimeId}`,
      );
    }
  }

  return { manifestByRuntimeId, manifestDocKeys, errors };
}

export async function loadRuntimePageFamilyResolver({ repoRoot, resolverPath }) {
  try {
    const { createJiti } = await import("jiti");
    const jiti = createJiti(repoRoot, {
      alias: { "@": path.join(repoRoot, "apps", "web", "src") },
    });
    const resolver = await jiti.import(resolverPath);
    if (typeof resolver.resolvePageFamily !== "function") {
      throw new Error("resolvePageFamily export introuvable");
    }
    return resolver.resolvePageFamily;
  } catch (error) {
    return {
      error:
        `Impossible de charger resolvePageFamily depuis ${normalizeRelativePath(
          path.relative(repoRoot, resolverPath),
        )}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
