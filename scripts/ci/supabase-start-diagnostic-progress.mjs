import { readFileSync } from "node:fs";
import process from "node:process";
import {
  DB_HEALTH_STATES, DB_POSTGRES_STATES, DB_HOST_TCP_STATES, SUPABASE_START_REQUIRED_SERVICES,
  containerStateNames, dockerContainersCommand, dockerImagesCommand, dockerNetworksCommand,
  progressObservationStates, serviceAliases, readConfigContract, collectDbRuntimeChecks,
  classifyContainerStates, unavailableContainerStates, parseContainerServices, probe,
} from "./supabase-start-diagnostic-signals.mjs";
import { firstErrorSignalPatterns, inferFailureService } from "./supabase-start-diagnostic-errors.mjs";

export function requiredServiceState(containerServices, containerCount) {
  if (containerCount === null) return "unobserved";
  if (containerCount === 0) return "missing";
  const missing = SUPABASE_START_REQUIRED_SERVICES.filter((service) => !containerServices[service]);
  if (missing.length > 0) return "incomplete";
  if (SUPABASE_START_REQUIRED_SERVICES.every((service) => containerServices[service] === "running")) return "ready";
  return "unhealthy";
}

export function healthState(containerStates, requiredState) {
  if (requiredState === "unobserved" || requiredState === "missing") return "unavailable";
  if (requiredState === "ready") return "healthy";
  if (containerStates.exited > 0 || containerStates.restarting > 0) return "failed";
  return "pending";
}

export function progressObservationState({ dockerDaemonAvailable, dockerImages, networkState, dockerContainers, requiredServicesState }) {
  if (!dockerDaemonAvailable) return "DOCKER_UNAVAILABLE";
  if (networkState === "observed" && dockerContainers === 0) return "NETWORK_OBSERVED";
  if (dockerContainers > 0 && requiredServicesState === "ready") return "SERVICES_READY";
  if (dockerContainers > 0) return "CONTAINERS_OBSERVED";
  if (dockerImages > 0) return "IMAGES_OBSERVED";
  return "DOCKER_READY";
}

export function networkStateFromOutput(networkOutput, expectedNetwork) {
  const lines = String(networkOutput ?? "").split(/\r?\n/).filter(Boolean);
  const observed = expectedNetwork
    ? lines.some((line) => line.split("\t", 1)[0].trim() === expectedNetwork)
    : lines.some((line) => /supabase/i.test(line));
  return observed ? "observed" : "missing";
}

export function collectStartProgressSnapshot({ elapsedSeconds = 0, expectedNetwork, root = process.cwd(), probeCommand = (command, args) => probe(command, args, 2_000) }) {
  const dockerDaemon = probeCommand("docker", ["info", "--format", "{{.ServerVersion}}"]);
  const dockerContainers = probeCommand(dockerContainersCommand[0], dockerContainersCommand.slice(1));
  const dockerImages = probeCommand(dockerImagesCommand[0], dockerImagesCommand.slice(1));
  const dockerNetworks = probeCommand(dockerNetworksCommand[0], dockerNetworksCommand.slice(1));
  const containerInspectionAvailable = dockerContainers.available;
  const containerServices = containerInspectionAvailable ? parseContainerServices(dockerContainers.output) : {};
  const containerStates = containerInspectionAvailable ? classifyContainerStates(dockerContainers.output) : unavailableContainerStates();
  const containerCount = containerInspectionAvailable ? Object.values(containerStates).reduce((total, count) => total + count, 0) : null;
  const requiredServicesState = requiredServiceState(containerServices, containerCount);
  const configContract = readConfigContract(root);
  const dbChecks = collectDbRuntimeChecks({
    projectId: configContract.projectId,
    dbPort: configContract.ports.db,
    dbRunning: containerServices.db === "running",
    probeCommand,
  });
  const imageCount = dockerImages.available ? String(dockerImages.output).split(/\r?\n/).filter(Boolean).length : null;
  const networkState = dockerNetworks.available ? networkStateFromOutput(dockerNetworks.output, expectedNetwork) : "unobserved";
  return {
    schemaVersion: 1,
    elapsedSeconds: Number.isFinite(elapsedSeconds) ? elapsedSeconds : null,
    dockerDaemon: dockerDaemon.available ? "available" : "unavailable",
    dockerImages: imageCount,
    dockerContainers: containerCount,
    dockerContainerStates: containerStates,
    dockerContainerServices: containerServices,
    ...dbChecks,
    requiredServicesState,
    networkState,
    observationState: progressObservationState({
      dockerDaemonAvailable: dockerDaemon.available,
      dockerImages: imageCount,
      networkState,
      dockerContainers: containerCount,
      requiredServicesState,
    }),
  };
}

