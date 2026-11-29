#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { resolvePowerShellExecutable } from "./clean-local-temp.mjs";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const scriptName = "report-local-dev-processes.mjs";
const patterns = [
  "cleanmymap-main",
  "apps/mobile",
  "dev-with-fallback-port",
  "next dev",
  "expo",
  "react-native",
  "metro",
  "playwright",
  "vitest",
  "clean-workspace-safe",
  "clean-dev-cache",
  "clean-local-temp",
  "npm run dev",
  "npm run test",
  "npm run build",
];

function classifyProcess(commandLine, name) {
  const haystack = `${name ?? ""} ${commandLine ?? ""}`.toLowerCase();
  if (haystack.includes("apps/mobile") || haystack.includes("expo") || haystack.includes("react-native") || haystack.includes("metro")) {
    return "companion";
  }
  if (haystack.includes("dev-with-fallback-port") || haystack.includes("next dev")) {
    return "next-dev";
  }
  if (haystack.includes("playwright")) {
    return "playwright";
  }
  if (haystack.includes("vitest")) {
    return "test-watch";
  }
  if (haystack.includes("clean-workspace-safe") || haystack.includes("clean-dev-cache") || haystack.includes("clean-local-temp")) {
    return "cleanup";
  }
  if (haystack.includes("npm run dev") || haystack.includes("npm run build") || haystack.includes("npm run test")) {
    return "npm-script";
  }
  if (haystack.includes("cleanmymap-main")) {
    return "repo-linked";
  }
  return "other";
}

export function parsePosixProcessInventory(raw) {
  return String(raw).split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/);
    if (!match) return [];
    return [{
      ProcessId: Number(match[1]),
      ParentProcessId: Number(match[2]),
      Name: match[3],
      CommandLine: match[4] || match[3],
    }];
  });
}

export function redactCommandLine(commandLine) {
  return String(commandLine)
    .replace(/((?:token|secret|password|api[-_]?key|authorization|cookie|credential|service[_-]?role[_-]?key)(?:=|\s+))("[^"]*"|'[^']*'|[^\s]+)/gi, "$1[REDACTED]")
    .replace(/([?&](?:token|secret|password|key)=)[^&\s]+/gi, "$1[REDACTED]");
}

export function readProcessInventory({
  platform = process.platform,
  execFileSyncImpl = execFileSync,
  env = process.env,
} = {}) {
  if (platform === "win32") {
    const powershell = resolvePowerShellExecutable({ platform, env });
    if (!powershell) throw new Error("HOST_ENVIRONMENT: PowerShell is required to inspect local Windows processes.");
    const output = execFileSyncImpl(powershell, [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress",
    ], { cwd: repoRoot, encoding: "utf8" }).trim();
    if (!output) return [];
    const parsed = JSON.parse(output);
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  const args = platform === "darwin"
    ? ["-axo", "pid=,ppid=,comm=,args="]
    : ["-eo", "pid=,ppid=,comm=,args="];
  return parsePosixProcessInventory(execFileSyncImpl("ps", args, { cwd: repoRoot, encoding: "utf8" }));
}

function main() {
  const processes = readProcessInventory().filter((candidate) => {
    const commandLine = candidate.CommandLine ?? "";
    if (commandLine.includes(scriptName)) return false;
    const haystack = `${commandLine} ${candidate.Name ?? ""}`.toLowerCase();
    return patterns.some((pattern) => haystack.includes(pattern.toLowerCase()));
  });

  if (processes.length === 0) {
    console.log("[local-dev-processes] No likely CleanMyMap dev processes found.");
    return;
  }

  const rows = processes.map((process) => ({
    pid: process.ProcessId,
    parentPid: process.ParentProcessId ?? "",
    name: process.Name ?? "",
    kind: classifyProcess(process.CommandLine, process.Name),
    commandLine: redactCommandLine(process.CommandLine ?? ""),
  }));

  console.log(`[local-dev-processes] repo=${repoRoot}`);
  console.log(`[local-dev-processes] matches=${rows.length}`);
  console.log("");

  for (const row of rows) {
    console.log(
      [
        String(row.pid).padEnd(7),
        String(row.parentPid).padEnd(7),
        row.name.padEnd(26),
        row.kind.padEnd(12),
        row.commandLine,
      ].join(" | "),
    );
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
