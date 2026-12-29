function normalizePath(value) {
  return String(value).replaceAll("\\", "/").replace(/^\.\//, "");
}

function advisoryIdFromDetail(detail) {
  if (!detail || typeof detail !== "object") return null;
  const candidates = [detail.url, detail.advisory, detail.id, detail.source];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const match = candidate.match(/((?:GHSA|CVE)-[A-Za-z0-9-]+)/i);
    if (match) return match[1].toUpperCase();
  }
  return null;
}

function auditDetails(vulnerability) {
  const details = Array.isArray(vulnerability?.via)
    ? vulnerability.via.filter((entry) => entry && typeof entry === "object")
    : [];
  return details.length > 0 ? details : [null];
}

function resolveLockfilePackage(nodePath, packages) {
  let currentPath = normalizePath(nodePath);
  for (let depth = 0; depth < 4; depth += 1) {
    const entry = packages[currentPath];
    if (!entry || entry.link !== true || typeof entry.resolved !== "string") {
      return {
        path: currentPath,
        version: entry?.version ?? null,
      };
    }
    currentPath = normalizePath(entry.resolved);
  }
  return { path: currentPath, version: packages[currentPath]?.version ?? null };
}

function findingNodes(packageKey, vulnerability) {
  if (Array.isArray(vulnerability?.nodes) && vulnerability.nodes.length > 0) {
    return vulnerability.nodes;
  }
  return [`node_modules/${packageKey}`];
}

function dependencyNames(packageEntry) {
  return new Set([
    ...Object.keys(packageEntry?.dependencies ?? {}),
    ...Object.keys(packageEntry?.optionalDependencies ?? {}),
    ...Object.keys(packageEntry?.peerDependencies ?? {}),
  ]);
}

function rootAdvisoryPaths(packageKey, vulnerability, vulnerabilities, seen = new Set()) {
  if (seen.has(packageKey)) return [];
  const nextSeen = new Set(seen).add(packageKey);
  const paths = [];

  for (const detail of auditDetails(vulnerability)) {
    const advisory = advisoryIdFromDetail(detail);
    if (advisory) paths.push({ advisory, path: [packageKey] });
  }

  for (const dependencyName of (vulnerability?.via ?? []).filter((entry) => typeof entry === "string")) {
    const dependency = vulnerabilities[dependencyName];
    if (!dependency) continue;
    for (const childPath of rootAdvisoryPaths(dependencyName, dependency, vulnerabilities, nextSeen)) {
      paths.push({ advisory: childPath.advisory, path: [packageKey, ...childPath.path] });
    }
  }

  const unique = new Map();
  for (const advisoryPath of paths) {
    unique.set(`${advisoryPath.advisory}|${advisoryPath.path.join("|")}`, advisoryPath);
  }
  return [...unique.values()];
}

function resolveInstalledDependencyPath(parentPath, dependencyName, packages) {
  let currentPath = normalizePath(parentPath);
  while (true) {
    const candidate = currentPath
      ? `${currentPath}/node_modules/${dependencyName}`
      : `node_modules/${dependencyName}`;
    if (packages[candidate]) return candidate;

    if (!currentPath) return null;

    const nestedMarker = currentPath.lastIndexOf("/node_modules/");
    if (nestedMarker >= 0) {
      currentPath = currentPath.slice(0, nestedMarker);
      continue;
    }
    if (currentPath.startsWith("node_modules/")) {
      currentPath = "";
      continue;
    }

    const parentMarker = currentPath.lastIndexOf("/");
    currentPath = parentMarker >= 0 ? currentPath.slice(0, parentMarker) : "";
  }
}

function packageNameFromLockfilePath(packagePath) {
  const normalized = normalizePath(packagePath);
  const marker = normalized.lastIndexOf("/node_modules/");
  if (marker >= 0) return normalized.slice(marker + "/node_modules/".length);
  if (normalized.startsWith("node_modules/")) return normalized.slice("node_modules/".length);
  return normalized.split("/").at(-1) ?? normalized;
}

function lockfilePackageLabel(packagePath, packages) {
  const resolved = resolveLockfilePackage(packagePath, packages);
  const entry = packages[resolved.path] ?? packages[packagePath] ?? {};
  const name = entry.name ?? packageNameFromLockfilePath(resolved.path);
  return resolved.version ? `${name}@${resolved.version}` : name;
}

