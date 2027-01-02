import { createHash } from "node:crypto";
import { normalizeQualityDirectory } from "./quality-directory-selection.mjs";

// Selection identity describes the requested scope, independent of the audit
// SHA, execution options, selector order and the producer's reference corpus.
export function qualityExportSelection(args) {
  try { return parseQualityExportSelection(args); }
  catch { return null; }
}

function parseQualityExportSelection(args) {
  const profile = args.find((arg) => !arg.startsWith("--"));
  if (!profile || !/^[a-z0-9][a-z0-9-]*$/.test(profile)) return null;
  const directories = new Set();
  const files = new Set();
  let scope = "all", baseRef = null, changed = profile === "changed", explicitFiles = false;
  for (const arg of args) {
    if (arg === profile || ["--json", "--strict", "--measure"].includes(arg)) continue;
    if (arg.startsWith("--scope=")) {
      scope = arg.slice(8);
      if (!["all", "web", "mobile", "node", "python", "sql"].includes(scope)) return null;
    } else if (arg.startsWith("--dir=")) directories.add(normalizeQualityDirectory(arg.slice(6)));
    else if (arg.startsWith("--files=") || arg.startsWith("--file=")) {
      explicitFiles = true;
      const selected = arg.slice(arg.indexOf("=") + 1).split(",").filter(Boolean)
        .map((raw) => raw.replaceAll("\\", "/").replace(/^\.\//, ""));
      if (selected.some((file) => !file || file.includes("\0") || file.startsWith("/")
        || /^[A-Za-z]:/.test(file) || file.split("/").includes(".."))) return null;
      for (const file of selected) files.add(file);
    } else if (arg === "--changed") changed = true;
    else if (arg.startsWith("--base-ref=")) { baseRef = arg.slice(11); if (!baseRef) return null; changed = true; }
    else return null;
  }
  if (baseRef === "HEAD") baseRef = null;
  const roots = [...directories].sort().filter((dir, index, all) => !all.some((parent, other) => other !== index
    && (parent === "." || dir.startsWith(`${parent}/`))));
  const selectedFiles = [...files].sort().filter((file) => !roots.some((dir) => dir === "." || file.startsWith(`${dir}/`)));
  const scoped = changed || scope !== "all" || roots.length > 0 || explicitFiles;
  if (!scoped) return null;
  return { profile, scope, directories: roots, files: selectedFiles, emptyFiles: explicitFiles && !files.size && !roots.length,
    changed, baseRef };
}

export function qualitySelectionDigest(selection) {
  return selection ? createHash("sha256").update(JSON.stringify(selection)).digest("hex") : null;
}

// Canonical npm audit commands. The export runner forwards the original CLI.
export const AUDIT_COMMANDS = Object.freeze({
  "audit:gitnexus": ["scripts/audits/audit-gitnexus.mjs"],
  "audit:gitnexus:cycles": ["scripts/audits/audit-gitnexus.mjs", "--cycles"],
  "audit:vercel": ["scripts/audits/audit-family.mjs", "vercel"],
  "audit:security": ["scripts/audits/audit-family.mjs", "security"],
  "audit:supabase": ["scripts/audits/audit-family.mjs", "supabase"],
  "audit:product": ["scripts/audits/audit-family.mjs", "product"],
  "audit:repository": ["scripts/audits/audit-family.mjs", "repository"],
  "audit:science": ["scripts/audits/audit-family.mjs", "science"],
  "audit:sql-catalog": ["scripts/reports/generate-sql-catalog.mjs"],
  "audit:runtime-hazards": ["scripts/audits/runtime-hazards-audit.mjs"],
  "audit:mobile-api-discovery": ["scripts/reports/mobile-api-discovery.mjs"],
  "audit:operations-discovery": ["scripts/reports/generate-operations-discovery.mjs"],
  "audit:repository-tree": ["scripts/ci/run-powershell.mjs", "--core", "scripts/audits/audit-repository-tree.ps1"],
  "audit:quality": ["--max-old-space-size=6144", "scripts/audits/run-quality-audit.mjs"],
  "audit:supabase-migration-trees": ["scripts/audits/audit-supabase-migration-trees.mjs"],
});

export function auditExportIdentity(name, args) {
  const family = name.slice("audit:".length);
  let base = family.replaceAll(":", "-");
  const remaining = [...args];
  if (["quality", "vercel", "security", "supabase", "product", "repository", "science"].includes(family)) {
    const operation = remaining.find((arg) => !arg.startsWith("--"));
    if (operation) {
      base += /^[a-z0-9][a-z0-9-]{0,60}$/.test(operation) ? `-${operation}` : "-invalid";
      remaining.splice(remaining.indexOf(operation), 1);
    }
  }
  if (family === "quality" && args.some((arg) => /^--(?:dir|files|file|base-ref)=|^--changed$/.test(arg))) {
    const selection = qualityExportSelection(args);
    if (selection) {
      if (selection.scope !== "all") base += `-${selection.scope}`;
      return `${base}-${qualitySelectionDigest(selection).slice(0, 16)}`;
    }
  }
  const scope = remaining.findLast((arg) => arg.startsWith("--scope="));
  if (scope && /^--scope=(web|mobile|node|python|sql|all)$/.test(scope) && scope !== "--scope=all") base += `-${scope.slice(8)}`;
  const selectors = remaining.filter((arg) => !["--json", "--strict", "--measure", "--help", "--list"].includes(arg)
    && !/^--scope=(web|mobile|node|python|sql|all)$/.test(arg));
  if (selectors.length) {
    const digest = createHash("sha256").update(JSON.stringify(selectors)).digest("hex").slice(0, 12);
    base += `-${digest}`;
  }
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(base)) throw new Error("Identité d’audit invalide.");
  return base;
}
