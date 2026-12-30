import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  ARTIFACT_AD_HOC_RETENTION_POLICY,
  ARTIFACT_FAMILY_POLICIES,
  ARTIFACT_LEGACY_RETENTION_POLICIES,
  ARTIFACT_TEMP_RETENTION_POLICY,
  PUBLICATION_ARCHIVE_KEEP_RECENT_SHA_COUNT,
  PUBLICATION_ARCHIVE_RETENTION_MS,
} from "../ci/artifact-storage-policy.mjs";
import * as safePathTools from "../ci/safe-paths.mjs";
import { getArtifactReservationSummary } from "../ci/candidate-lifecycle.mjs";

const assertSafeDirectoryRoot = safePathTools.assertSafeDirectoryRoot ?? safePathTools.default?.assertSafeDirectoryRoot;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const readFileNoFollowSync = safePathTools.readFileNoFollowSync ?? safePathTools.default?.readFileNoFollowSync;
const RAW_PLAYWRIGHT_PATHS = Object.freeze(["artifacts/playwright/results", "artifacts/playwright/report", "artifacts/playwright/results.json"]);
const MAX_DIAGNOSTIC_BYTES = 8 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const QUALITY_AUDIT_ROOT = "artifacts/quality-audits";
const QUALITY_AUDIT_FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}--[A-Za-z0-9_-]{1,128}--(?:manifest\.json|report\.json|summary\.md)$/;
const QUALITY_PROJECTION_FILE_PATTERN = /^quality-index--[A-Za-z0-9_-]{1,128}--(?:index\.json|summary\.md|bundle\.zip)$/;
const QUALITY_AUDIT_MANIFEST_BYTES = 1024 * 1024;
const QUALITY_AUDIT_REPORT_BYTES = 16 * 1024 * 1024;
const ROOT_FAMILY_ENTRY_NAMES = Object.freeze([
  "quality-structure", "audit-runs", "architecture-import-graph", "repository-inventory",
  "quality-hardening", "classification-comparison",
]);

function artifactEntry(root, relative, tracked, references, diagnostics, label, helpers) {
  try {
    const tree = helpers.treeInfo(root, relative);
    if (helpers.isTracked(relative, tracked) || tree.files.some((file) => helpers.isTracked(file.relativePath, tracked))) {
      diagnostics.push(`${label}_TRACKED:${relative}`);
      return { relative, tree, pinned: true };
    }
    if (references.includes(relative) || tree.files.some((file) => references.includes(file.relativePath))) {
      diagnostics.push(`${label}_REFERENCED:${relative}`);
      return { relative, tree, pinned: true };
    }
    return { relative, tree, pinned: false };
  } catch (error) {
    diagnostics.push(`${label}_PRESERVED:${relative}:${error.message}`);
    return null;
  }
}

function lruEntryPlans(items, policy, now, label) {
  const maximumEntries = policy.maximumFiles ?? policy.maximumEntries ?? policy.maximumRunsPerType ?? Number.MAX_SAFE_INTEGER;
  const retentionMs = Number(policy.retentionDays ?? 0) * DAY_MS;
  const maximumBytes = policy.maximumRetainedBytes ?? Number.MAX_SAFE_INTEGER;
  const ordered = items.toSorted((left, right) => right.tree.newestMtime - left.tree.newestMtime || left.relative.localeCompare(right.relative));
  const plans = [];
  let retainedEntries = 0;
  let retainedBytes = 0;
  for (const item of ordered) {
    if (item.pinned) {
      retainedEntries += 1;
      retainedBytes += item.tree.bytes;
      continue;
    }
    const expired = retentionMs > 0 && now - item.tree.newestMtime >= retentionMs;
    const overEntryLimit = retainedEntries >= maximumEntries;
    const overByteLimit = retainedBytes + item.tree.bytes > maximumBytes;
    if (expired || overEntryLimit || overByteLimit) {
      plans.push({ kind: label, paths: [item.relative], bytes: item.tree.bytes, fingerprints: [item.tree.fingerprint], files: item.tree.files.length });
    } else {
      retainedEntries += 1;
      retainedBytes += item.tree.bytes;
    }
  }
  return plans;
}

const FAMILY_ENTRY_PATTERNS = Object.freeze({
  "quality-analysis-cache": { files: /^import-graph-[a-f0-9]{64}\.json$/i },
  "quality-structure": { directories: /^[a-f0-9]{40}$/i, files: /^[a-f0-9]{40}\.zip$/i },
  "architecture-import-graph": { directories: /^[a-f0-9]{40}$/i, files: /^architecture-import-graph.*\.(?:json|mjs|txt|patch)$/i },
  "audit-runs": { directories: /^[a-f0-9]{40}$/i },
  "repository-inventory": { directories: /^\d{8}-\d{6}$/ },
  "quality-hardening": { directories: /^(?:\d{8}(?:T\d{6,})?|mutation(?:-[A-Za-z0-9_-]+)?)$/ },
  "classification-comparison": { files: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.json$/i },
});