function directParentPackages(nodePath, packages) {
  const resolvedTarget = resolveLockfilePackage(nodePath, packages).path;
  const parentPackages = new Set();
  for (const [parentPath, packageEntry] of Object.entries(packages)) {
    for (const dependencyName of dependencyNames(packageEntry)) {
      const installedPath = resolveInstalledDependencyPath(parentPath, dependencyName, packages);
      if (!installedPath) continue;
      const resolvedDependency = resolveLockfilePackage(installedPath, packages).path;
      if (resolvedDependency === resolvedTarget) {
        parentPackages.add(lockfilePackageLabel(parentPath, packages));
      }
    }
  }
  return [...parentPackages].sort((left, right) => left.localeCompare(right, "en"));
}

function traversedDependencyNames(packageEntry) {
  return new Set([
    ...Object.keys(packageEntry?.dependencies ?? {}),
    ...Object.keys(packageEntry?.optionalDependencies ?? {}),
  ]);
}

function collectReachablePackages(packages, roots) {
  const reachable = new Set();
  const pending = [...roots];

  while (pending.length > 0) {
    const { parentPath, dependencyName } = pending.shift();
    const installedPath = resolveInstalledDependencyPath(parentPath, dependencyName, packages);
    if (!installedPath) continue;

    const resolvedPath = resolveLockfilePackage(installedPath, packages).path;
    if (reachable.has(resolvedPath)) continue;
    reachable.add(resolvedPath);

    const packageEntry = packages[resolvedPath];
    for (const childDependencyName of traversedDependencyNames(packageEntry)) {
      pending.push({ parentPath: resolvedPath, dependencyName: childDependencyName });
    }
  }

  return reachable;
}

function dependencyRoots(packages, packagePath, fieldName) {
  const packageEntry = packages[packagePath] ?? {};
  return Object.keys(packageEntry[fieldName] ?? {}).map((dependencyName) => ({
    parentPath: packagePath,
    dependencyName,
  }));
}

function buildReachability(packages) {
  const runtime = {
    web: collectReachablePackages(packages, [
      ...dependencyRoots(packages, "apps/web", "dependencies"),
      ...dependencyRoots(packages, "apps/web", "optionalDependencies"),
    ]),
    mobile: collectReachablePackages(packages, [
      ...dependencyRoots(packages, "apps/mobile", "dependencies"),
      ...dependencyRoots(packages, "apps/mobile", "optionalDependencies"),
    ]),
  };
  const developmentRoots = [
    ...dependencyRoots(packages, "", "devDependencies"),
    ...dependencyRoots(packages, "apps/web", "devDependencies"),
    ...dependencyRoots(packages, "apps/mobile", "devDependencies"),
  ];

  return {
    ...runtime,
    dev: collectReachablePackages(packages, developmentRoots),
  };
}

function runtimeScopeForFinding({ path: packagePath, packages, reachability: providedReachability }) {
  const reachability = providedReachability ?? buildReachability(packages);
  const scopes = [];
  if (reachability.web.has(packagePath)) scopes.push("WEB_RUNTIME");
  if (reachability.mobile.has(packagePath)) scopes.push("MOBILE_RUNTIME");
  if (scopes.length > 0) return scopes.join(" + ");
  if (reachability.dev.has(packagePath)) return "DEV_BUILD_ONLY";
  return "UNCLASSIFIED";
}

function mitigationStatusForFinding(finding, registry) {
  if (registry.explicitMitigations.some((mitigation) => mitigationMatches(finding, mitigation))) {
    return "MITIGATED_EXACT";
  }
  if (registry.explicitNotApplicable.some((entry) => mitigationMatches(finding, entry))) {
    return "NOT_APPLICABLE_EXACT";
  }
  if (finding.rootAdvisories.some((advisory) => Object.hasOwn(registry.blockedUpstreamAdvisories, advisory))) {
    return "BLOCKED_BY_UPSTREAM";
  }
  return "UNMITIGATED";
}

