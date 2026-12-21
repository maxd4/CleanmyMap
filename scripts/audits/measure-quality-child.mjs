import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);
const [command, ...args] = process.argv.slice(2);
const started = performance.now();
const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
let peakRssBytes = null;
let sampling = false;
let stopped = false;
let pending = Promise.resolve();
function processTreeRss(rows, rootPid) {
  const ids = new Set([rootPid]);
  for (let changed = true; changed;) {
    changed = false;
    for (const [pid, parent] of rows) {
      if (ids.has(parent) && !ids.has(pid)) { ids.add(pid); changed = true; }
    }
  }
  return rows.reduce((sum, [pid, , rss]) => sum + (ids.has(pid) ? rss * 1024 : 0), 0);
}

async function sample() {
  if (sampling || stopped || !child.pid) return;
  sampling = true;
  try {
    let output;
    if (process.platform === "win32") {
      const script = `$p = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize); $ids = @(${child.pid}); do { $n = @($p | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId); $ids += $n } while ($n.Count); ($p | Where-Object ProcessId -in $ids | Measure-Object WorkingSetSize -Sum).Sum`;
      output = (await execute("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 5000 })).stdout;
    } else {
      const rows = (await execute("ps", ["-eo", "pid=,ppid=,rss="], { timeout: 5000 })).stdout.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
      output = String(processTreeRss(rows, child.pid));
    }
    const rss = Number(output.trim());
    if (Number.isFinite(rss) && rss > 0) peakRssBytes = Math.max(peakRssBytes ?? 0, rss);
  } catch { /* Unavailable sampling remains null. */ }
  finally { sampling = false; }
}
const timer = setInterval(() => { pending = sample(); }, 500);
pending = sample();
const stdout = [];
const stderr = [];
let size = 0;
child.stdout.on("data", (chunk) => { size += chunk.length; if (size <= 64 * 1024 * 1024) stdout.push(chunk); else child.kill(); });
child.stderr.on("data", (chunk) => { if (stderr.length < 1024) stderr.push(chunk); });
child.on("error", (error) => { stderr.push(Buffer.from(error.message)); });
child.on("close", async (code) => {
  stopped = true;
  clearInterval(timer);
  await pending;
  process.stdout.write(JSON.stringify({ code, stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString(), metrics: { pid: child.pid ?? null, durationMs: Math.round(performance.now() - started), peakRssBytes, samplingIntervalMs: 500 } }));
});