function familyEntryMatches(family, entry) {
  if (entry.isSymbolicLink()) return false;
  const patterns = FAMILY_ENTRY_PATTERNS[family];
  return Boolean(patterns && ((entry.isFile() && patterns.files?.test(entry.name))
    || (entry.isDirectory() && patterns.directories?.test(entry.name))));
}

function rootFamilyPlans(root, family, tracked, references, diagnostics, now, helpers) {
  const policy = ARTIFACT_FAMILY_POLICIES[family] ?? ARTIFACT_LEGACY_RETENTION_POLICIES[family];
  if (!policy) return [];
  const relativeRoot = `artifacts/${family}`;
  const status = helpers.pathStatus(root, relativeRoot);
  if (status.unsafe) { diagnostics.push(`ARTIFACT_FAMILY_UNSAFE_ROOT:${family}`); return []; }
  if (!status.exists) return [];
  const absoluteRoot = resolvePathWithinRoot(root, relativeRoot, { label: `${family} retention root` });
  try { assertSafeDirectoryRoot(absoluteRoot, { label: `${family} retention root` }); }
  catch (error) { diagnostics.push(`ARTIFACT_FAMILY_PRESERVED:${family}:${error.message}`); return []; }
  const items = [];
  try {
    for (const entry of fs.readdirSync(absoluteRoot, { withFileTypes: true })) {
      if (!familyEntryMatches(family, entry)) continue;
      const item = artifactEntry(root, `${relativeRoot}/${entry.name}`, tracked, references, diagnostics, `ARTIFACT_FAMILY_${family.toUpperCase().replaceAll("-", "_")}`, helpers);
      if (item) items.push(item);
    }
  } catch (error) { diagnostics.push(`ARTIFACT_FAMILY_PRESERVED:${family}:${error.message}`); return []; }
  return lruEntryPlans(items, policy, now, `artifact-family:${family}`);
}

function auditExportGroup(name) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,160}\.zip$/i.test(name)) return null;
  return name.replace(/-[a-f0-9]{12,64}(?=\.zip$)/i, "");
}

