import path from "node:path";

function slash(value) {
  return String(value ?? "").replaceAll("\\", "/");
}

function isAbsoluteSourcePath(value) {
  return path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
}

function relativeToRootIfContained(rawPath, repositoryRoot) {
  const raw = slash(rawPath);
  const root = path.resolve(repositoryRoot);

  if (path.win32.isAbsolute(raw) && path.win32.isAbsolute(slash(root))) {
    const relative = path.win32.relative(slash(root), raw);
    if (relative !== ".." && !relative.startsWith("..\\") && !path.win32.isAbsolute(relative)) return slash(relative);
  }

  if (path.posix.isAbsolute(raw)) {
    const relative = path.relative(root, raw);
    if (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) return slash(relative);
  }

  return null;
}

function absolutePathWithinSourceRoot(rawPath, sourceRoot) {
  const normalized = slash(rawPath);
  const marker = `/${sourceRoot}/`;
  const first = normalized.indexOf(marker);
  if (first < 0) return null;
  if (normalized.indexOf(marker, first + marker.length) >= 0) {
    throw new Error(`Coverage source path is ambiguous after normalization: ${rawPath}`);
  }
  return normalized.slice(first + 1);
}

export function normalizeCoverageSourcePath(rawPath, {
  repositoryRoot = process.cwd(),
  sourceRoot,
} = {}) {
  if (typeof sourceRoot !== "string" || !sourceRoot || sourceRoot.startsWith("/") || sourceRoot.includes("\\")) {
    throw new Error("Coverage source root must be a repository-relative POSIX path.");
  }
  const root = sourceRoot === "." ? "" : path.posix.normalize(sourceRoot);
  if (root === ".." || root.startsWith("../") || root.startsWith("/")) {
    throw new Error(`Coverage source root escapes the repository: ${sourceRoot}`);
  }

  const original = String(rawPath ?? "");
  if (!original.trim()) throw new Error("Coverage source path is empty.");
  const normalized = slash(original).replace(/^\.\//, "");
  let repositoryRelative;

  if (isAbsoluteSourcePath(normalized)) {
    repositoryRelative = relativeToRootIfContained(normalized, repositoryRoot);
    if (root && repositoryRelative !== null && repositoryRelative !== root && !repositoryRelative.startsWith(`${root}/`)) {
      repositoryRelative = absolutePathWithinSourceRoot(normalized, root) ?? repositoryRelative;
    }
    if (repositoryRelative === null && root) repositoryRelative = absolutePathWithinSourceRoot(normalized, root);
    if (repositoryRelative === null) {
      throw new Error(`Coverage source path is outside the repository or cannot be resolved: ${original}`);
    }
  } else if (root && (normalized === root || normalized.startsWith(`${root}/`))) {
    repositoryRelative = normalized;
  } else {
    repositoryRelative = root ? `${root}/${normalized}` : normalized;
  }

  const canonical = path.posix.normalize(repositoryRelative);
  if (!canonical || canonical === "." || canonical === ".." || canonical.startsWith("../") || canonical.startsWith("/")) {
    throw new Error(`Coverage source path escapes the repository: ${original}`);
  }
  if (root && !canonical.startsWith(`${root}/`)) {
    throw new Error(`Coverage source path escapes ${root}: ${original}`);
  }
  return canonical;
}

export function normalizeCoverageSummarySources(summary, options) {
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
    throw new Error("Coverage summary must be an object.");
  }
  const normalized = Object.create(null);
  const seen = new Map();
  for (const [source, value] of Object.entries(summary)) {
    if (source === "total") {
      normalized.total = value;
      continue;
    }
    const canonical = normalizeCoverageSourcePath(source, options);
    const previous = seen.get(canonical);
    if (previous !== undefined) {
      throw new Error(`Coverage summary paths collide after normalization: ${previous} and ${source} -> ${canonical}`);
    }
    seen.set(canonical, source);
    normalized[canonical] = value;
  }
  return normalized;
}
