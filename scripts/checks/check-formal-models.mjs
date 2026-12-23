import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rename, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const VERSION = "1.8.0";
const SHA256 = "b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7";
const URL = `https://github.com/tlaplus/tlaplus/releases/download/v${VERSION}/tla2tools.jar`;
const MAX_JAR_BYTES = 6_000_000;
const MODELS = ["GamificationReconciliation", "AttendanceTeamBatch", "SpogomiSelectionCapacity"];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "formal");
const cacheDir = path.join(os.homedir(), ".cache", "cleanmymap");
const jarPath = path.join(cacheDir, `tla2tools-${VERSION}.jar`);

function fail(message) {
  console.error(`FAIL quality:formal: ${message}`);
  process.exitCode = 1;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function verifiedJar() {
  try {
    const handle = await open(jarPath, "r");
    let bytes;
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > MAX_JAR_BYTES) throw new Error("Cached TLC jar is not a bounded regular file");
      bytes = await handle.readFile();
    } finally { await handle.close(); }
    if (sha256(bytes) === SHA256) return jarPath;
    console.warn(`Ignoring cached TLC jar with an unexpected digest: ${jarPath}`);
    await rm(jarPath, { force: true });
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  await mkdir(cacheDir, { recursive: true });
  const response = await fetch(URL, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) throw new Error(`TLC download failed with HTTP ${response.status}`);
  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_JAR_BYTES) throw new Error("TLC download exceeds the 6 MB bound");
  const chunks = [];
  let total = 0;
  for await (const chunk of Readable.fromWeb(response.body)) {
    total += chunk.length;
    if (total > MAX_JAR_BYTES) throw new Error("TLC download exceeds the 6 MB bound");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (sha256(bytes) !== SHA256) throw new Error("TLC jar SHA-256 does not match the pinned official release");
  const tempPath = `${jarPath}.${process.pid}.tmp`;
  try {
    await pipeline(Readable.from([bytes]), createWriteStream(tempPath, { flags: "wx" }));
    await rename(tempPath, jarPath);
  } finally {
    await rm(tempPath, { force: true });
  }
  return jarPath;
}

function javaAvailable() {
  const result = spawnSync("java", ["-version"], { encoding: "utf8", timeout: 5000, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error("Java 11+ is required (java -version failed)");
  const versionText = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const version = versionText.match(/version\s+"(?:1\.)?(\d+)/i)?.[1];
  if (!version || Number(version) < 11) throw new Error("Java 11+ is required for TLC 1.8.0");
}

async function runModel(name, jar) {
  const tla = path.join(root, `${name}.tla`);
  const cfg = path.join(root, `${name}.cfg`);
  await Promise.all([stat(tla), stat(cfg)]);
  const metadir = await mkdtemp(path.join(os.tmpdir(), `cleanmymap-tlc-${name}-`));
  try {
    console.log(`TLC ${VERSION}: ${name} (1 worker; bounded model)`);
    const result = spawnSync("java", ["-XX:+UseParallelGC", "-jar", jar, "-workers", "1", "-seed", "1", "-config", cfg, "-metadir", metadir, tla], {
      cwd: metadir,
      encoding: "utf8",
      timeout: 90_000,
      maxBuffer: 2_000_000,
      windowsHide: true,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`TLC exited with status ${result.status ?? "unknown"}`);
    if (!/Model checking completed\. No error has been found\./.test(result.stdout ?? "")) {
      throw new Error("TLC did not report completed model checking");
    }
  } finally {
    await rm(metadir, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const selected = args.filter((arg) => arg.startsWith("--model="));
  if (args.some((arg) => !arg.startsWith("--model=")) || selected.length > 1) {
    throw new Error("Usage: node scripts/checks/check-formal-models.mjs [--model=<GamificationReconciliation|AttendanceTeamBatch|SpogomiSelectionCapacity>]");
  }
  const names = selected.length ? [selected[0].slice("--model=".length)] : MODELS;
  if (names.some((name) => !MODELS.includes(name))) throw new Error(`Unknown model. Choose: ${MODELS.join(", ")}`);
  javaAvailable();
  const jar = await verifiedJar();
  for (const name of names) await runModel(name, jar);
  console.log(`PASS quality:formal: ${names.length} TLA+ model(s), TLC ${VERSION}`);
}

main().catch((error) => fail(error.message));