function auditExportPlans(root, tracked, references, diagnostics, now, helpers) {
  const relativeRoot = "artifacts/audit-exports/latest";
  const status = helpers.pathStatus(root, relativeRoot);
  if (!status.exists) return [];
  if (status.unsafe) { diagnostics.push("AUDIT_EXPORT_UNSAFE_ROOT"); return []; }
  const absoluteRoot = resolvePathWithinRoot(root, relativeRoot, { label: "audit export root" });
  try { assertSafeDirectoryRoot(absoluteRoot, { label: "audit export root" }); }
  catch (error) { diagnostics.push(`AUDIT_EXPORTS_PRESERVED:${error.message}`); return []; }
  const groups = new Map();
  try {
    for (const entry of fs.readdirSync(absoluteRoot, { withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      const key = auditExportGroup(entry.name);
      if (!key) continue;
      const item = artifactEntry(root, `${relativeRoot}/${entry.name}`, tracked, references, diagnostics, "AUDIT_EXPORT", helpers);
      if (!item) continue;
      const items = groups.get(key) ?? [];
      items.push(item);
      groups.set(key, items);
    }
  } catch (error) { diagnostics.push(`AUDIT_EXPORTS_PRESERVED:${error.message}`); return []; }
  return [...groups.values()].flatMap((items) => lruEntryPlans(items, ARTIFACT_LEGACY_RETENTION_POLICIES["audit-exports"], now, "artifact-family:audit-exports"));
}

function adhocRootGroup(name) {
  if (/^\.\.lifecycle\.lock\.remove-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(name)) return "lifecycle-lock-remove";
  if (/^architecture-import-graph.*\.(?:json|mjs|txt|patch)$/i.test(name)) return "architecture-import-graph";
  if (name === "tmp") return "tmp";
  if (/^sql-proof-.+/i.test(name)) return "sql-proof";
  if (/^supabase-proof-.+/i.test(name)) return "supabase-proof";
  if (/^lot.*-.+/i.test(name)) return "lot";
  if (/^ci-run-.+/i.test(name)) return "ci-run";
  if (/^ci-evidence-.+/i.test(name)) return "ci-evidence";
  return null;
}

function adhocRootPlans(root, tracked, references, diagnostics, now, helpers) {
  const groups = new Map();
  const artifactsRoot = path.join(root, "artifacts");
  try {
    for (const entry of fs.readdirSync(artifactsRoot, { withFileTypes: true })) {
      const group = adhocRootGroup(entry.name);
      if (!group || entry.isSymbolicLink()) continue;
      const relative = `artifacts/${entry.name}`;
      const item = artifactEntry(root, relative, tracked, references, diagnostics, group.toUpperCase().replaceAll("-", "_"), helpers);
      if (!item) continue;
      const items = groups.get(group) ?? [];
      items.push(item);
      groups.set(group, items);
    }
  } catch (error) { diagnostics.push(`ADHOC_ROOT_PRESERVED:${error.message}`); return []; }
  return [...groups.entries()].flatMap(([group, items]) => lruEntryPlans(items,
    group === "tmp" || group === "lifecycle-lock-remove" ? ARTIFACT_TEMP_RETENTION_POLICY
      : ARTIFACT_LEGACY_RETENTION_POLICIES[group] ?? ARTIFACT_FAMILY_POLICIES[group] ?? ARTIFACT_AD_HOC_RETENTION_POLICY,
    now, `artifact-adhoc:${group}`));
}

function validationSubdirectoryPlans(root, tracked, references, diagnostics, now, helpers) {
  const plans = [];
  for (const [family, policy] of [["targeted-coverage", ARTIFACT_FAMILY_POLICIES.validation], ["pages-site-captures", { ...ARTIFACT_FAMILY_POLICIES.validation, retentionDays: 7, maximumRunsPerType: 3 }]]) {
    const relativeRoot = `artifacts/validation/${family}`;
    const status = helpers.pathStatus(root, relativeRoot);
    if (!status.exists) continue;
    if (status.unsafe) { diagnostics.push(`VALIDATION_FAMILY_UNSAFE_ROOT:${family}`); continue; }
    const absoluteRoot = resolvePathWithinRoot(root, relativeRoot, { label: `${family} retention root` });
    try { assertSafeDirectoryRoot(absoluteRoot, { label: `${family} retention root` }); }
    catch (error) { diagnostics.push(`VALIDATION_FAMILY_PRESERVED:${family}:${error.message}`); continue; }
    const items = [];
    try {
      for (const entry of fs.readdirSync(absoluteRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        const item = artifactEntry(root, `${relativeRoot}/${entry.name}`, tracked, references, diagnostics, `VALIDATION_${family.toUpperCase().replaceAll("-", "_")}`, helpers);
        if (item) items.push(item);
      }
    } catch (error) { diagnostics.push(`VALIDATION_FAMILY_PRESERVED:${family}:${error.message}`); continue; }
    plans.push(...lruEntryPlans(items, policy, now, `validation:${family}`));
  }
  return plans;
}

function parseQualityAuditJson(root, relative, maximumBytes) {
  try {
    const absolute = resolvePathWithinRoot(root, relative, { label: "quality audit artifact" });
    return JSON.parse(readFileNoFollowSync(absolute, { maxBytes: maximumBytes, label: "quality audit artifact" }).bytes.toString("utf8"));
  } catch { return null; }
}

function qualityAuditRun(root, sha, entries) {
  const files = new Set(entries.filter((entry) => entry.isFile() && !entry.isSymbolicLink()).map((entry) => entry.name));
  const allManifests = [...files].flatMap((name) => {
    const match = /^all--([A-Za-z0-9_-]{1,128})--manifest\.json$/.exec(name);
    if (!match) return [];
    const manifest = parseQualityAuditJson(root, `${QUALITY_AUDIT_ROOT}/${sha}/${name}`, QUALITY_AUDIT_MANIFEST_BYTES);
    if (manifest?.schemaVersion !== 1 || manifest.audit !== "all" || typeof manifest.auditedHead !== "string" || manifest.auditedHead.toLowerCase() !== sha.toLowerCase()
      || manifest.runId !== match[1] || !Number.isFinite(Date.parse(manifest.generatedAt))) return [];
    return [{ runId: match[1], manifest, generatedAt: Date.parse(manifest.generatedAt) }];
  });
  return allManifests.flatMap((all) => {
    const reportName = `all--${all.runId}--report.json`;
    const summaryName = `all--${all.runId}--summary.md`;
    if (!files.has(reportName) || !files.has(summaryName)) return [];
    const report = parseQualityAuditJson(root, `${QUALITY_AUDIT_ROOT}/${sha}/${reportName}`, QUALITY_AUDIT_REPORT_BYTES);
    if (typeof report?.status !== "string" || !Array.isArray(report.audits) || report.audits.length === 0 || report.status !== all.manifest.status) return [];
    const complete = report.audits.every((audit) => {
      if (typeof audit?.audit !== "string" || typeof audit.status !== "string") return false;
      const manifestName = `${audit.audit}--${all.runId}--manifest.json`;
      const reportArtifactName = `${audit.audit}--${all.runId}--report.json`;
      const summaryArtifactName = `${audit.audit}--${all.runId}--summary.md`;
      if (!files.has(manifestName) || !files.has(reportArtifactName) || !files.has(summaryArtifactName)) return false;
      const manifest = parseQualityAuditJson(root, `${QUALITY_AUDIT_ROOT}/${sha}/${manifestName}`, QUALITY_AUDIT_MANIFEST_BYTES);
      return manifest?.schemaVersion === 1 && manifest.audit === audit.audit && typeof manifest.auditedHead === "string" && manifest.auditedHead.toLowerCase() === sha.toLowerCase()
        && manifest.runId === all.runId && manifest.status === audit.status;
    });
    return complete ? [{ sha, runId: all.runId, generatedAt: all.generatedAt }] : [];
  });
}

function activeQualityAuditShas(root, entries, diagnostics) {
  const active = new Set();
  for (const entry of entries) {
    const marker = /^\.active-([a-f0-9]{40})--[A-Za-z0-9_-]{1,128}\.json$/i.exec(entry.name);
    if (!marker || entry.isSymbolicLink()) continue;
    const owner = parseQualityAuditJson(root, `${QUALITY_AUDIT_ROOT}/${entry.name}`, QUALITY_AUDIT_MANIFEST_BYTES);
    if (!Number.isInteger(owner?.pid) || owner.pid <= 0 || owner.hostname !== os.hostname()) {
      active.add(marker[1].toLowerCase());
      diagnostics.push(`QUALITY_AUDIT_OWNER_UNKNOWN:${marker[1]}`);
      continue;
    }
    try { process.kill(owner.pid, 0); active.add(marker[1].toLowerCase()); }
    catch (error) { if (error?.code !== "ESRCH" && error?.code !== "ENOENT") active.add(marker[1].toLowerCase()); }
  }
  return active;
}

function qualityAuditCandidate(root, entry, tracked, references, diagnostics, activeShas, helpers) {
  if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-f0-9]{40}$/i.test(entry.name)) return null;
  const relative = `${QUALITY_AUDIT_ROOT}/${entry.name}`;
  const item = artifactEntry(root, relative, tracked, references, diagnostics, "QUALITY_AUDIT", helpers);
  if (!item || item.pinned || activeShas.has(entry.name.toLowerCase())) return null;
  let children;
  try { children = fs.readdirSync(path.join(root, relative), { withFileTypes: true }); }
  catch (error) { diagnostics.push(`QUALITY_AUDIT_PRESERVED:${relative}:${error.message}`); return null; }
  if (!children.length || children.some((child) => child.isSymbolicLink()
    || !child.isFile() || (!QUALITY_AUDIT_FILE_PATTERN.test(child.name) && !QUALITY_PROJECTION_FILE_PATTERN.test(child.name)))) {
    diagnostics.push(`QUALITY_AUDIT_UNKNOWN_CONTENT:${relative}`);
    return null;
  }
  const runs = qualityAuditRun(root, entry.name, children);
  if (!runs.length) { diagnostics.push(`QUALITY_AUDIT_INCOMPLETE:${relative}`); return null; }
  return { ...item, sha: entry.name, latestCompleteAt: Math.max(...runs.map((run) => run.generatedAt)) };
}

function qualityAuditPlans(root, now, tracked, references, diagnostics, helpers) {
  const relativeRoot = QUALITY_AUDIT_ROOT;
  const rootStatus = helpers.pathStatus(root, relativeRoot);
  if (!rootStatus.exists) return [];
  if (rootStatus.unsafe) { diagnostics.push("QUALITY_AUDITS_UNSAFE_ROOT"); return []; }
  const absoluteRoot = resolvePathWithinRoot(root, relativeRoot, { label: "quality audit retention root" });
  try { assertSafeDirectoryRoot(absoluteRoot, { label: "quality audit retention root" }); }
  catch (error) { diagnostics.push(`QUALITY_AUDITS_PRESERVED:${error.message}`); return []; }
  if (helpers.pathStatus(root, `${relativeRoot}/.retention.lock`).exists) {
    diagnostics.push("QUALITY_AUDITS_RETENTION_LOCK_ACTIVE");
    return [];
  }
  let entries;
  try { entries = fs.readdirSync(absoluteRoot, { withFileTypes: true }); }
  catch (error) { diagnostics.push(`QUALITY_AUDITS_PRESERVED:${error.message}`); return []; }
  const activeShas = activeQualityAuditShas(root, entries, diagnostics);
  const candidates = entries.flatMap((entry) => {
    const candidate = qualityAuditCandidate(root, entry, tracked, references, diagnostics, activeShas, helpers);
    return candidate ? [candidate] : [];
  });
  const ordered = candidates.toSorted((left, right) => right.latestCompleteAt - left.latestCompleteAt || left.sha.localeCompare(right.sha));
  const policy = ARTIFACT_FAMILY_POLICIES["quality-audits"];
  let retainedEntries = 0;
  let retainedBytes = 0;
  const keepRecent = new Set(ordered.slice(0, policy.retainRecentShaCount).map((item) => item.sha.toLowerCase()));
  const plans = [];
  for (const item of ordered) {
    const expired = now - item.latestCompleteAt >= policy.retentionDays * DAY_MS;
    const overEntryLimit = retainedEntries >= policy.maximumRunsPerType;
    const overByteLimit = retainedBytes + item.tree.bytes > policy.maximumRetainedBytes;
    if (keepRecent.has(item.sha.toLowerCase()) || (!expired && !overEntryLimit && !overByteLimit)) {
      retainedEntries += 1;
      retainedBytes += item.tree.bytes;
    } else {
      plans.push({ kind: "quality-audit", paths: [item.relative], bytes: item.tree.bytes, fingerprints: [item.tree.fingerprint], files: item.tree.files.length });
    }
  }
  return plans;
}

export function managedArtifactPlans(root, now, tracked, references, diagnostics, helpers) {
  const plans = [];
  for (const family of ROOT_FAMILY_ENTRY_NAMES) plans.push(...rootFamilyPlans(root, family, tracked, references, diagnostics, now, helpers));
  plans.push(...rootFamilyPlans(root, "quality-analysis-cache", tracked, references, diagnostics, now, helpers));
  plans.push(...auditExportPlans(root, tracked, references, diagnostics, now, helpers));
  plans.push(...validationSubdirectoryPlans(root, tracked, references, diagnostics, now, helpers));
  plans.push(...adhocRootPlans(root, tracked, references, diagnostics, now, helpers));
  plans.push(...qualityAuditPlans(root, now, tracked, references, diagnostics, helpers));
  return plans;
}

function collectLogTree(absolute, relative, depth, files, diagnostics) {
  const stat = fs.lstatSync(absolute);
  if (stat.isSymbolicLink()) { diagnostics.push(`ORDINARY_LOG_LINK_PRESERVED:${relative}`); return; }
  if (stat.isFile()) { if (/\.log$/i.test(path.basename(relative))) files.push(relative); return; }
  if (!stat.isDirectory() || depth < 0) return;
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) { diagnostics.push(`ORDINARY_LOG_LINK_PRESERVED:${relative}/${entry.name}`); continue; }
    if (relative === "artifacts" && entry.isDirectory() && !["qa", "logs", "reports"].includes(entry.name)) continue;
    if (relative === "artifacts/reports" && entry.isDirectory() && entry.name !== "quality") continue;
    if (relative === "artifacts/reports/quality" && entry.isDirectory() && entry.name !== "qa") continue;
    collectLogTree(path.join(absolute, entry.name), `${relative}/${entry.name}`, depth - 1, files, diagnostics);
  }
}

