import { createHash } from "node:crypto";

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
  const scope = remaining.find((arg) => arg.startsWith("--scope="));
  if (scope && /^--scope=(web|mobile|node|python|sql|all)$/.test(scope) && scope !== "--scope=all") base += `-${scope.slice(8)}`;
  const selectors = remaining.filter((arg) => !["--json", "--strict", "--help", "--list"].includes(arg)
    && !/^--scope=(web|mobile|node|python|sql|all)$/.test(arg));
  if (selectors.length) {
    const digest = createHash("sha256").update(JSON.stringify(selectors)).digest("hex").slice(0, 12);
    base += `-${digest}`;
  }
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(base)) throw new Error("Identité d’audit invalide.");
  return base;
}
