import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { reserveArtifactFamily } from "./ci/candidate-lifecycle.mjs";
import { readFileNoFollow, resolvePathWithinRoot } from "./ci/safe-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const receiptPath = path.join(root, "apps/web/src/lib/environmental-impact-estimator/ecologits-reception.json");
const vectorsPath = path.join(root, "apps/web/src/lib/environmental-impact-estimator/ecologits-test-vectors.ts");
const releaseApi = "https://api.github.com/repos/mlco2/ecologits.js/releases/latest";
const pythonApi = "https://pypi.org/pypi/ecologits/json";

export async function readReceipt(filePath = receiptPath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

export function validateSourceUrl(value) {
  const url = new URL(value);
  const origins = new Set(["https://raw.githubusercontent.com", "https://registry.npmjs.org", "https://api.github.com"]);
  if (url.username || url.password || (!origins.has(url.origin) && url.href !== pythonApi)) {
    throw new Error("Untrusted EcoLogits source URL");
  }
  return url.href;
}

export function resolveOutputPath(relativePath, outputRoot = root) {
  return resolvePathWithinRoot(outputRoot, relativePath, { label: "EcoLogits output" });
}

export function verifyApprovedUpdate(approved, expected) {
  if (!approved || typeof approved !== "object" || !isDeepStrictEqual(approved, expected)) {
    throw new Error("Reviewed EcoLogits bundle does not match the verified release");
  }
}

async function writeOutput(relativePath, contents) {
  const destination = resolveOutputPath(relativePath);
  const temporary = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, contents, { flag: "wx" });
    await fs.rename(temporary, destination);
  } finally { await fs.rm(temporary, { force: true }); }
}

async function json(url) {
  const response = await fetch(validateSourceUrl(url), { redirect: "error", headers: { accept: "application/json", "user-agent": "CleanMyMap-EcoLogits-watch" } });
  if (!response.ok) throw new Error(`GET ${url} failed with HTTP ${response.status}`);
  return response.json();
}

export function versionFromTag(tag) {
  const match = /^ecologits-v(\d+\.\d+\.\d+)$/.exec(tag ?? "");
  return match?.[1] ?? null;
}

function compareVersions(left, right) {
  const parse = (version) => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "");
    if (!match) throw new Error(`Invalid stable version: ${version}`);
    return match.slice(1).map(Number);
  };
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

export function classifyMaintenanceState({ installed, locked, runtimeInstalled, receiptVersion, npmLatestStable,
  githubLatestJsReleaseVersion, requestedNpmVersionInstallable, pythonIntegrated, pythonLatestPublished }) {
  const installedVsLock = installed !== locked || (runtimeInstalled !== null && runtimeInstalled !== locked);
  const receiptVsInstalled = receiptVersion !== installed;
  const githubReleaseUnavailableOnNpm = requestedNpmVersionInstallable === null
    || requestedNpmVersionInstallable !== githubLatestJsReleaseVersion;
  const state = {
    javascriptUpdateAvailable: installed !== null && compareVersions(npmLatestStable, installed) > 0,
    pythonReferenceNewer: compareVersions(pythonLatestPublished, pythonIntegrated) > 0,
    githubReleaseUnavailableOnNpm,
    localVersionsDiverge: installedVsLock || receiptVsInstalled,
    versionDivergence: { installedVsLock, receiptVsInstalled },
  };
  return { ...state, attentionRequired: Object.values(state).some((value) => value === true) };
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  return value;
}

