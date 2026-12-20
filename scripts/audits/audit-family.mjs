#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCommandWithTimeout } from "../ci/validation-process.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const AUDIT_TIMEOUT_MS = 600_000;
const surface = (name) => ["scripts/audits/audit-vercel-surface.mjs", `list-${name}`];

// Each entry delegates to the existing owner and preserves its argument contract.
export const AUDIT_FAMILIES = Object.freeze({
  vercel: {
    ...Object.fromEntries(["api-routes", "dynamic-pages", "force-dynamic", "revalidate-zero", "no-store", "cookies", "headers", "auth", "heavy-imports", "polling", "external-fetches"].map((name) => [name, surface(name)])),
    quota: ["scripts/audits/audit-vercel-quota.mjs", "--report-only"],
    ci: ["scripts/audits/audit-vercel-ci.mjs"],
  },
  supabase: {
    quota: ["apps/web/scripts/supabase-quota-audit.mjs"],
    "migration-trees": ["scripts/audits/audit-supabase-migration-trees.mjs"],
  },
  security: {
    "clerk-supabase": ["scripts/audits/audit-clerk-supabase.mjs"],
  },
  product: {
    surface: ["scripts/audits/generate-product-surface-audit.mjs", "--ref=HEAD"],
  },
  repository: {
    architecture: ["scripts/reports/architecture-audit.mjs", "--ref=HEAD"],
    "import-graph": ["scripts/reports/generate-architecture-import-graph.mjs"],
    modularity: ["scripts/reports/generate-modularity-radar.mjs", "--ref=HEAD"],
    documentation: ["scripts/audits/documentation-maintainability.mjs"],
    "route-drift": ["scripts/checks/check-pages-site-route-drift.mjs"],
    "heavy-files": ["scripts/reports/analyze-heavy-files.mjs"],
    "dead-code": ["node_modules/knip/bin/knip.js", "--config", "scripts/knip.json", "--no-progress", "--reporter", "compact"],
    tree: ["scripts/ci/run-powershell.mjs", "--core", "scripts/audits/audit-repository-tree.ps1"],
    "tree-self-test": ["scripts/ci/run-powershell.mjs", "--core", "scripts/audits/audit-repository-tree.ps1", "-SelfTestOnly"],
  },
  science: {
    "quiz-quality": ["scripts/audits/audit-quiz-quality.mjs"],
    "quiz-sources": ["scripts/audits/audit-quiz-sources.mjs"],
    "plastic-origins": ["scripts/audits/audit-plastic-origins.mjs", "--source-dir", "artifacts/plastic-origins-audit", "--report", "artifacts/plastic-origins-audit/quality-report.json"],
  },
});

export function resolveAuditCommand(family, operation, args = []) {
  if (args.some((arg) => ["--write", "--write-baseline", "--export"].includes(arg))) return null;
  const command = Object.hasOwn(AUDIT_FAMILIES, family) && Object.hasOwn(AUDIT_FAMILIES[family], operation)
    ? AUDIT_FAMILIES[family][operation] : null;
  if (!command) return null;
  const [entry, ...defaults] = command;
  const nodeFlags = family === "science" && operation.startsWith("quiz-") ? ["--experimental-strip-types"] : [];
  const options = args.some((arg) => arg.startsWith("--ref=")) ? defaults.filter((arg) => !arg.startsWith("--ref=")) : defaults;
  return [...nodeFlags, path.resolve(root, entry), ...options, ...args];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [family, operation, ...args] = process.argv.slice(2);
  const command = resolveAuditCommand(family, operation, args);
  if (!command) {
    const operations = Object.hasOwn(AUDIT_FAMILIES, family) ? Object.keys(AUDIT_FAMILIES[family]).join(", ") : null;
    console.error(["--write", "--write-baseline", "--export"].some((flag) => args.includes(flag))
      ? "Les opérations d’écriture utilisent leurs commandes dédiées."
      : operations ? `Audit ${family} disponible pour ${operations}.` : `Familles disponibles ${Object.keys(AUDIT_FAMILIES).join(", ")}.`);
    process.exitCode = 2;
  } else {
    const result = await runCommandWithTimeout({
      command: { executable: process.execPath, args: command }, cwd: root, timeoutMs: AUDIT_TIMEOUT_MS,
      onStderr: (text) => process.stderr.write(text),
    });
    if (result.error) console.error(result.error.message);
    if (result.timedOut) console.error(`Audit ${family}/${operation} interrompu après ${AUDIT_TIMEOUT_MS} ms.`);
    process.exitCode = result.exitCode ?? 1;
  }
}
