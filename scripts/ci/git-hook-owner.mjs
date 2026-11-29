#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import process from "node:process";

export function parseProcessTable(raw, platform = process.platform) {
  if (platform === "win32") {
    const value = JSON.parse(raw || "[]");
    return (Array.isArray(value) ? value : [value]).map((entry) => ({
      pid: Number(entry.ProcessId),
      ppid: Number(entry.ParentProcessId),
      name: String(entry.Name ?? ""),
    })).filter((entry) => Number.isInteger(entry.pid) && Number.isInteger(entry.ppid));
  }
  return String(raw).split(/\r?\n/).map((line) => {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/);
    return match ? { pid: Number(match[1]), ppid: Number(match[2]), name: match[3] } : null;
  }).filter(Boolean);
}

export function findGitAncestorPid(processes, startPid) {
  const byPid = new Map(processes.map((entry) => [Number(entry.pid), entry]));
  let current = byPid.get(Number(startPid));
  const visited = new Set();
  while (current && Number(current.ppid) > 0 && !visited.has(Number(current.pid))) {
    visited.add(Number(current.pid));
    const parent = byPid.get(Number(current.ppid));
    if (!parent) return 0;
    if (/^(?:git|git\.exe)$/i.test(String(parent.name).split(/[\\/]/).at(-1))) {
      return Number(parent.pid);
    }
    current = parent;
  }
  return 0;
}

export function readProcessTable({ platform = process.platform, execFileSyncImpl = execFileSync } = {}) {
  if (platform === "win32") {
    const script = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress";
    return parseProcessTable(execFileSyncImpl("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }), platform);
  }
  return parseProcessTable(execFileSyncImpl("ps", ["-eo", "pid=,ppid=,comm="], { encoding: "utf8" }), platform);
}

function main(argv) {
  const pidArg = argv.find((arg) => arg.startsWith("--pid="))?.slice("--pid=".length);
  const pid = Number(pidArg);
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    throw new Error("Usage: node scripts/ci/git-hook-owner.mjs --pid=<process-id>");
  }
  process.stdout.write(`${findGitAncestorPid(readProcessTable(), pid)}\n`);
}

if (process.argv[1] && process.argv[1].endsWith("git-hook-owner.mjs")) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not inspect the Git hook process tree.");
    process.exitCode = 1;
  }
}