export function normalizeProgressSnapshots(snapshots) {
  return (Array.isArray(snapshots) ? snapshots : [])
    .filter((snapshot) => snapshot && typeof snapshot === "object" && snapshot.schemaVersion === 1)
    .slice(0, 120)
    .map((snapshot) => ({
      elapsedSeconds: Number.isFinite(snapshot.elapsedSeconds) ? snapshot.elapsedSeconds : null,
      observationState: progressObservationStates.has(snapshot.observationState) ? snapshot.observationState : "UNKNOWN",
      dockerDaemon: snapshot.dockerDaemon === "available" ? "available" : "unavailable",
      dockerImages: Number.isInteger(snapshot.dockerImages) ? snapshot.dockerImages : null,
      dockerContainers: Number.isInteger(snapshot.dockerContainers) ? snapshot.dockerContainers : null,
      dockerContainerServices: Object.fromEntries(
        Object.entries(snapshot.dockerContainerServices ?? {})
          .filter(([service, state]) => serviceAliases.some(([, allowed]) => allowed === service) && containerStateNames.includes(state)),
      ),
      dbDockerHealth: DB_HEALTH_STATES.has(snapshot.dbDockerHealth) ? snapshot.dbDockerHealth : "unobserved",
      dbPostgresInternal: DB_POSTGRES_STATES.has(snapshot.dbPostgresInternal) ? snapshot.dbPostgresInternal : "unobserved",
      dbHostTcp: DB_HOST_TCP_STATES.has(snapshot.dbHostTcp) ? snapshot.dbHostTcp : "unobserved",
      requiredServicesState: typeof snapshot.requiredServicesState === "string" ? snapshot.requiredServicesState : "unobserved",
      networkState: typeof snapshot.networkState === "string" ? snapshot.networkState : "unobserved",
    }));
}

export function dbConnectivityDiagnosis(snapshots) {
  const dbSnapshots = snapshots.filter((snapshot) => snapshot.dbDockerHealth !== "unobserved"
    || snapshot.dbPostgresInternal !== "unobserved"
    || snapshot.dbHostTcp !== "unobserved");
  if (dbSnapshots.length === 0) return "unobserved";
  const latest = dbSnapshots.at(-1);
  if (latest.dbDockerHealth === "unhealthy") return "docker_unhealthy";
  if (latest.dbPostgresInternal === "not_ready") return "postgres_not_ready";
  if (latest.dbPostgresInternal === "ready" && latest.dbHostTcp === "refused") return "host_tcp_refused";
  if (latest.dbPostgresInternal === "ready" && latest.dbHostTcp === "timeout") return "host_tcp_timeout";
  if (latest.dbPostgresInternal === "ready" && latest.dbHostTcp === "connected") return "connected";
  return "inconclusive";
}

export function inferConfirmedFailureService(log, firstDockerError, firstLogError) {
  if (["NONE", "UNKNOWN_ERROR"].includes(firstLogError.signal) && firstDockerError.signal !== "NONE") {
    return firstDockerError.excerpt.match(/;service=([a-z-]+)/)?.[1] ?? null;
  }
  const firstError = firstLogError;
  if (!["PORT_BIND", "IMAGE_PULL", "CONTAINER_CREATE", "RESOURCE", "PERMISSION"].includes(firstError.signal)) return null;
  return inferFailureService(String(log ?? "").split(/\r?\n/u).find((line) => firstErrorSignalPatterns.some(([signal, pattern]) => signal === firstError.signal && pattern.test(line))) ?? "");
}

export function isIncompleteJsonLine(line) {
  const text = line.trim();
  if (!/^[{[]/.test(text)) return false;

  const stack = [];
  let inString = false;
  let escaped = false;
  for (const character of text) {
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === "{" || character === "[") {
      stack.push(character);
    } else if (character === "}" || character === "]") {
      const opening = stack.pop();
      if ((character === "}" && opening !== "{") || (character === "]" && opening !== "[")) return false;
    }
  }
  return inString || stack.length > 0;
}

export function readProgressSnapshots(progressFile) {
  if (!progressFile) return { snapshots: [], partial: false };
  try {
    const lines = readFileSync(progressFile, "utf8").split(/\r?\n/);
    const lastNonEmptyLine = lines.reduce((lastIndex, line, index) => line.trim() ? index : lastIndex, -1);
    const snapshots = [];
    let partial = false;
    for (const [index, line] of lines.entries()) {
      const trimmedLine = line.trim();
      if (!trimmedLine) continue;
      try {
        snapshots.push(JSON.parse(trimmedLine));
      } catch {
        partial ||= index === lastNonEmptyLine && isIncompleteJsonLine(trimmedLine);
      }
    }
    return { snapshots, partial };
  } catch {
    return { snapshots: [], partial: false };
  }
}
