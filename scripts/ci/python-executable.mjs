import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export const PYTHON_MAINTENANCE_MINIMUM_VERSION = Object.freeze([3, 14]);
export const PYTHON_AST_MINIMUM_VERSION = Object.freeze([3, 9]);

const runtimeCache = new Map();
const versionProbe = "import json,sys; print(json.dumps({'executable':sys.executable,'version':list(sys.version_info[:3])}))";

function versionText(version) {
  return Array.isArray(version) ? version.join(".") : "unknown";
}

function isVersionAtLeast(version, minimumVersion) {
  for (let index = 0; index < minimumVersion.length; index += 1) {
    const current = Number(version[index] ?? 0);
    const minimum = Number(minimumVersion[index] ?? 0);
    if (current !== minimum) return current > minimum;
  }
  return true;
}

export function pythonExecutableCandidates({ platform = process.platform, root = process.cwd(), fileExists = existsSync } = {}) {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const environmentPython = pathApi.join(root, "maintenance", "python", ".venv",
    ...(platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"]));
  const candidates = [];
  if (fileExists(environmentPython)) candidates.push({ executable: environmentPython, args: [], label: "maintenance-python-venv" });
  if (platform === "win32") {
    candidates.push(
      { executable: "python.exe", args: [], label: "python.exe" },
      { executable: "python", args: [], label: "python" },
      { executable: "py", args: ["-3"], label: "py -3" },
      { executable: "python3", args: [], label: "python3" },
    );
  } else {
    candidates.push(
      { executable: "python3", args: [], label: "python3" },
      { executable: "python", args: [], label: "python" },
    );
  }
  return candidates;
}

export function resolvePythonRuntime({
  platform = process.platform,
  root = process.cwd(),
  minimumVersion = PYTHON_MAINTENANCE_MINIMUM_VERSION,
  fileExists = existsSync,
  spawn = spawnSync,
  env = process.env,
} = {}) {
  const cacheable = fileExists === existsSync && spawn === spawnSync && env === process.env;
  const cacheKey = `${platform}\0${root}\0${versionText(minimumVersion)}`;
  if (cacheable && runtimeCache.has(cacheKey)) return runtimeCache.get(cacheKey);

  const failures = [];
  for (const candidate of pythonExecutableCandidates({ platform, root, fileExists })) {
    const result = spawn(candidate.executable, [...candidate.args, "-c", versionProbe], {
      cwd: root,
      encoding: "utf8",
      env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (result.error || result.status !== 0) {
      failures.push(candidate.label);
      continue;
    }
    let runtime;
    try { runtime = JSON.parse(String(result.stdout ?? "").trim()); }
    catch { failures.push(candidate.label); continue; }
    if (typeof runtime.executable !== "string" || !runtime.executable.trim()
      || !Array.isArray(runtime.version) || !isVersionAtLeast(runtime.version, minimumVersion)) {
      failures.push(`${candidate.label} (${versionText(runtime.version)})`);
      continue;
    }
    const resolved = { executable: runtime.executable, version: runtime.version, source: candidate.label };
    if (cacheable) runtimeCache.set(cacheKey, resolved);
    return resolved;
  }

  throw new Error(`PYTHON_EXECUTABLE_UNAVAILABLE: Python ${versionText(minimumVersion)} or newer is required; tried ${failures.join(", ") || "no candidates"}.`);
}

export function resolvePythonExecutable(options = {}) {
  return resolvePythonRuntime(options).executable;
}