function collectArtifactLogTargets(root, diagnostics, helpers) {
  const logFiles = [];
  const artifactsRoot = path.join(root, "artifacts");
  helpers.assertSafeDirectoryRoot(artifactsRoot, { label: "artifacts root" });
  for (const entry of fs.readdirSync(artifactsRoot, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) { diagnostics.push(`ORDINARY_LOG_LINK_PRESERVED:${entry.name}`); continue; }
    if (entry.isFile() && /\.log$/i.test(entry.name)) logFiles.push(`artifacts/${entry.name}`);
    else if (entry.isDirectory() && ["qa", "logs", "reports"].includes(entry.name)) collectLogTree(path.join(artifactsRoot, entry.name), `artifacts/${entry.name}`, 7, logFiles, diagnostics);
    else if (entry.isDirectory() && entry.name === "quality-audits") {
      for (const sha of fs.readdirSync(path.join(artifactsRoot, entry.name), { withFileTypes: true })) {
        if (!sha.isDirectory() || sha.isSymbolicLink() || !/^[a-f0-9]{40}$/i.test(sha.name)) continue;
        const shaPath = path.join(artifactsRoot, entry.name, sha.name);
        for (const artifact of fs.readdirSync(shaPath, { withFileTypes: true })) {
          if (artifact.isFile() && !artifact.isSymbolicLink() && /^quality-full-.+\.log$/i.test(artifact.name)) logFiles.push(`artifacts/quality-audits/${sha.name}/${artifact.name}`);
        }
      }
    }
  }
  return logFiles;
}

