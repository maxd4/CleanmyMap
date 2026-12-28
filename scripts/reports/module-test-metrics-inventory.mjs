import path from "node:path";
import { execFileSync } from "node:child_process";
import { gitExecutable } from "../ci/git-executable.mjs";
import { countPhysicalLines } from "./repository-growth.mjs";

const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
export const COVERAGE_METRICS = ["lines", "functions", "branches", "statements"];
export const SOURCE_ROOTS = ["apps/web/src", "apps/mobile", "scripts"];
const IGNORED_PARTS = new Set(["node_modules", ".next", "dist", "build", "coverage", "vendor", "android"]);

export function git(args, root) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function normalize(value) {
  return String(value).replaceAll("\\", "/").replace(/^\.\//, "");
}

function isIgnored(file) {
  return normalize(file).split("/").some((part) => IGNORED_PARTS.has(part));
}

function isTestFile(file) {
  const normalized = normalize(file);
  return /(?:(?:^|\/)(?:__tests__|tests)(?:\/|$)|\.(?:test|spec)(?:\.[^.]+)*\.(?:js|jsx|ts|tsx|mjs|cjs)$)/i.test(normalized);
}

function isGeneratedFile(file, content) {
  const normalized = normalize(file);
  return /(?:(?:^|\/)(?:generated|__generated__)(?:\/|$)|(?:^|\/)next-env\.d\.ts$)/i.test(normalized)
    || /@generated\b|generated\s+(?:file|source)|do not edit|ne pas modifier/i.test(content.slice(0, 4096));
}

function webDomain(file) {
  const normalized = normalize(file);
  const relative = normalized.replace(/^apps\/web\/src\//, "");
  const rules = [
    ["spogomi", /(?:^|\/)(?:spogomi)(?:\/|$)/i],
    ["reports", /(?:^|\/)(?:reports?|reporting)(?:\/|$)/i],
    ["account", /(?:^|\/)(?:account|profile)(?:\/|$)/i],
    ["actions", /(?:^|\/)(?:actions?)(?:\/|$)/i],
    ["maps-location", /(?:^|\/)(?:maps?|location|geo|geocod)(?:[-_]|\/|$)/i],
    ["learning", /(?:^|\/)(?:learning|quiz|pedagogical)(?:[-_]|\/|$)/i],
    ["import-export", /(?:^|\/)(?:import|export)(?:[-_]|\/|$)/i],
    ["payments", /(?:^|\/)(?:payment|payments|billing|stripe)(?:[-_]|\/|$)/i],
    ["auth-authz", /(?:^|\/)(?:auth|authz|proxy)(?:[-_]|\/|$)/i],
  ];
  const matched = rules.find(([, expression]) => expression.test(relative));
  if (matched) return matched[0];
  if (relative.startsWith("app/api/")) return "api";
  return `web/${relative.split("/")[0] || "root"}`;
}

function mobileDomain(file) {
  const relative = normalize(file).replace(/^apps\/mobile\//, "");
  const top = relative.split("/")[0] || "root";
  if (top === "lib") return "mobile/services";
  if (top === "screens") return "mobile/screens";
  if (top === "hooks") return "mobile/hooks";
  if (top === "tasks") return "mobile/tasks";
  if (top === "security") return "mobile/security";
  if (top === "types") return "mobile/types";
  if (top === "tests") return "mobile/tests";
  return `mobile/${top}`;
}

export function sourceDomain(file) {
  const normalized = normalize(file);
  if (normalized.startsWith("apps/web/src/")) return webDomain(normalized);
  if (normalized.startsWith("apps/mobile/")) return mobileDomain(normalized);
  if (normalized.startsWith("scripts/")) return `scripts/${normalized.split("/")[1] || "root"}`;
  return "other";
}

export function listTrackedSourceFiles(sourceView) {
  return sourceView.listFiles().map(normalize).filter((file) => {
    if (!file || isIgnored(file) || !SOURCE_EXTENSIONS.has(path.posix.extname(file))) return false;
    return SOURCE_ROOTS.some((sourceRoot) => file === sourceRoot || file.startsWith(`${sourceRoot}/`));
  });
}

export function resolveImport(importer, specifier, files) {
  const normalizedImporter = normalize(importer);
  let base = null;
  if (specifier.startsWith("@/") && normalizedImporter.startsWith("apps/web/")) {
    base = `apps/web/src/${specifier.slice(2)}`;
  } else if (specifier.startsWith(".")) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(normalizedImporter), specifier));
  }
  if (!base) return null;
  const candidates = [base, ...[...SOURCE_EXTENSIONS].map((extension) => `${base}${extension}`), ...[...SOURCE_EXTENSIONS].map((extension) => `${base}/index${extension}`)];
  return candidates.find((candidate) => files.has(candidate)) ?? null;
}

function importSpecifiers(content) {
  const patterns = [
    /\bfrom[ \t]+["']([^"']+)["']/g,
    /\bimport[ \t]+["']([^"']+)["']/g,
    /\bimport[ \t]*\([ \t]*["']([^"']+)["']/g,
    /\brequire[ \t]*\([ \t]*["']([^"']+)["']/g,
  ];
  return patterns.flatMap((pattern) => [...content.matchAll(pattern)].map((match) => match[1]));
}

export function readSourceFiles(sourceView, files) {
  const records = new Map();
  for (const file of files) {
    const content = sourceView.readText(file);
    const generated = isGeneratedFile(file, content);
    records.set(file, {
      file,
      domain: sourceDomain(file),
      kind: isTestFile(file) ? "test" : generated ? "generated" : "runtime",
      lines: countPhysicalLines(content),
      imports: importSpecifiers(content),
    });
  }
  return records;
}

export function directTestAssociations(records) {
  const fileSet = new Set(records.keys());
  const importedByTests = new Map();
  for (const record of records.values()) {
    if (record.kind !== "test") continue;
    for (const specifier of record.imports) {
      const target = resolveImport(record.file, specifier, fileSet);
      if (!target || records.get(target)?.kind !== "runtime") continue;
      importedByTests.set(target, (importedByTests.get(target) ?? 0) + 1);
    }
  }

  const testsByStem = new Set();
  for (const file of fileSet) {
    if (records.get(file)?.kind !== "test") continue;
    const normalized = file.replace(/\.(?:test|spec)(?:\.[^.]+)*\.(?=[^.]+$)/i, ".");
    testsByStem.add(normalized);
  }
  const associated = new Set(importedByTests.keys());
  for (const record of records.values()) {
    if (record.kind !== "runtime") continue;
    const extension = path.posix.extname(record.file);
    const stem = record.file.slice(0, -extension.length);
    const candidates = [...fileSet].filter((file) => file.startsWith(`${stem}.test.`) || file.startsWith(`${stem}.spec.`) || file.startsWith(`${stem}/__tests__/`));
    if (candidates.some((candidate) => records.get(candidate)?.kind === "test") || testsByStem.has(record.file)) associated.add(record.file);
  }
  return { associated, importedByTests };
}
