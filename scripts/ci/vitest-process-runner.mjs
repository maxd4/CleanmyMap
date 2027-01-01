import { spawn, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import os from "node:os";

const DEFAULT_VITEST_TIMEOUT_MS = 30 * 60 * 1000;
const PROCESS_SAMPLE_INTERVAL_MS = 2_000;
const MAX_FAILURE_TAIL_BYTES = 4_096;

function appendTail(current, chunk) {
  const next = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
  const combined = Buffer.concat([current, next]);
  return combined.length > MAX_FAILURE_TAIL_BYTES ? combined.subarray(combined.length - MAX_FAILURE_TAIL_BYTES) : combined;
}

function formatTail(buffer) {
  return buffer.toString("utf8")
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, " ")
    .trim();
}

function formatVitestProcessFailure({ status, exitCode, signal = null, error = null, stdoutTail = Buffer.alloc(0), stderrTail = Buffer.alloc(0) } = {}) {
  const details = [
    `status=${status ?? "UNKNOWN"}`,
    `exitCode=${exitCode ?? "none"}`,
    `signal=${signal ?? "none"}`,
  ];
  if (error) details.push(`error=${String(error.message ?? error).replace(/[\r\n\u0000-\u001f]/gu, " ").slice(0, 500)}`);
  const stdout = formatTail(stdoutTail);
  const stderr = formatTail(stderrTail);
  if (stdout) details.push(`stdout_tail=${JSON.stringify(stdout)}`);
  if (stderr) details.push(`stderr_tail=${JSON.stringify(stderr)}`);
  return `TARGETED_VITEST_PROCESS_FAILURE: ${details.join(" ")}`;
}

function reportProcessFailure(result) {
  if (result.status === "PASS") return result;
  result.failureDiagnostic = formatVitestProcessFailure(result);
  console.error(result.failureDiagnostic);
  return result;
}

export function resolveMaxWorkers(argv = []) {
  const values = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument.startsWith("--max-workers=") || argument.startsWith("--maxWorkers=")) values.push(argument.slice(argument.indexOf("=") + 1));
    else if (argument === "--max-workers" || argument === "--maxWorkers") values.push(argv[++index]);
  }
  if (values.length > 1 || values.some((value) => !/^\d+$/.test(String(value ?? "")))) {
    throw new Error("TARGETED_VITEST_MAX_WORKERS_INVALID: use one positive --max-workers value.");
  }
  if (values.length === 0) return null;
  const value = Number(values[0]);
  if (!Number.isSafeInteger(value) || value < 1 || value > 128) {
    throw new Error("TARGETED_VITEST_MAX_WORKERS_INVALID: value must be between 1 and 128.");
  }
  return value;
}

export function resolveTargetedWorkers(argv = []) {
  const explicit = resolveMaxWorkers(argv);
  if (explicit !== null) return explicit;
  return 4;
}

export function withProgressAndJsonReporters(args) {
  const result = [...args];
  const reporters = result.filter((argument) => argument.startsWith("--reporter="));
  for (let index = result.length - 1; index >= 0; index -= 1) {
    if (result[index].startsWith("--reporter=")) result.splice(index, 1);
  }
  result.push("--reporter=dot", "--reporter=json");
  return { args: result, reporters };
}

function readProcessSample(pid) {
  if (process.platform === "win32") {
    const command = `$p=Get-Process -Id ${pid} -ErrorAction Stop; [pscustomobject]@{cpuSeconds=$p.CPU; rssBytes=$p.WorkingSet64; peakRssBytes=$p.PeakWorkingSet64} | ConvertTo-Json -Compress`;
    const result = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command], {
      encoding: "utf8", windowsHide: true, timeout: 1_500, stdio: ["ignore", "pipe", "ignore"],
    });
    if (result.status !== 0 || !result.stdout?.trim()) return null;
    try {
      const sample = JSON.parse(result.stdout);
      return { cpuSeconds: Number(sample.cpuSeconds), rssBytes: Number(sample.rssBytes), peakRssBytes: Number(sample.peakRssBytes) };
    } catch { return null; }
  }
  const result = spawnSync("ps", ["-o", "%cpu=,rss=,time=", "-p", String(pid)], {
    encoding: "utf8", timeout: 1_500, stdio: ["ignore", "pipe", "ignore"],
  });
  if (result.status !== 0 || !result.stdout?.trim()) return null;
  const [cpu, rss, time] = result.stdout.trim().split(/\s+/);
  const clock = time?.split(":").map(Number) ?? [];
  const cpuSeconds = clock.reduce((seconds, part) => seconds * 60 + part, 0);
  return { cpuPercent: Number(cpu), cpuSeconds, rssBytes: Number(rss) * 1024, peakRssBytes: null };
}