function protectedPublicationShas(root, helpers) {
  const protectedShas = new Set();
  for (const ref of ["HEAD", "refs/remotes/origin/main"]) {
    try { protectedShas.add(execFileSync(helpers.gitExecutable(), ["rev-parse", "--verify", ref + "^{commit}"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().toLowerCase()); }
    catch { /* an absent remote ref is not a proof owner */ }
  }
  return protectedShas;
}

function validPublicationProof(family, root, entry, relativeRoot, relative, proofValidators, diagnostics) {
  if (family === "duplication-publication") {
    try { proofValidators.duplication({ repositoryRoot: root, candidateSha: entry.name, publicationRoot: path.join(root, relativeRoot) }); return true; }
    catch { return false; }
  }
  let foreignProofSha = null;
  for (const scope of ["web", "mobile", "node", "python"]) {
    try {
      const validated = proofValidators.coverage({ repositoryRoot: root, candidateSha: entry.name, scope, publicationRoot: path.join(root, relativeRoot) });
      const proofSha = String(validated?.proof?.candidateSha ?? "").toLowerCase();
      const proofRoot = path.resolve(validated?.root ?? "");
      const archiveRoot = path.resolve(root, relative);
      if (proofSha === entry.name.toLowerCase() && proofRoot.startsWith(`${archiveRoot}${path.sep}`)) return true;
      foreignProofSha = proofSha || "UNKNOWN";
    } catch { /* absent or invalid scope proofs do not establish an archive contract */ }
  }
  if (foreignProofSha) diagnostics.push(`PUBLICATION_ARCHIVE_PROOF_OUTSIDE_ARCHIVE:${relative}:${foreignProofSha}`);
  return false;
}

function publicationArchive(root, family, entry, tracked, references, diagnostics, proofValidators, helpers) {
  const relativeRoot = `artifacts/${family}`;
  if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-f0-9]{40}$/i.test(entry.name)) {
    diagnostics.push(`PUBLICATION_ARCHIVE_UNKNOWN_ENTRY:${relativeRoot}/${entry.name}`);
    return null;
  }
  const relative = `${relativeRoot}/${entry.name}`;
  if (helpers.isTracked(relative, tracked)) { diagnostics.push(`PUBLICATION_ARCHIVE_TRACKED:${relative}`); return null; }
  if (references?.includes(relative)) { diagnostics.push(`PUBLICATION_ARCHIVE_REFERENCED:${relative}`); return null; }
  try {
    const tree = helpers.treeInfo(root, relative);
    if (!validPublicationProof(family, root, entry, relativeRoot, relative, proofValidators, diagnostics)) {
      diagnostics.push(`PUBLICATION_ARCHIVE_UNVERIFIED:${relative}`);
      return null;
    }
    return { relative, sha: entry.name.toLowerCase(), bytes: tree.bytes, fingerprint: tree.fingerprint, newestMtime: tree.newestMtime };
  } catch (error) { diagnostics.push(`PUBLICATION_ARCHIVE_PRESERVED:${relative}:${error.message}`); return null; }
}