function parsePythonFactors(source) {
  return Object.fromEntries([...source.matchAll(/^([A-Z][A-Z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gim)].map((match) => [match[1], Number(match[2])]));
}

export function isUnavailableNpmVersion(error) {
  return /HTTP 404/.test(error instanceof Error ? error.message : String(error));
}

export function resolveInstalledPackageVersion({ receiptVersion, lockVersion, runtimeVersion }) {
  return {
    effective: runtimeVersion ?? lockVersion ?? null,
    receiptMatches: receiptVersion === (runtimeVersion ?? lockVersion ?? null),
    runtimeMatchesLock: (runtimeVersion ?? null) === null || (lockVersion ?? null) === null || runtimeVersion === lockVersion,
  };
}

export function compareModels(before, after) {
  const index = (data) => new Map((data.models ?? []).map((model) => [`${model.provider}/${model.name}`, JSON.stringify(stable(model))]));
  const oldModels = index(before);
  const newModels = index(after);
  const changedFields = [];
  for (const key of newModels.keys()) {
    if (!oldModels.has(key) || oldModels.get(key) === newModels.get(key)) continue;
    const oldModel = JSON.parse(oldModels.get(key));
    const newModel = JSON.parse(newModels.get(key));
    for (const field of ["architecture", "warnings", "deployment", "sources"]) {
      if (JSON.stringify(stable(oldModel[field])) !== JSON.stringify(stable(newModel[field]))) changedFields.push({ model: key, field });
    }
  }
  return {
    added: [...newModels.keys()].filter((key) => !oldModels.has(key)).sort(),
    removed: [...oldModels.keys()].filter((key) => !newModels.has(key)).sort(),
    modified: [...newModels.keys()].filter((key) => oldModels.has(key) && newModels.get(key) !== oldModels.get(key)).sort(),
    changedFields,
    aliasesBefore: before.aliases?.length ?? 0,
    aliasesAfter: after.aliases?.length ?? 0,
  };
}

export function compareNamedRecords(beforeData, afterData, collectionKey) {
  const index = (data) => new Map((data[collectionKey] ?? []).map((record) => [record.name, record]));
  const oldRecords = index(beforeData);
  const newRecords = index(afterData);
  return {
    added: [...newRecords.keys()].filter((name) => !oldRecords.has(name)).sort(),
    removed: [...oldRecords.keys()].filter((name) => !newRecords.has(name)).sort(),
    modified: [...newRecords.keys()].filter((name) => oldRecords.has(name) && JSON.stringify(stable(oldRecords.get(name))) !== JSON.stringify(stable(newRecords.get(name)))).sort()
      .map((name) => ({ name, before: oldRecords.get(name), after: newRecords.get(name) })),
  };
}

export async function check(targetVersion) {
  const receipt = await readReceipt();
  const [npmLatestText, release, python] = await Promise.all([
    jsonText(`https://registry.npmjs.org/${encodeURIComponent(receipt.packageName)}/latest`),
    json(releaseApi), json(pythonApi),
  ]);
  const packageLock = JSON.parse(await fs.readFile(path.join(root, "package-lock.json"), "utf8"));
  const lockVersion = packageLock.packages?.[`node_modules/${receipt.packageName}`]?.version ?? null;
  const runtimePackage = await fs.readFile(path.join(root, "node_modules", receipt.packageName, "package.json"), "utf8").then(JSON.parse).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  const installedVersions = resolveInstalledPackageVersion({ receiptVersion: receipt.packageVersion, lockVersion, runtimeVersion: runtimePackage?.version ?? null });
  const version = targetVersion ?? versionFromTag(release.tag_name);
  if (!version) throw new Error(`Latest GitHub release tag is not a stable semantic version: ${release.tag_name}`);
  const [npmTargetText, manifest, vectors] = await Promise.all([
    jsonText(`https://registry.npmjs.org/${encodeURIComponent(receipt.packageName)}/${version}`).catch((error) => {
      if (isUnavailableNpmVersion(error)) return null;
      throw error;
    }),
    json(`https://raw.githubusercontent.com/mlco2/ecologits.js/ecologits-v${version}/spec/manifest.json`),
    json(`https://raw.githubusercontent.com/mlco2/ecologits.js/ecologits-v${version}/spec/vectors/estimator.json`),
  ]);
  const targetNpmInfo = npmTargetText ? JSON.parse(npmTargetText) : null;
  const [currentModels, priorModels, currentFactorSource, priorFactorSource, currentMixes, priorMixes] = await Promise.all([
    json(`https://raw.githubusercontent.com/mlco2/ecologits/${manifest.reference.version}/ecologits/data/models.json`),
    json(`https://raw.githubusercontent.com/mlco2/ecologits/${receipt.pythonVersion}/ecologits/data/models.json`),
    jsonText(`https://raw.githubusercontent.com/mlco2/ecologits/${manifest.reference.version}/ecologits/impacts/llm.py`),
    jsonText(`https://raw.githubusercontent.com/mlco2/ecologits/${receipt.pythonVersion}/ecologits/impacts/llm.py`),
    json(`https://raw.githubusercontent.com/mlco2/ecologits/${manifest.reference.version}/ecologits/data/electricity_mixes.json`),
    json(`https://raw.githubusercontent.com/mlco2/ecologits/${receipt.pythonVersion}/ecologits/data/electricity_mixes.json`),
  ]);
  const nextFactors = parsePythonFactors(currentFactorSource);
  const priorFactors = parsePythonFactors(priorFactorSource);
  const factorChanges = Object.keys({ ...priorFactors, ...nextFactors }).sort().flatMap((key) => priorFactors[key] === nextFactors[key] ? [] : [{ name: key, before: priorFactors[key] ?? null, after: nextFactors[key] ?? null }]);
  const electricityMixChanges = compareNamedRecords(priorMixes, currentMixes, "electricity_mixes");
  const latestReleaseVersion = versionFromTag(release.tag_name);
  const npmLatest = JSON.parse(npmLatestText).version;
  const npmTarget = targetNpmInfo?.version ?? null;
  const priorVectors = await json(`https://raw.githubusercontent.com/mlco2/ecologits.js/ecologits-v${receipt.packageVersion}/spec/vectors/estimator.json`);
  const scalarVectorMap = (source) => new Map(source.cases.filter((entry) => typeof entry.expected?.energy?.value === "number").map((entry) => [entry.name, JSON.stringify(stable(entry.expected))]));
  const oldVectorMap = scalarVectorMap(priorVectors);
  const newVectorMap = scalarVectorMap(vectors);
  const sharedVectors = [...oldVectorMap.keys()].filter((name) => newVectorMap.has(name));
  const changedVectors = sharedVectors.filter((name) => oldVectorMap.get(name) !== newVectorMap.get(name));
  const report = {
    installed: installedVersions.effective,
    locked: lockVersion,
    runtimeInstalled: runtimePackage?.version ?? null,
    receiptVersion: receipt.packageVersion,
    npmLatestStable: npmLatest,
    requestedNpmVersionInstallable: npmTarget,
    githubLatestJsRelease: { tag: release.tag_name, version: latestReleaseVersion, publishedAt: release.published_at },
    python: { integrated: manifest.reference.version, latestPublished: python.info.version },
    maintenance: classifyMaintenanceState({
      installed: installedVersions.effective,
      locked: lockVersion,
      runtimeInstalled: runtimePackage?.version ?? null,
      receiptVersion: receipt.packageVersion,
      npmLatestStable: npmLatest,
      githubLatestJsReleaseVersion: latestReleaseVersion,
      requestedNpmVersionInstallable: npmTarget,
      pythonIntegrated: manifest.reference.version,
      pythonLatestPublished: python.info.version,
    }),
    science: { sha: manifest.reference.commit, specVersion: manifest.specVersion, vectorsVersion: manifest.specVersion },
    models: compareModels(priorModels, currentModels),
    architecturesFactorsWarnings: {
      architectureChanges: compareModels(priorModels, currentModels).changedFields.filter((entry) => entry.field === "architecture"),
      warningChanges: compareModels(priorModels, currentModels).changedFields.filter((entry) => entry.field === "warnings"),
      factors: { pythonCoefficients: factorChanges, electricityMixChanges, cleanMyMapRegionalFactorsImported: false },
      manifestVectorKinds: manifest.vectors.map((entry) => entry.kind),
      scalarVectorsBefore: oldVectorMap.size,
      scalarVectorsAfter: newVectorMap.size,
      sharedScalarVectors: sharedVectors.length,
      changedNumericalVectors: changedVectors,
      numericalResultChanged: changedVectors.length > 0,
    },
    sources: [release.html_url, manifestUrl(version), `https://pypi.org/project/ecologits/${python.info.version}/`],
  };
  return report;
}

async function jsonText(url) {
  const response = await fetch(validateSourceUrl(url), { redirect: "error", headers: { accept: "application/json", "user-agent": "CleanMyMap-EcoLogits-watch" } });
  if (!response.ok) throw new Error(`GET ${url} failed with HTTP ${response.status}`);
  return response.text();
}

function manifestUrl(version) { return `https://github.com/mlco2/ecologits.js/blob/ecologits-v${version}/spec/manifest.json`; }

export function validateReleaseTarget(version, npmVersion, tagName) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("Use --version=X.Y.Z");
  if (npmVersion !== version) throw new Error(`Requested version ${version} is not installable from npm`);
  if (versionFromTag(tagName) !== version) throw new Error("GitHub tag does not identify the requested stable release");
}

function toVectorFile(spec) {
  const cases = spec.cases.filter((entry) => typeof entry.expected?.energy?.value === "number").slice(0, 8);
  if (!cases.length) throw new Error("Pinned tag contains no scalar estimator vectors");
  const vectors = cases.map((entry) => ({
    name: entry.name, inputs: entry.inputs,
    expected: Object.fromEntries(["energy", "gwp", "usageGwp", "embodiedGwp", "wcf", "adpe", "pe", "embodiedAdpe", "embodiedPe"].map((key) => [key,
      key === "usageGwp" ? entry.expected.usage.gwp.value : key === "embodiedGwp" ? entry.expected.embodied.gwp.value : key === "embodiedAdpe" ? entry.expected.embodied.adpe.value : key === "embodiedPe" ? entry.expected.embodied.pe.value : entry.expected[key].value,
    ])),
  }));
  return `/** Extracted from EcoLogits spec ${spec.__specVersion} at ${spec.__tag}. Do not refresh from main. */\nexport const OFFICIAL_SCALAR_VECTORS = ${JSON.stringify(vectors, null, 2)} as const;\n`;
}

export function buildNpmInstallArgs(version, packageName, platform = process.platform) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")
    || !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(packageName ?? "")) {
    throw new Error("Invalid npm package or stable version");
  }
  const spec = packageName + "@" + version;
  return platform === "win32"
    ? ["/d", "/s", "/c", "npm.cmd install --workspace=apps/web --save-exact " + spec]
    : ["install", "--workspace=apps/web", "--save-exact", spec];
}

