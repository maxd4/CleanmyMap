#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { gitExecutable } from "./git-executable.mjs";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WEB_SOURCE = /^apps\/web\/src\/.*\.(?:[cm]?[jt]sx?)$/i;
const PROCESS_ENV_ACCESS = /\bprocess\s*\.\s*env\s*(?:\.\s*[A-Za-z_$]|\[\s*["'][A-Za-z_$])/;

function patchIntroducesProcessEnvAccess(patch) {
  return String(patch ?? "").split(/\r?\n/).some((line) =>
    line.startsWith("+") && !line.startsWith("+++") && PROCESS_ENV_ACCESS.test(line.slice(1)));
}

function parseSelectionArguments(args) {
  const ranges = [];
  const files = [];
  for (const arg of args) {
    if (arg.startsWith("--range=")) ranges.push(arg.slice("--range=".length));
    else if (arg.startsWith("--file=")) files.push(arg.slice("--file=".length).replaceAll("\\", "/"));
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (ranges.length === 0) throw new Error("At least one --range is required.");
  return { ranges, files: [...new Set(files)].sort() };
}

export function shouldRunEnvContract({ ranges, files, root = REPOSITORY_ROOT }) {
  const sources = [...new Set(files.filter((file) => WEB_SOURCE.test(file)))].sort();
  if (sources.length === 0) return false;
  for (const range of ranges) {
    const patch = execFileSync(gitExecutable(), ["diff", "--no-ext-diff", "--unified=0", range, "--", ...sources], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
    if (patchIntroducesProcessEnvAccess(patch)) return true;
  }
  return false;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const selection = parseSelectionArguments(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify({ run: shouldRunEnvContract(selection) })}\n`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