function publicationFamilyPlans(root, family, tracked, references, diagnostics, proofValidators, protectedShas, helpers) {
  const relativeRoot = `artifacts/${family}`;
  const absoluteRoot = path.join(root, relativeRoot);
  if (!fs.existsSync(absoluteRoot)) return [];
  try { helpers.assertSafeDirectoryRoot(absoluteRoot, { label: `${family} archive root` }); }
  catch (error) { diagnostics.push(`PUBLICATION_ARCHIVES_PRESERVED:${family}:${error.message}`); return []; }
  const archives = fs.readdirSync(absoluteRoot, { withFileTypes: true })
    .map((entry) => publicationArchive(root, family, entry, tracked, references, diagnostics, proofValidators, helpers))
    .filter(Boolean).toSorted((left, right) => right.newestMtime - left.newestMtime);
  const policy = ARTIFACT_FAMILY_POLICIES[family];
  const maximumRecent = policy.retainRecentShaCount ?? PUBLICATION_ARCHIVE_KEEP_RECENT_SHA_COUNT;
  let retained = 0;
  let retainedBytes = 0;
  const plans = [];
  for (const archive of archives) {
    if (protectedShas.has(archive.sha)) { diagnostics.push(`PUBLICATION_ARCHIVE_CURRENT_SHA:${archive.relative}`); continue; }
    if (retained < maximumRecent && retainedBytes + archive.bytes <= policy.maximumRetainedBytes) {
      retained += 1;
      retainedBytes += archive.bytes;
      diagnostics.push(`PUBLICATION_ARCHIVE_RECENT:${archive.relative}`);
    } else plans.push({ kind: `${family}-archive`, paths: [archive.relative], bytes: archive.bytes, fingerprints: [archive.fingerprint], files: null });
  }
  return plans;
}

export function publicationArchivePlans(root, tracked, references, diagnostics, proofValidators, helpers) {
  const protectedShas = protectedPublicationShas(root, helpers);
  return ["coverage-publication", "duplication-publication"].flatMap((family) =>
    publicationFamilyPlans(root, family, tracked, references, diagnostics, proofValidators, protectedShas, helpers));
}


