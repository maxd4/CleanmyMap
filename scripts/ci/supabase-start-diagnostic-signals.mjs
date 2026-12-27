import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

export const SUPABASE_START_CATEGORIES = Object.freeze({
  DOCKER_UNAVAILABLE: "DOCKER_UNAVAILABLE",
  IMAGE_UNAVAILABLE: "IMAGE_UNAVAILABLE",
  NETWORK_FAILURE: "NETWORK_FAILURE",
  PORT_CONFLICT: "PORT_CONFLICT",
  AUTHENTICATION_FAILURE: "AUTHENTICATION_FAILURE",
  HEALTHCHECK_FAILURE: "HEALTHCHECK_FAILURE",
  BOOTSTRAP_JOB_FAILURE: "BOOTSTRAP_JOB_FAILURE",
  MIGRATION_SQL_SYNTAX: "MIGRATION_SQL_SYNTAX",
  MIGRATION_SQL_DEPENDENCY: "MIGRATION_SQL_DEPENDENCY",
  MIGRATION_SQL_DATA: "MIGRATION_SQL_DATA",
  MIGRATION_RLS_PERMISSION: "MIGRATION_RLS_PERMISSION",
  MIGRATION_SQL_CONCURRENCY: "MIGRATION_SQL_CONCURRENCY",
  DATABASE_CONNECTION_FAILURE: "DATABASE_CONNECTION_FAILURE",
  CLI_CONFIGURATION_INCOMPATIBILITY: "CLI_CONFIGURATION_INCOMPATIBILITY",
  INSUFFICIENT_RESOURCES: "INSUFFICIENT_RESOURCES",
  START_TIMEOUT: "START_TIMEOUT",
  START_CANCELLED: "START_CANCELLED",
  START_INCOMPLETE: "START_INCOMPLETE",
  UNCLASSIFIED: "UNCLASSIFIED",
  START_SUCCEEDED: "START_SUCCEEDED",
});

export const SUPABASE_START_REQUIRED_SERVICES = Object.freeze(["db", "kong", "rest", "storage"]);


export const containerStateNames = Object.freeze(["running", "exited", "created", "restarting", "other"]);
export const serviceAliases = Object.freeze([
  ["storage-api", "storage"], ["postgres-meta", "meta"], ["postgrest", "rest"], ["rest", "rest"], ["gotrue", "auth"], ["auth", "auth"],
  ["mailpit", "mailpit"], ["edge-runtime", "edge-runtime"], ["supavisor", "supavisor"], ["imgproxy", "imgproxy"],
  ["logflare", "logflare"], ["realtime", "realtime"], ["storage", "storage"], ["studio", "studio"],
  ["kong", "kong"], ["postgres", "db"], ["db", "db"],
]);

export const dockerContainersCommand = ["docker", "ps", "-a", "--filter", "name=supabase_", "--format", "{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"];
export const dockerImagesCommand = ["docker", "images", "--format", "{{.Repository}}\t{{.Tag}}"];
export const dockerNetworksCommand = ["docker", "network", "ls", "--format", "{{.Name}}\t{{.Driver}}"];
export const progressObservationStates = new Set(["DOCKER_READY", "IMAGES_OBSERVED", "NETWORK_OBSERVED", "CONTAINERS_OBSERVED", "SERVICES_READY", "DOCKER_UNAVAILABLE"]);

export function sanitizeVersion(value) {
  const match = String(value ?? "").match(/\b\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?\b/);
  return match?.[0] ?? "unavailable";
}

export function parseJsonObject(value) {
  const text = String(value ?? "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function parsePortConfig(config) {
  const sections = { api: "api", db: "db", studio: "studio", inbucket: "inbucket" };
  const ports = {};
  let section = "";
  for (const line of config.split(/\r?\n/)) {
    const sectionMatch = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (sectionMatch) {
      section = sectionMatch[1];
      continue;
    }
    const portMatch = line.match(/^\s*port\s*=\s*(\d+)\s*$/);
    if (portMatch && sections[section]) ports[sections[section]] = Number(portMatch[1]);
  }
  return ports;
}

export function readConfigContract(root) {
  try {
    const config = readFileSync(path.join(root, "apps/web/supabase/config.toml"), "utf8");
    const projectId = config.match(/^project_id\s*=\s*"([^"]+)"\s*$/m)?.[1] ?? null;
    const majorVersion = config.match(/^major_version\s*=\s*(\d+)\s*$/m)?.[1] ?? null;
    const healthTimeout = config.match(/^health_timeout\s*=\s*"([^"]+)"\s*$/m)?.[1] ?? null;
    const ports = parsePortConfig(config);
    const validPorts = Object.values(ports).every((port) => Number.isInteger(port) && port > 0);
    return { available: true, valid: projectId === "web" && majorVersion === "17" && healthTimeout === "2m" && validPorts, projectId, ports };
  } catch {
    return { available: false, valid: false, projectId: null, ports: {} };
  }
}

