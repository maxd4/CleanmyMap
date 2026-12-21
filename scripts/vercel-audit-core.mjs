import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appRoot = path.join(repoRoot, "apps", "web", "src");
const appRelativeRoot = "apps/web/src";

const scanRoots = [
  path.join(appRoot, "app"),
  path.join(appRoot, "components"),
  path.join(appRoot, "lib"),
];

const fileExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const ignoredDirs = new Set([".git", "node_modules", ".next", "dist", "build", "coverage"]);
const dynamicImportPattern = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const dynamicTriggerPatterns = {
  auth: /\bauth\s*\(/,
  cookies: /\bcookies\s*\(/,
  headers: /\bheaders\s*\(/,
};
const externalFetchPattern = /fetch\s*\([^\n]*['"]https?:\/\//;

const JUSTIFICATION_KEYWORDS = [
  "justification",
  "pourquoi",
  "vercel",
  "polling",
  "cache",
  "dynamique",
  "revalidate",
  "no-store",
];

const HEAVY_IMPORT_PACKAGES = [
  "leaflet",
  "leaflet-draw",
  "react-leaflet",
  "react-leaflet-cluster",
  "framer-motion",
  "recharts",
  "xlsx",
  "html-to-image",
  "gsap",
  "swiper",
  "react-big-calendar",
  "canvas-confetti",
  "qrcode.react",
  "three",
  "pdf-lib",
  "jspdf",
  "html2canvas",
  "monaco-editor",
  "@tiptap",
  "@react-pdf/renderer",
];

export function toRepoRelative(filePath) {
  return path.relative(repoRoot, filePath).split(path.sep).join("/");
}

function walk(dir, output) {
  if (!fs.existsSync(dir)) {
    return;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (ignoredDirs.has(entry.name)) {
        continue;
      }
      walk(fullPath, output);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    if (/\.(test|spec)\./.test(entry.name)) {
      continue;
    }

    if (!fileExtensions.has(path.extname(entry.name))) {
      continue;
    }

    output.push(fullPath);
  }
}

export function collectVercelFiles(roots = scanRoots) {
  const files = [];
  for (const root of roots) {
    walk(root, files);
  }
  return files;
}

function buildFileIndex(view = null) {
  if (view) {
    const files = view.listFiles(appRelativeRoot)
      .filter((filePath) => fileExtensions.has(path.extname(filePath)))
      .filter((filePath) => !/(?:^|\/)(?:\.git|node_modules|\.next|dist|build|coverage)(?:\/|$)/.test(filePath))
      .filter((filePath) => !/(?:\.test|\.spec)\./.test(path.posix.basename(filePath)));
    return { files, filesByRelPath: new Map(files.map((filePath) => [filePath, filePath])) };
  }

  const files = collectVercelFiles();
  const filesByRelPath = new Map();

  for (const filePath of files) {
    filesByRelPath.set(toRepoRelative(filePath), filePath);
  }

  return { files, filesByRelPath };
}

function isApiRoute(relPath) {
  return /\/app\/api\/.*\/route\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(relPath);
}

function isPageFile(relPath) {
  return /\/app(?:\/.*)?\/page\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(relPath);
}

function normalizeLineContent(line) {
  return line.trim().replace(/^\/\//, "").replace(/^\*/, "").trim();
}

function hasJustificationComment(content, markerRegex) {
  const lines = content.split(/\r?\n/);
  const safeMarkerRegex = new RegExp(markerRegex.source, markerRegex.flags.replace("g", ""));

  for (let index = 0; index < lines.length; index += 1) {
    if (!safeMarkerRegex.test(lines[index])) {
      continue;
    }

    const start = Math.max(0, index - 3);
    for (let cursor = index - 1; cursor >= start; cursor -= 1) {
      const line = lines[cursor].trim();
      if (!line) {
        continue;
      }

      if (!line.startsWith("//") && !line.startsWith("/*") && !line.startsWith("*")) {
        continue;
      }

      const normalized = normalizeLineContent(line).toLowerCase();
      if (JUSTIFICATION_KEYWORDS.some((keyword) => normalized.includes(keyword))) {
        return true;
      }
    }
  }

  return false;
}

function isLocalImportSpecifier(specifier) {
  return specifier.startsWith(".") || specifier.startsWith("@/");
}

function resolveLocalImport(filePath, specifier, filesByRelPath, view = null) {
  if (!isLocalImportSpecifier(specifier)) {
    return null;
  }

  const candidateBase = view
    ? (specifier.startsWith("@/")
      ? path.posix.join(appRelativeRoot, specifier.slice(2))
      : path.posix.normalize(path.posix.join(path.posix.dirname(filePath), specifier)))
    : (specifier.startsWith("@/")
      ? path.join(appRoot, specifier.slice(2))
      : path.resolve(path.dirname(filePath), specifier));

  const candidates = [candidateBase];

  if (!path.extname(candidateBase)) {
    for (const extension of [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]) {
      candidates.push(`${candidateBase}${extension}`);
    }

    for (const extension of [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]) {
      candidates.push(path.join(candidateBase, `index${extension}`));
    }
  }

  for (const candidate of candidates) {
      const relPath = view ? candidate : toRepoRelative(candidate);
    if (filesByRelPath.has(relPath)) {
      return filesByRelPath.get(relPath);
    }
  }

  return null;
}

function isHorizontalWhitespace(character) {
  return character === " " || character === "\t";
}

function findFromSpecifier(body) {
  let cursor = 0;
  while (cursor < body.length) {
    while (cursor < body.length && isHorizontalWhitespace(body[cursor])) cursor += 1;
    const tokenStart = cursor;
    while (cursor < body.length && !isHorizontalWhitespace(body[cursor])) cursor += 1;
    if (body.slice(tokenStart, cursor) !== "from") continue;
    while (cursor < body.length && isHorizontalWhitespace(body[cursor])) cursor += 1;
    const quote = body[cursor];
    if (quote !== "'" && quote !== '"') continue;
    const end = body.indexOf(quote, cursor + 1);
    return end < 0 ? null : body.slice(cursor + 1, end);
  }
  return null;
}

function collectLocalDependencies(filePath, content, filesByRelPath, view = null) {
  const dependencies = new Set();

  for (const line of String(content).split(/\r?\n/)) {
    const trimmed = line.trim();
    for (const keyword of ["import", "export"]) {
      const separator = trimmed[keyword.length];
      if (!trimmed.startsWith(keyword) || (separator !== " " && separator !== "\t")) continue;
      const body = trimmed.slice(keyword.length).trimStart();
      if (body === "type" || body.startsWith("type ") || body.startsWith("type\t")) continue;
      const specifier = findFromSpecifier(body);
      if (!specifier) continue;
      const resolved = resolveLocalImport(filePath, specifier, filesByRelPath, view);
      if (resolved) dependencies.add(resolved);
    }
  }

  dynamicImportPattern.lastIndex = 0;
  for (const match of content.matchAll(dynamicImportPattern)) {
    const resolved = resolveLocalImport(filePath, match[1], filesByRelPath, view);
    if (resolved) dependencies.add(resolved);
  }
  return Array.from(dependencies);
}

function collectDirectSignals(content) {
  const signals = new Set();

  for (const [signal, pattern] of Object.entries(dynamicTriggerPatterns)) {
    if (pattern.test(content)) {
      signals.add(signal);
    }
  }

  return Array.from(signals);
}

function extractHeavyImports(content) {
  const findings = [];
  for (const packageName of HEAVY_IMPORT_PACKAGES) {
    const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const importRegex = new RegExp(
      String.raw`(?:from\s+['"]${escaped}['"]|import\s*\(\s*['"]${escaped}['"]\s*\))`,
      "m",
    );
    if (importRegex.test(content)) {
      findings.push(packageName);
    }
  }
  return findings;
}

function isPollingFile(content) {
  const hasTimer = /(?:setInterval|refetchInterval)\s*\(/.test(content);
  const hasFetch = /\bfetch\s*\(/.test(content);
  return hasTimer && hasFetch;
}

/**
 * @typedef {ReturnType<import("./checks/repository-view.mjs").createFilesystemRepositoryView>} RepositoryView
 */

function analyzeFile(
  filePath,
  snapshot,
  filesByRelPath,
  dependencyGraph,
  runtimeSignalsByFile,
  pageSignalsByFile,
  view = null,
) {
  const relPath = view ? filePath : toRepoRelative(filePath);
  const content = view ? view.readText(relPath) : fs.readFileSync(filePath, "utf8");
  dependencyGraph.set(filePath, collectLocalDependencies(filePath, content, filesByRelPath, view));
  runtimeSignalsByFile.set(filePath, new Set(collectDirectSignals(content)));

  if (isApiRoute(relPath)) {
    snapshot.apiRoutes.push(relPath);
  }

  const pageSignals = [];
  if (/export const dynamic\s*=\s*["']force-dynamic["']/.test(content)) {
    pageSignals.push("force-dynamic");
    snapshot.forceDynamicPages.push(relPath);
  }
  if (/export const revalidate\s*=\s*0\b/.test(content)) {
    pageSignals.push("revalidate=0");
    snapshot.revalidateZeroPages.push(relPath);
  }
  for (const signal of collectDirectSignals(content)) {
    pageSignals.push(signal);
  }

  if (isPageFile(relPath) && pageSignals.length > 0) {
    pageSignalsByFile.set(filePath, new Set(pageSignals));
  }

  if (isApiRoute(relPath) && /no-store/.test(content)) {
    snapshot.noStoreRoutes.push(relPath);
  }

  if (/\bcookies\s*\(/.test(content)) {
    snapshot.cookiesFiles.push(relPath);
  }

  if (/\bheaders\s*\(/.test(content)) {
    snapshot.headersFiles.push(relPath);
  }

  if (/\bauth\s*\(/.test(content)) {
    snapshot.authFiles.push(relPath);
  }

  const heavyImports = extractHeavyImports(content);
  if (heavyImports.length > 0) {
    for (const packageName of heavyImports) {
      snapshot.heavyImports.push({ path: relPath, packageName });
    }
  }

  if (isPollingFile(content)) {
    snapshot.pollingFiles.push(relPath);
  }

  if (externalFetchPattern.test(content)) {
    snapshot.externalFetches.push(relPath);
  }
}

/** @param {{ view?: RepositoryView | null }} [options] */
export function scanVercelSurface({ view = null } = {}) {
  const snapshot = {
    apiRoutes: [],
    dynamicPages: [],
    forceDynamicPages: [],
    revalidateZeroPages: [],
    noStoreRoutes: [],
    cookiesFiles: [],
    headersFiles: [],
    authFiles: [],
    heavyImports: [],
    pollingFiles: [],
    externalFetches: [],
  };

  const { files, filesByRelPath } = buildFileIndex(view);
  const dependencyGraph = new Map();
  const runtimeSignalsByFile = new Map();
  const pageSignalsByFile = new Map();

  for (const filePath of files) {
    analyzeFile(
      filePath,
      snapshot,
      filesByRelPath,
      dependencyGraph,
      runtimeSignalsByFile,
      pageSignalsByFile,
      view,
    );
  }

  const aggregatedSignalsCache = new Map();
  const visiting = new Set();

  function collectAggregatedSignals(filePath) {
    if (aggregatedSignalsCache.has(filePath)) {
      return aggregatedSignalsCache.get(filePath);
    }

    if (visiting.has(filePath)) {
      return new Set();
    }

    visiting.add(filePath);
    const aggregated = new Set(runtimeSignalsByFile.get(filePath) ?? []);
    const dependencies = dependencyGraph.get(filePath) ?? [];

    for (const dependency of dependencies) {
      for (const signal of collectAggregatedSignals(dependency)) {
        aggregated.add(signal);
      }
    }

    visiting.delete(filePath);
    aggregatedSignalsCache.set(filePath, aggregated);
    return aggregated;
  }

  for (const filePath of files) {
    const relPath = view ? filePath : toRepoRelative(filePath);
    if (!isPageFile(relPath)) {
      continue;
    }

    const aggregatedSignals = new Set(pageSignalsByFile.get(filePath) ?? []);
    for (const signal of collectAggregatedSignals(filePath)) {
      aggregatedSignals.add(signal);
    }

    if (aggregatedSignals.size > 0) {
      snapshot.dynamicPages.push({
        path: relPath,
        signals: Array.from(aggregatedSignals).sort((left, right) => left.localeCompare(right)),
      });
    }
  }

  const sortStrings = (values) => values.sort((left, right) => left.localeCompare(right));

  return {
    apiRoutes: sortStrings(snapshot.apiRoutes),
    dynamicPages: snapshot.dynamicPages.sort((left, right) => left.path.localeCompare(right.path)),
    forceDynamicPages: sortStrings(snapshot.forceDynamicPages),
    revalidateZeroPages: sortStrings(snapshot.revalidateZeroPages),
    noStoreRoutes: sortStrings(snapshot.noStoreRoutes),
    cookiesFiles: sortStrings(snapshot.cookiesFiles),
    headersFiles: sortStrings(snapshot.headersFiles),
    authFiles: sortStrings(snapshot.authFiles),
    heavyImports: snapshot.heavyImports.sort((left, right) => {
      const byPath = left.path.localeCompare(right.path);
      return byPath !== 0 ? byPath : left.packageName.localeCompare(right.packageName);
    }),
    pollingFiles: sortStrings(snapshot.pollingFiles),
    externalFetches: sortStrings(snapshot.externalFetches),
  };
}

export function hasNearbyJustificationComment(filePath, markerRegex, { view = null } = {}) {
  const content = view ? view.readText(filePath) : fs.readFileSync(filePath, "utf8");
  return hasJustificationComment(content, markerRegex);
}

export function formatHeavyImportLabel(entry) {
  return `${entry.path} :: ${entry.packageName}`;
}

export function formatDynamicPageLabel(entry) {
  return `${entry.path} [${entry.signals.join(", ")}]`;
}

export function printList(title, values) {
  console.log(`${title}: ${values.length}`);
  for (const value of values) {
    console.log(`  - ${value}`);
  }
}