export function rawPlaywrightTargets(root, scope, helpers) {
  if (scope === "compact-diagnostics") return [];
  const targets = [];
  for (const relative of RAW_PLAYWRIGHT_PATHS) {
    const status = helpers.pathStatus(root, relative);
    if (!status.exists) continue;
    if (status.unsafe) { targets.push([relative, status]); continue; }
    const absolute = helpers.resolvePathWithinRoot(root, relative, { label: "Playwright report root" });
    const stat = fs.lstatSync(absolute);
    if (!stat.isDirectory()) { targets.push([relative, status]); continue; }
    let entries;
    try { entries = fs.readdirSync(absolute, { withFileTypes: true }); }
    catch { targets.push([relative, { exists: true, unsafe: true }]); continue; }
    if (!entries.length) continue;
    for (const entry of entries) {
      const child = `${relative}/${entry.name}`;
      targets.push([child, { exists: true, unsafe: entry.isSymbolicLink() }]);
    }
  }
  return targets;
}


export function architectureAuditPlans(root, now, tracked, references, diagnostics, keepRecentShaCount, helpers) {
  const relativeRoot = "artifacts/reports/architecture";
  const absoluteRoot = path.join(root, relativeRoot);
  if (!fs.existsSync(absoluteRoot)) return [];
  try { helpers.assertSafeDirectoryRoot(absoluteRoot, { label: "architecture audit root" }); }
  catch (error) { diagnostics.push(`ARCHITECTURE_AUDITS_PRESERVED:${error.message}`); return []; }
  let reservations;
  try {
    reservations = getArtifactReservationSummary(root, "reports").reservationRecords
      .filter((record) => record.type === "architecture");
  } catch (error) {
    diagnostics.push(`ARCHITECTURE_AUDITS_RESERVATIONS_AMBIGUOUS:${error.message}`);
    return [];
  }
  const protectedShas = new Set();
  for (const ref of ["HEAD", "refs/remotes/origin/main"]) {
    try { protectedShas.add(execFileSync(helpers.gitExecutable(), ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().toLowerCase()); }
    catch { /* absent ref */ }
  }
  const candidates = [];
  for (const entry of fs.readdirSync(absoluteRoot, { withFileTypes: true })) {
    const relative = `${relativeRoot}/${entry.name}`;
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-f0-9]{40}$/i.test(entry.name)) {
      diagnostics.push(`ARCHITECTURE_AUDIT_UNKNOWN_ENTRY:${relative}`);
      continue;
    }
    if (helpers.isTracked(relative, tracked)) { diagnostics.push(`ARCHITECTURE_AUDIT_TRACKED:${relative}`); continue; }
    if (references.includes(relative)) { diagnostics.push(`ARCHITECTURE_AUDIT_REFERENCED:${relative}`); continue; }
    if (reservations.some((record) => record.runId.toLowerCase() === entry.name.toLowerCase())) {
      diagnostics.push(`ARCHITECTURE_AUDIT_RESERVED:${relative}`);
      continue;
    }
    try {
      const children = fs.readdirSync(path.join(root, relative), { withFileTypes: true });
      if (children.length !== 1 || children[0].name !== "architecture.json"
        || !children[0].isFile() || children[0].isSymbolicLink()) {
        throw new Error("UNKNOWN_CONTENT_PRESERVED");
      }
      const reportPath = `${relative}/architecture.json`;
      const absoluteReport = helpers.resolvePathWithinRoot(root, reportPath, { label: "architecture audit report" });
      const report = JSON.parse(safePathTools.readFileNoFollowSync(absoluteReport, { maxBytes: Number.MAX_SAFE_INTEGER, label: "architecture audit report" }).bytes.toString("utf8"));
      if (report?.schemaVersion !== 3 || String(report?.sourceSha ?? "").toLowerCase() !== entry.name.toLowerCase()) throw new Error("REPORT_IDENTITY_INVALID");
      const tree = helpers.treeInfo(root, relative);
      candidates.push({ relative, sha: entry.name.toLowerCase(), newestMtime: tree.newestMtime, tree });
    } catch (error) { diagnostics.push(`ARCHITECTURE_AUDIT_UNVERIFIED:${relative}:${error.message}`); }
  }
  const recent = new Set(candidates.toSorted((a, b) => b.newestMtime - a.newestMtime).slice(0, keepRecentShaCount).map((item) => item.sha));
  return candidates.filter((item) => {
    if (protectedShas.has(item.sha)) { diagnostics.push(`ARCHITECTURE_AUDIT_CURRENT_SHA:${item.relative}`); return false; }
    if (recent.has(item.sha)) { diagnostics.push(`ARCHITECTURE_AUDIT_RECENT:${item.relative}`); return false; }
    if (now - item.newestMtime < PUBLICATION_ARCHIVE_RETENTION_MS) { diagnostics.push(`ARCHITECTURE_AUDIT_YOUNGER_THAN_30D:${item.relative}`); return false; }
    return true;
  }).map((item) => ({ kind: "architecture-audit", paths: [item.relative], bytes: item.tree.bytes, fingerprints: [item.tree.fingerprint], files: item.tree.files.length }));
}