function processMetrics(samples, elapsedMs, requestedWorkers) {
  const valid = samples.filter((sample) => Number.isFinite(sample?.cpuSeconds));
  const last = valid.at(-1);
  const cpuSeconds = last?.cpuSeconds ?? null;
  const averageCpuPercent = cpuSeconds === null || elapsedMs <= 0 ? null : (cpuSeconds / (elapsedMs / 1000)) * 100;
  const sampledPeak = samples.reduce((peak, sample) => Math.max(peak, sample?.rssBytes ?? 0, sample?.peakRssBytes ?? 0), 0);
  return {
    requestedMaxWorkers: requestedWorkers,
    availableParallelism: os.availableParallelism?.() ?? os.cpus().length,
    cpuSeconds,
    averageCpuPercentOfOneCore: Number.isFinite(averageCpuPercent) ? Number(averageCpuPercent.toFixed(1)) : null,
    peakRssBytes: sampledPeak || null,
    resourceSamples: samples.length,
  };
}

async function terminateChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const closePromise = new Promise((resolve) => child.once("close", () => resolve(true)));
  try { child.kill("SIGTERM"); } catch { /* process may already have exited */ }
  const exited = await Promise.race([
    closePromise,
    new Promise((resolve) => setTimeout(() => resolve(false), 5_000)),
  ]);
  if (exited) return;
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 5_000 });
  } else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch { /* already gone */ } }
  }
}

export async function runVitestProcess({
  command = process.execPath,
  args,
  cwd,
  env = process.env,
  requestedWorkers = null,
  timeoutMs = DEFAULT_VITEST_TIMEOUT_MS,
  sampleIntervalMs = PROCESS_SAMPLE_INTERVAL_MS,
  signal,
} = {}) {
  if (!Array.isArray(args) || !cwd) throw new Error("TARGETED_VITEST_RUNNER_ARGUMENTS_INVALID");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > DEFAULT_VITEST_TIMEOUT_MS) {
    throw new Error("TARGETED_VITEST_TIMEOUT_INVALID");
  }
  const started = performance.now();
  const samples = [];
  let stdoutTail = Buffer.alloc(0);
  let stderrTail = Buffer.alloc(0);
  let launchError = null;
  let terminationStatus = null;
  let child;
  try {
    child = spawn(command, args, {
      cwd,
      env,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    return reportProcessFailure({ status: "LAUNCH_FAILURE", exitCode: 127, error, elapsedMs: performance.now() - started,
      metrics: processMetrics(samples, performance.now() - started, requestedWorkers), stdoutTail, stderrTail });
  }
  child.stdout?.on("data", (chunk) => { stdoutTail = appendTail(stdoutTail, chunk); process.stdout.write(chunk); });
  child.stderr?.on("data", (chunk) => { stderrTail = appendTail(stderrTail, chunk); process.stderr.write(chunk); });
  child.once("error", (error) => { launchError = error; terminationStatus ??= "LAUNCH_FAILURE"; });
  const sample = () => {
    if (!child.pid) return;
    const value = readProcessSample(child.pid);
    if (value) samples.push(value);
  };
  sample();
  const sampler = setInterval(sample, sampleIntervalMs);
  sampler.unref?.();
  const timeout = setTimeout(() => {
    terminationStatus = "TIMEOUT";
    void terminateChild(child);
  }, timeoutMs);
  timeout.unref?.();
  const onAbort = () => {
    terminationStatus = "INTERRUPTED";
    void terminateChild(child);
  };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  const exit = await new Promise((resolve) => child.once("close", (exitCode, exitSignal) => resolve({ exitCode, exitSignal })));
  clearInterval(sampler);
  clearTimeout(timeout);
  signal?.removeEventListener("abort", onAbort);
  sample();
  const elapsedMs = performance.now() - started;
  const status = terminationStatus ?? (exit.exitCode === 0 ? "PASS" : "FAIL");
  return reportProcessFailure({
    status,
    exitCode: status === "TIMEOUT" ? 124 : status === "INTERRUPTED" ? 130 : exit.exitCode ?? 1,
    signal: exit.exitSignal,
    error: launchError,
    elapsedMs,
    timeoutMs,
    metrics: processMetrics(samples, elapsedMs, requestedWorkers),
    stdoutTail,
    stderrTail,
  });
}