export const DB_HEALTH_STATES = new Set(["healthy", "unhealthy", "starting", "no_health", "unobserved"]);
export const DB_POSTGRES_STATES = new Set(["ready", "not_ready", "unavailable", "unobserved"]);
export const DB_HOST_TCP_STATES = new Set(["connected", "refused", "timeout", "unavailable", "unobserved"]);

export function safeProbeState(result, allowedStates, defaultState = "unavailable") {
  const value = String(result?.output ?? "").trim().split(/\s+/u).at(-1)?.replace(/^[^=]+=/u, "");
  return result?.available && allowedStates.has(value) ? value : defaultState;
}

export function collectDbRuntimeChecks({ projectId, dbPort, dbRunning, probeCommand }) {
  if (!dbRunning || !projectId || !Number.isInteger(dbPort) || dbPort <= 0 || dbPort > 65535) {
    return { dbDockerHealth: "unobserved", dbPostgresInternal: "unobserved", dbHostTcp: "unobserved" };
  }
  const container = `supabase_db_${projectId}`;
  const health = probeCommand("docker", ["inspect", "--format", "{{if .State.Health}}{{.State.Health.Status}}{{else}}no_health{{end}}", container]);
  const postgres = probeCommand("docker", [
    "exec",
    container,
    "sh",
    "-c",
    "pg_isready -q -h 127.0.0.1 -p 5432; code=$?; if [ \"$code\" -eq 0 ]; then echo ready; elif [ \"$code\" -eq 1 ]; then echo not_ready; else echo unavailable; fi; exit 0",
  ]);
  const tcpScript = [
    "const net=require('node:net');",
    "const socket=net.connect({host:'127.0.0.1',port:Number(process.argv[1])});",
    "let done=false;",
    "const finish=(state)=>{if(done)return;done=true;console.log('tcp='+state);socket.destroy()};",
    "socket.setTimeout(900,()=>finish('timeout'));",
    "socket.once('connect',()=>finish('connected'));",
    "socket.once('error',(error)=>finish(error.code==='ECONNREFUSED'?'refused':'unavailable'));",
  ].join("");
  const tcp = probeCommand("node", ["-e", tcpScript, String(dbPort)]);
  return {
    dbDockerHealth: safeProbeState(health, DB_HEALTH_STATES),
    dbPostgresInternal: safeProbeState(postgres, DB_POSTGRES_STATES),
    dbHostTcp: safeProbeState(tcp, DB_HOST_TCP_STATES),
  };
}

export function classifyContainerStates(output) {
  const states = Object.fromEntries(containerStateNames.map((state) => [state, 0]));
  for (const line of String(output ?? "").split(/\r?\n/).filter(Boolean)) {
    const status = line.split("\t")[2]?.toLowerCase() ?? line.split("\t")[1]?.toLowerCase() ?? "";
    if (/^up\b/.test(status)) states.running += 1;
    else if (/^exited\b/.test(status)) states.exited += 1;
    else if (/^created\b/.test(status)) states.created += 1;
    else if (/^restarting\b/.test(status)) states.restarting += 1;
    else states.other += 1;
  }
  return states;
}

export function unavailableContainerStates() {
  return Object.fromEntries(containerStateNames.map((state) => [state, "unavailable"]));
}

export function normalizeServiceName(value) {
  const normalized = String(value ?? "").toLowerCase().replace(/_/g, "-");
  return serviceAliases.find(([alias]) => normalized.includes(alias))?.[1] ?? null;
}

export function parseContainerServices(output) {
  const services = {};
  for (const line of String(output ?? "").split(/\r?\n/).filter(Boolean)) {
    const [name, , status] = line.split("\t");
    const service = normalizeServiceName(name);
    if (!service) continue;
    const state = /^up\b/i.test(status ?? "") ? "running" : /^exited\b/i.test(status ?? "") ? "exited" : /^restarting\b/i.test(status ?? "") ? "restarting" : /^created\b/i.test(status ?? "") ? "created" : "other";
    services[service] = state;
  }
  return services;
}

export function parseListeningPorts(output) {
  const ports = new Set();
  for (const match of String(output ?? "").matchAll(/(?:127\.0\.0\.1|0\.0\.0\.0|\[::\]|\*):([0-9]{1,5})\b/g)) ports.add(Number(match[1]));
  return [...ports].sort((left, right) => left - right);
}


export function probe(command, args, timeoutMs = 10_000) {
  const result = spawnSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: timeoutMs, windowsHide: true });
  return { available: !result.error && result.status === 0, output: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}