function npmInstall(version, packageName) {
  const command = process.platform === "win32" ? process.env.ComSpec : "npm";
  const result = spawnSync(command, buildNpmInstallArgs(version, packageName), { cwd: root, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`Exact npm install failed (${result.status ?? result.error?.message})`);
}

export async function main(args = process.argv.slice(2)) {
  const mode = args.shift();
  if (mode === "check") {
    const report = await check();
    console.log(JSON.stringify(report, null, 2));
    if (report.maintenance.attentionRequired) process.exitCode = 1;
    return;
  }
  if (mode !== "update") throw new Error("Use check or update --version=X.Y.Z --approved-bundle=<relative-path>");
  const versionArg = args.find((arg) => arg.startsWith("--version="));
  const version = versionArg?.slice("--version=".length);
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("Use --version=X.Y.Z");
  const bundlePath = args.find((arg) => arg.startsWith("--approved-bundle="))?.slice("--approved-bundle=".length);
  if (!bundlePath) throw new Error("Use --approved-bundle=<reviewed-relative-path>");
  const approved = JSON.parse((await readFileNoFollow(resolveOutputPath(bundlePath), { maxBytes: 16 * 1024 * 1024, label: "reviewed EcoLogits bundle" })).bytes.toString("utf8"));
  if (!approved?.receipt || !approved?.spec || !approved?.report) throw new Error("Reviewed EcoLogits bundle requires receipt, spec and report");
  const receipt = await readReceipt();
  const before = await check(version);
  const target = await json(`https://raw.githubusercontent.com/mlco2/ecologits.js/ecologits-v${version}/spec/manifest.json`);
  const npmExact = JSON.parse(await jsonText(`https://registry.npmjs.org/${encodeURIComponent(receipt.packageName)}/${version}`));
  const latestTagRelease = await json(`https://api.github.com/repos/mlco2/ecologits.js/releases/tags/ecologits-v${version}`);
  validateReleaseTarget(version, npmExact.version, latestTagRelease.tag_name);
  const spec = await json(`https://raw.githubusercontent.com/mlco2/ecologits.js/ecologits-v${version}/spec/vectors/estimator.json`);
  spec.__specVersion = target.specVersion;
  spec.__tag = `ecologits-v${version}`;
  const after = {
    packageName: receipt.packageName, packageVersion: version, pythonVersion: target.reference.version,
    scientificSha: target.reference.commit, specificationVersion: target.specVersion, vectorsVersion: target.specVersion,
    releaseTag: `ecologits-v${version}`, releaseDate: latestTagRelease.published_at.slice(0, 10), releaseUrl: latestTagRelease.html_url,
    manifestUrl: manifestUrl(version), vectorsUrl: `https://github.com/mlco2/ecologits.js/tree/ecologits-v${version}/spec/vectors`,
    modelRegistryUrl: `https://github.com/mlco2/ecologits/blob/${target.reference.version}/ecologits/data/models.json`,
  };
  verifyApprovedUpdate({ receipt: approved.receipt, spec: approved.spec }, { receipt: after, spec });
  npmInstall(version, receipt.packageName);
  await writeOutput(path.relative(root, receiptPath), `${JSON.stringify(approved.receipt, null, 2)}\n`);
  await writeOutput(path.relative(root, vectorsPath), toVectorFile(approved.spec));
  const report = { before, after: await check(version), migration: { package: npmExact.version, sourceTag: latestTagRelease.tag_name, modifiedHistoricalSnapshots: false, pushed: false } };
  if (report.after.receiptVersion !== version || report.after.locked !== version
    || (report.after.runtimeInstalled !== null && report.after.runtimeInstalled !== version)) {
    throw new Error(`Post-migration EcoLogits state does not match ${version}: receipt=${report.after.receiptVersion}, lock=${report.after.locked}, runtime=${report.after.runtimeInstalled}`);
  }
  const reportDirectory = resolveOutputPath("artifacts/reports/science/ecologits");
  const reportPath = resolveOutputPath("artifacts/reports/science/ecologits/migration-current.json");
  verifyApprovedUpdate(approved.report, report);
  const serializedReport = `${JSON.stringify(approved.report, null, 2)}\n`;
  const reservation = reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "science", runId: "ecologits",
    outputPath: reportDirectory, maximumBytes: Buffer.byteLength(serializedReport) + 4096 });
  const temporaryPath = `${reportPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.mkdir(reportDirectory, { recursive: true });
    await fs.writeFile(temporaryPath, serializedReport, { flag: "wx" });
    await fs.rename(temporaryPath, reportPath);
    reservation.check();
  } finally {
    await fs.rm(temporaryPath, { force: true });
    reservation.release();
  }
  console.log(JSON.stringify({ reportPath, ...report }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
