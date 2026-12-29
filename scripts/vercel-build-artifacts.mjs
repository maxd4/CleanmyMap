import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function walkFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(absolute));
    else if (entry.isFile()) files.push(absolute);
  }
  return files;
}

function measureTree(directory) {
  const files = walkFiles(directory);
  return {
    files: files.length,
    bytes: files.reduce((total, file) => total + fs.statSync(file).size, 0),
  };
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function routeCount(manifest) {
  if (Array.isArray(manifest)) return manifest.length;
  if (manifest && typeof manifest === "object") return Object.keys(manifest).length;
  throw new Error("Route manifest must be an array or object.");
}

function flattenTraceLine(value) {
  if (Array.isArray(value)) return value.flatMap(flattenTraceLine);
  return value && typeof value === "object" ? [value] : [];
}

function measureBuildDuration(tracePath) {
  if (!fs.existsSync(tracePath)) return null;
  const events = fs.readFileSync(tracePath, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .flatMap((line) => flattenTraceLine(JSON.parse(line)))
    .filter((event) => Number.isFinite(event.startTime) && Number.isFinite(event.duration));
  if (events.length === 0) return null;
  const start = Math.min(...events.map((event) => event.startTime));
  const end = Math.max(...events.map((event) => event.startTime + event.duration / 1000));
  return Math.round(end - start);
}

export function inspectVercelBuildArtifacts(distDir) {
  const serverDir = path.join(distDir, "server");
  const staticDir = path.join(distDir, "static");
  const publicDir = path.resolve(distDir, "..", "public");
  const prerenderManifestPath = path.join(distDir, "prerender-manifest.json");
  const appRoutesManifestPath = path.join(distDir, "app-path-routes-manifest.json");
  const tracePath = path.join(distDir, "trace");

  for (const requiredPath of [prerenderManifestPath, appRoutesManifestPath, tracePath]) {
    if (!fs.existsSync(requiredPath)) {
      throw new Error(`Missing Next build manifest: ${requiredPath}`);
    }
  }

  const prerender = readJson(prerenderManifestPath);
  const allMaps = walkFiles(distDir).filter((file) => file.endsWith(".map"));
  const deploymentMaps = [...walkFiles(serverDir), ...walkFiles(staticDir)]
    .filter((file) => file.endsWith(".map"));
  const mapBytes = allMaps.reduce((total, file) => total + fs.statSync(file).size, 0);
  const deploymentMapBytes = deploymentMaps.reduce(
    (total, file) => total + fs.statSync(file).size,
    0,
  );
  const server = measureTree(serverDir);
  const staticAssets = measureTree(staticDir);
  const publicAssets = measureTree(publicDir);
  const buildDurationMs = measureBuildDuration(tracePath);
  if (buildDurationMs === null) {
    throw new Error(`Next build trace contains no timed events: ${tracePath}`);
  }

  return {
    generatedRoutes: routeCount(readJson(appRoutesManifestPath)),
    prerenderedRoutes: Object.keys(prerender.routes ?? {}).length,
    dynamicRoutes: Object.keys(prerender.dynamicRoutes ?? {}).length,
    server,
    staticAssets,
    clientChunks: measureTree(path.join(staticDir, "chunks")),
    publicAssets,
    sourceMaps: { files: allMaps.length, bytes: mapBytes },
    deploymentSourceMaps: { files: deploymentMaps.length, bytes: deploymentMapBytes },
    buildDurationMs,
    deploymentStorageEstimateBytes: server.bytes + staticAssets.bytes + publicAssets.bytes - deploymentMapBytes,
    deploymentStorageEstimateScope: "server + .next/static + public, excluding source maps removed by the build pipeline and Vercel-side metadata/deduplication",
  };
}

function formatBytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const appRoot = path.join(repoRoot, "apps", "web");
  const distDirName = process.env.NEXT_DIST_DIR ?? ".next";
  const distDir = path.resolve(appRoot, distDirName);
  const metrics = inspectVercelBuildArtifacts(distDir);
  console.log(`Generated routes: ${metrics.generatedRoutes}`);
  console.log(`Prerendered / dynamic routes: ${metrics.prerenderedRoutes} / ${metrics.dynamicRoutes}`);
  console.log(`Server bundles: ${metrics.server.files} files, ${formatBytes(metrics.server.bytes)}`);
  console.log(`Static files: ${metrics.staticAssets.files} files, ${formatBytes(metrics.staticAssets.bytes)}`);
  console.log(`Client chunks: ${metrics.clientChunks.files} files, ${formatBytes(metrics.clientChunks.bytes)}`);
  console.log(`Public assets: ${metrics.publicAssets.files} files, ${formatBytes(metrics.publicAssets.bytes)}`);
  console.log(`Source maps in .next: ${metrics.sourceMaps.files} files, ${formatBytes(metrics.sourceMaps.bytes)}`);
  console.log(`Deployable source maps: ${metrics.deploymentSourceMaps.files} files, ${formatBytes(metrics.deploymentSourceMaps.bytes)}`);
  console.log(`Build duration from Next trace: ${metrics.buildDurationMs ?? "unavailable"} ms`);
  console.log(`Deployment Storage local estimate: ${formatBytes(metrics.deploymentStorageEstimateBytes)}`);
  console.log(`Estimate scope: ${metrics.deploymentStorageEstimateScope}`);
}