export function compactDiagnosticType(root, relativePath, helpers) {
  try {
    const absolute = helpers.resolvePathWithinRoot(root, relativePath, { label: "compact diagnostic metadata" });
    const parsed = JSON.parse(safePathTools.readFileNoFollowSync(absolute, { maxBytes: MAX_DIAGNOSTIC_BYTES, label: "compact diagnostic" }).bytes.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { valid: false, reason: "DIAGNOSTIC_JSON_NOT_OBJECT" };
    }
    const explicitType = typeof parsed.diagnosticType === "string" && parsed.diagnosticType.trim()
      ? parsed.diagnosticType.trim()
      : typeof parsed.type === "string" && parsed.type.trim()
        ? parsed.type.trim()
        : null;
    if (explicitType) return { valid: true, type: explicitType };
    if (typeof parsed.kind === "string" && parsed.kind.trim()) {
      const scope = typeof parsed.execution?.scope === "string" && parsed.execution.scope.trim()
        ? parsed.execution.scope.trim()
        : "default";
      return { valid: true, type: `${parsed.kind.trim()}:${scope}` };
    }
    return { valid: false, reason: "DIAGNOSTIC_TYPE_MISSING" };
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

export function ordinaryLogPlans({ root, now, tracked, references, retentionMs, helpers }) {
  const plans = [];
  const diagnostics = [];
  try {
    for (const relative of new Set(collectArtifactLogTargets(root, diagnostics, helpers))) {
      const tree = helpers.treeInfo(root, relative);
      if (helpers.isTracked(relative, tracked)) diagnostics.push(`ORDINARY_LOG_TRACKED:${relative}`);
      else if (references.includes(relative)) diagnostics.push(`ORDINARY_LOG_REFERENCED:${relative}`);
      else if (now - tree.newestMtime < retentionMs) diagnostics.push(`ORDINARY_LOG_YOUNGER_THAN_7D:${relative}`);
      else plans.push({ kind: "ordinary-log", paths: [relative], bytes: tree.bytes, fingerprints: [tree.fingerprint], files: tree.files.length });
    }
  } catch (error) { diagnostics.push(`ORDINARY_LOGS_PRESERVED:${error.message}`); }
  return { plans, diagnostics };
}

function familyReservation(root, family, diagnostics) {
  if (!Object.hasOwn(ARTIFACT_FAMILY_POLICIES, family)) return { reservedBytes: 0, reservations: 0 };
  try { return getArtifactReservationSummary(root, family); }
  catch (error) { diagnostics.push(`ARTIFACT_RESERVATION_SCAN_AMBIGUOUS:${family}:${error.message}`); return { reservedBytes: 0, reservations: 0 }; }
}

function familyInventoryBudget({ root, rows, categoryBytes, candidates, activeRunPaths, diagnostics, family, policy }) {
  const isValidation = family === "validation";
  const members = rows.filter((row) => isValidation ? row.path.startsWith("validation/") : row.path === family);
  const activeBytes = isValidation ? categoryBytes.activeRunBytes : 0;
  const uniqueBytes = members.reduce((sum, row) => sum + row.uniqueBytes, 0);
  const inactiveBytes = Math.max(0, uniqueBytes - activeBytes);
  const reservations = familyReservation(root, family, diagnostics);
  const removableBytes = candidates.filter((candidate) => isValidation
    ? candidate.path.startsWith("artifacts/validation/") : candidate.family === family).reduce((sum, candidate) => sum + candidate.bytes, 0);
  return { family, maximumRetainedBytes: policy.maximumRetainedBytes, uniqueBytes, inactiveBytes,
    logicalBytes: members.reduce((sum, row) => sum + row.logicalBytes, 0), files: members.reduce((sum, row) => sum + row.files, 0),
    activeRuns: isValidation ? activeRunPaths.size : 0, activeBytes,
    reservations: reservations.reservations, reservedBytes: reservations.reservedBytes, removableBytes,
    retention: { days: policy.retentionDays, maximumRunsPerType: policy.maximumRunsPerType ?? null,
      retainRecentShaCount: policy.retainRecentShaCount ?? null, retainLatestComplete: policy.retainLatestComplete ?? false,
      protected: policy.protected ?? false },
    overBudget: inactiveBytes > policy.maximumRetainedBytes };
}

export function inventoryArtifactFamilyBudgets(context) {
  const policies = { ...ARTIFACT_FAMILY_POLICIES, ...ARTIFACT_LEGACY_RETENTION_POLICIES };
  return Object.entries(policies).map(([family, policy]) => familyInventoryBudget({ ...context, family, policy }));
}