function exactMitigationCoversPackage(packageKey, vulnerability, vulnerabilities, packages, registry, seen = new Set()) {
  if (seen.has(packageKey)) return false;
  const nextSeen = new Set(seen).add(packageKey);
  const details = auditDetails(vulnerability);
  if (details.some((detail) => detail && findingNodes(packageKey, vulnerability).some((node) => {
    const resolved = resolveLockfilePackage(node, packages);
    return registry.exactAdvisoryExceptions.some((mitigation) => mitigationMatches({
      advisory: advisoryIdFromDetail(detail),
      packageName: vulnerability.name ?? packageKey,
      version: resolved.version,
      path: resolved.path,
    }, mitigation));
  }))) {
    return true;
  }

  const via = vulnerability?.via;
  if (!Array.isArray(via) || via.length === 0 || via.some((entry) => typeof entry !== "string")) {
    return false;
  }
  return via.every((dependencyName) => {
    const dependency = vulnerabilities[dependencyName];
    return dependency && exactMitigationCoversPackage(
      dependencyName,
      dependency,
      vulnerabilities,
      packages,
      registry,
      nextSeen,
    );
  });
}

export function extractAuditFindings(auditReport, lockfile = {}, registry) {
  const vulnerabilities = auditReport?.vulnerabilities;
  if (!vulnerabilities || typeof vulnerabilities !== "object") return [];
  const packages = lockfile?.packages && typeof lockfile.packages === "object"
    ? lockfile.packages
    : {};
  const reachability = buildReachability(packages);
  const findings = Object.entries(vulnerabilities).flatMap(([packageKey, vulnerability]) => vulnerabilityFindings({
    packageKey,
    vulnerability,
    vulnerabilities,
    packages,
    reachability,
    registry,
  }));
  return uniqueFindings(findings);
}

function vulnerabilityFindings({ packageKey, vulnerability, vulnerabilities, packages, reachability, registry }) {
  const details = auditDetails(vulnerability);
  if (details.length === 1 && details[0] === null
    && exactMitigationCoversPackage(packageKey, vulnerability, vulnerabilities, packages, registry)) return [];
  const rootPaths = rootAdvisoryPaths(packageKey, vulnerability, vulnerabilities);
  const rootAdvisories = [...new Set(rootPaths.map((rootPath) => rootPath.advisory))];
  const findingContext = { rootAdvisories, rootPaths, packages, reachability };
  return findingNodes(packageKey, vulnerability).flatMap((node) => {
    const resolved = resolveLockfilePackage(node, packages);
    const context = {
      rootAdvisories: findingContext.rootAdvisories,
      rootPaths: findingContext.rootPaths,
      parentPackages: directParentPackages(node, packages),
      runtimeScope: runtimeScopeForFinding({ path: resolved.path, packages, reachability: findingContext.reachability }),
    };
    return details.map((detail) => createVulnerabilityFinding({ detail, packageKey, vulnerability, resolved, context, registry }));
  });
}

function createVulnerabilityFinding({ detail, packageKey, vulnerability, resolved, context, registry }) {
  const finding = {
    advisory: advisoryIdFromDetail(detail),
    packageName: vulnerability.name ?? packageKey,
    version: resolved.version,
    path: resolved.path,
    severity: String(detail?.severity ?? vulnerability.severity ?? "unknown").toLowerCase(),
    title: detail?.title ?? `npm audit finding for ${packageKey}`,
    url: detail?.url ?? null,
    source: detail?.source ?? null,
    ...context,
  };
  finding.mitigationStatus = mitigationStatusForFinding(finding, registry);
  return finding;
}

function uniqueFindings(findings) {
  const unique = new Map();
  for (const finding of findings) {
    const key = [finding.advisory ?? "UNKNOWN", finding.packageName, finding.version ?? "UNKNOWN", finding.path].join("|");
    unique.set(key, finding);
  }
  return [...unique.values()];
}

export function mitigationMatches(finding, mitigation) {
  if (!finding || !mitigation || typeof finding.advisory !== "string") return false;
  const advisoryMatches = finding.advisory.toUpperCase() === mitigation.advisory.toUpperCase();
  if (!advisoryMatches) return false;
  return finding.packageName === mitigation.packageName
    && finding.version === mitigation.version
    && finding.path === mitigation.path;
}
