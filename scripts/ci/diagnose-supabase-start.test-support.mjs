import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  readFileSync as readFileSyncFromFs,
} from "node:fs";
import {
  tmpdir,
} from "node:os";
import {
  resolve,
} from "node:path";

import {
  classifySupabaseStartFailure,
  collectBoundedStartEvidence,
  collectStartProgressSnapshot,
  parseFirstDockerFailureEvent,
  parseDockerLifecycleEvents,
  readProgressSnapshots,
  renderSupabaseStartDiagnostic,
  SUPABASE_START_CATEGORIES,
} from "./diagnose-supabase-start.mjs";
import {
  parseSupabaseBootstrapJobs,
} from "./supabase-start-bootstrap.mjs";

const sqlWorkflow = readFileSyncFromFs(resolve(".github", "workflows", "supabase-sql-proof.yml"), "utf8");
const appWorkflow = readFileSyncFromFs(resolve(".github", "workflows", "e2e-supabase.yml"), "utf8");
const restoreWorkflow = readFileSyncFromFs(resolve(".github", "workflows", "supabase-backup-restore-proof.yml"), "utf8");
const startScript = readFileSyncFromFs(resolve("scripts", "ci", "start-supabase-ephemeral.sh"), "utf8");
const dockerContainersCommand = "docker ps -a --filter name=supabase_ --format {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}";
const dockerImagesCommand = "docker images --format {{.Repository}}\t{{.Tag}}";
const dockerNetworksCommand = "docker network ls --format {{.Name}}\t{{.Driver}}";
const listeningPortsCommand = "ss -ltnH";

function createProbeCommand({
  dockerVersion = { available: true, output: "Docker version 28.0.4" },
  dockerDaemon = { available: true, output: "28.0.4" },
  dockerInfo = { available: true, output: JSON.stringify({ NCPU: 4, MemTotal: 8_000_000_000 }) },
  dockerContainers = { available: true, output: "" },
  dockerImages = { available: true, output: "supabase/postgres\t17" },
  dockerNetworks = { available: true, output: "bridge\tbridge" },
  listeningPorts = { available: true, output: "" },
  supabaseCli = { available: true, output: "2.117.0" },
  supabaseStatus = { available: false, output: "status unavailable" },
  dbDockerHealth = { available: true, output: "healthy" },
  dbPostgresInternal = { available: true, output: "ready" },
  dbHostTcp = { available: true, output: "tcp=connected" },
} = {}) {
  const probeOutputs = new Map([
    ["docker --version", dockerVersion],
    ["docker info --format {{.ServerVersion}}", dockerDaemon],
    ["docker info --format {{json .}}", dockerInfo],
    [dockerContainersCommand, dockerContainers],
    [dockerImagesCommand, dockerImages],
    [dockerNetworksCommand, dockerNetworks],
    [listeningPortsCommand, listeningPorts],
    ["npx --no-install supabase --version", supabaseCli],
    ["npx --no-install supabase status --workdir apps/web --output json", supabaseStatus],
  ]);
  return (command, args) => {
    if (command === "docker" && args[0] === "inspect") return dbDockerHealth;
    if (command === "docker" && args[0] === "exec") return dbPostgresInternal;
    if (command === "node" && args[0] === "-e") return dbHostTcp;
    return probeOutputs.get([command, ...args].join(" ")) ?? { available: false, output: "unexpected" };
  };
}

async function withTempConfig(config, callback) {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-"));
  await mkdir(resolve(root, "apps", "web", "supabase"), { recursive: true });
  await writeFile(resolve(root, "apps", "web", "supabase", "config.toml"), config);
  try {
    return await callback(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function renderDiagnosticForEvidence(evidence, category) {
  return renderSupabaseStartDiagnostic({
    category,
    exitCode: 1,
    dockerVersion: evidence.dockerServerVersion,
    supabaseCliVersion: evidence.supabaseCliVersion,
    dockerDaemonAvailable: evidence.dockerDaemonAvailable,
    evidence,
  });
}

export {
  SUPABASE_START_CATEGORIES,
  appWorkflow,
  assert,
  classifySupabaseStartFailure,
  collectBoundedStartEvidence,
  collectStartProgressSnapshot,
  createProbeCommand,
  mkdir,
  mkdtemp,
  parseDockerLifecycleEvents,
  parseFirstDockerFailureEvent,
  parseSupabaseBootstrapJobs,
  readFileSyncFromFs,
  readProgressSnapshots,
  renderDiagnosticForEvidence,
  renderSupabaseStartDiagnostic,
  resolve,
  restoreWorkflow,
  rm,
  sqlWorkflow,
  startScript,
  tmpdir,
  withTempConfig,
  writeFile,
};
