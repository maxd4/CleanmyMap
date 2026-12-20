import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { withArtifactLifecycleLock } from "../ci/candidate-lifecycle.mjs";
import { assertSafeDirectoryRoot, readFileNoFollowSync, resolvePathWithinRoot, unlinkIfUnchangedSync } from "../ci/safe-paths.mjs";
import { createQualityIndexZip, readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";
import { qualityExportProjection } from "./quality-export-projection.mjs";

const MAX_FILE = 32 * 1024 * 1024;
const MAX_TOTAL = 96 * 1024 * 1024;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalized = (value) => value.replaceAll("\\", "/");
const sensitivePath = /(?:^|\/)(?:\.env[^/]*|\.git|node_modules|\.cache|cache|caches|private|secrets?|credentials?|\.venv|\.next)(?:\/|$)|(?:\.pem|\.key|\.p12|\.zip)$/i;
const allowedPath = /^(?:artifacts\/|documentation\/|scripts\/(?:checks|audits)\/[^/]*(?:baseline|justifications)[^/]*\.json$)/i;
const allowedExtension = /\.(?:json|jsonl|md|txt|log|sarif)$/i;

export function sanitizeAuditText(value) {
  return String(value)
    .replace(/[A-Z]:[\\/]Users[\\/][^\\/\s"']+/gi, "[USER_HOME]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/gi, "[REDACTED_PRIVATE_KEY]")
    .replace(/\b(?:https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
    .replace(/(?<![\w/])\+\d[\d ()-]{8,}\d\b/g, "[REDACTED_PHONE]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g, "[REDACTED_TOKEN]")
    .replace(/((?:["']?(?:password|passwd|secret|token|api[_-]?key|authorization|(?:user)?email|phone(?:Number)?|firstName|lastName|fullName|userId|streetAddress|postalCode|latitude|longitude)["']?)\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,}\]]+)/gi, '$1"[REDACTED]"');
}

function safeArguments(args) {
  let redactNext = false;
  return args.map((arg) => {
    if (redactNext) { redactNext = false; return "[REDACTED]"; }
    if (/^--(?:password|secret|token|api[-_]?key|authorization|email)$/i.test(arg)) redactNext = true;
    if (/^--(?:password|secret|token|api[-_]?key|authorization|email)=/i.test(arg)) return `${arg.split("=")[0]}=[REDACTED]`;
    return sanitizeValue(arg);
  });
}

function sanitizeSerializedValue(value) {
  if (/^\s*[\[{]/.test(value)) {
    try {
      const parsed = JSON.parse(value);
      const cleaned = sanitizeValue(parsed);
      if (JSON.stringify(parsed) !== JSON.stringify(cleaned)) return JSON.stringify(cleaned);
    } catch { /* Native logs can contain non-JSON text. */ }
  }
  return sanitizeAuditText(value);
}

function sanitizeValue(value) {
  if (typeof value === "string") return sanitizeSerializedValue(value);
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === "string")) return safeArguments(value);
    return value.map(sanitizeValue);
  }
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, /^(?:password|passwd|secret|token|api[_-]?key|authorization|(?:user)?email|phone(?:Number)?|firstName|lastName|fullName|userId|streetAddress|postalCode|latitude|longitude)$/i.test(key)
      ? "[REDACTED]" : sanitizeValue(item)]));
  return value;
}

function removeAbandonedArchives(latest, identity) {
  const prefix = `.${identity}.`;
  for (const name of fs.readdirSync(latest)) {
    if (!name.startsWith(prefix)) continue;
    const match = name.slice(prefix.length).match(/^(\d+)\.[0-9a-f-]{36}\.tmp$/i);
    if (!match) continue;
    const pid = Number(match[1]);
    const file = path.join(latest, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || Date.now() - stat.mtimeMs < 60_000 || pid < 1) continue;
    try { process.kill(pid, 0); continue; } catch (error) { if (error.code !== "ESRCH") continue; }
    unlinkIfUnchangedSync(file, stat, { label: "abandoned audit export" });
  }
}

function safeEntry(root, file) {
  const relative = normalized(path.relative(root, path.resolve(root, file)));
  if (!relative || relative.startsWith("../") || path.isAbsolute(relative) || sensitivePath.test(relative) || sanitizeAuditText(relative) !== relative
    || !allowedPath.test(relative) || !allowedExtension.test(relative)) throw new Error("PATH_EXCLUDED");
  const absolute = resolvePathWithinRoot(root, relative, { label: "audit export input" });
  const { bytes } = readFileNoFollowSync(absolute, { maxBytes: MAX_FILE, label: "audit export input" });
  if (bytes.includes(0)) throw new Error("BINARY_EXCLUDED");
  return { relative, bytes };
}

export function verifyAuditArchive(bytes) {
  const entries = readQualityIndexZipEntries(bytes, { maxBytes: MAX_TOTAL + 1024 * 1024 });
  const manifest = JSON.parse(entries.get("manifest.json")?.toString("utf8") ?? "null");
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.files) || entries.size !== manifest.files.length + 1) throw new Error("AUDIT_EXPORT_MANIFEST_INVALID");
  for (const file of manifest.files) {
    const data = entries.get(file.path);
    if (!data || file.path === "manifest.json" || data.length !== file.bytes || digest(data) !== file.sha256
      || /(^\/|^[A-Za-z]:|(?:^|\/)\.\.(?:\/|$)|\\)/.test(file.path)) throw new Error("AUDIT_EXPORT_HASH_INVALID");
  }
  if (new Set(manifest.files.map((file) => file.path)).size !== manifest.files.length) throw new Error("AUDIT_EXPORT_DUPLICATE");
  if (manifest.projection && entries.has("audit-export/summary.json") && entries.has("audit-export/findings.json")) {
    const summary = JSON.parse(entries.get("audit-export/summary.json").toString("utf8"));
    const findings = JSON.parse(entries.get("audit-export/findings.json").toString("utf8"));
    if (!Array.isArray(findings) || findings.length !== summary.findingCount
      || summary.findingCount !== manifest.projection.findingCount) throw new Error("AUDIT_EXPORT_COUNT_MISMATCH");
  }
  return manifest;
}

function appendQualityProjection({ identity, qualityReport, metadata, add }) {
  if (!identity.startsWith("quality-")) return null;
  const projection = qualityExportProjection(qualityReport, sanitizeValue(metadata));
  const projectionSummary = { findingCount: projection.summary.findingCount, findingsAvailable: projection.summary.findingsAvailable };
  add("audit-export/summary.md", Buffer.from(projection.markdown));
  add("audit-export/summary.json", Buffer.from(JSON.stringify(projection.summary, null, 2)));
  add("audit-export/findings.json", Buffer.from(JSON.stringify(projection.findings)));
  add("audit-export/findings.csv", Buffer.from(projection.csv));
  add("audit-export/producers.json", Buffer.from(JSON.stringify(projection.summary.producers, null, 2)));
  add("README.md", Buffer.from("# Audit qualité\n\n- manifest.json contient la provenance, les empreintes et omissions.\n- audit-export/summary.md et summary.json présentent les compteurs.\n- findings.json et findings.csv contiennent les findings consolidés disponibles.\n- producers.json décrit les producteurs et leurs mesures.\n- Les rapports natifs et preuves restent à leurs chemins relatifs.\n- En cas d’échec, une liste vide peut indiquer une mesure absente. Consulter la complétude et les journaux.\n"));
  return projectionSummary;
}

function appendAuditLogs({ qualityReport, stdout, stderr, add }) {
  const duplicateOutput = qualityReport && (() => {
    try { return Boolean(JSON.parse(stdout).orchestration); } catch { return false; }
  })();
  add("audit-export/stdout.log", Buffer.from(duplicateOutput ? "Rapport JSON conservé dans les artefacts natifs.\n" : stdout));
  add("audit-export/stderr.log", Buffer.from(stderr));
  if (!duplicateOutput) try { const parsed = JSON.parse(stdout); add("audit-export/native-report.json", Buffer.from(JSON.stringify(parsed, null, 2))); } catch { /* Text output remains in the log. */ }
}

function parseQualityExportReport(bytes) {
  try {
    const parsed = sanitizeValue(JSON.parse(bytes.toString("utf8")));
    return Array.isArray(parsed.findings) && Array.isArray(parsed.producers) ? parsed : null;
  } catch { return null; } // Native reports can use a different format.
}

function appendAuditInputs({ root, identity, files, add, omissions }) {
  let qualityReport = null;
  for (const file of [...new Set(files)]) {
    try {
      const entry = safeEntry(root, file);
      if (identity.startsWith("quality-") && entry.relative.endsWith("--report.json")) {
        qualityReport = parseQualityExportReport(entry.bytes) ?? qualityReport;
      }
      add(entry.relative, entry.bytes);
    }
    catch (error) {
      const relative = normalized(path.relative(root, path.resolve(root, file)));
      omissions.push({ path: relative.startsWith("../") || path.isAbsolute(relative) || sensitivePath.test(relative) ? "[EXCLUDED_PATH]" : sanitizeAuditText(relative), reason: error.code === "ENOENT" ? "MISSING" : "UNSAFE_OR_UNAVAILABLE" });
    }
  }
  return qualityReport;
}

export function exportAuditArchive({ root, identity, command, args, candidate, startedAt, durationMs, exitCode,
  files = [], stdout = "", stderr = "", metadata = null, limits = [] }) {
  root = path.resolve(root);
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(identity)) throw new Error("AUDIT_EXPORT_IDENTITY_INVALID");
  const latest = resolvePathWithinRoot(root, "artifacts/audit-exports/latest", { label: "audit export directory" });
  fs.mkdirSync(latest, { recursive: true });
  assertSafeDirectoryRoot(latest, { label: "audit export directory" });
  const entries = new Map();
  const omissions = [];
  let total = 0;
  function add(name, bytes) {
    if (entries.has(name)) return;
    const original = bytes.toString("utf8");
    let sanitized = sanitizeAuditText(original);
    if (name.endsWith(".json") || name.endsWith(".log")) {
      try {
        const parsed = JSON.parse(original);
        const cleaned = sanitizeValue(parsed);
        sanitized = JSON.stringify(parsed) === JSON.stringify(cleaned) ? original : JSON.stringify(cleaned, null, 2);
      } catch { /* Preserve non-JSON diagnostics as sanitized text. */ }
    }
    const data = Buffer.from(sanitized);
    if (total + data.length > MAX_TOTAL) { omissions.push({ path: name, reason: "TOTAL_LIMIT" }); return; }
    total += data.length;
    entries.set(name, { data, redacted: sanitized !== original });
  }
  const qualityReport = appendAuditInputs({ root, identity, files, add, omissions });
  const projectionSummary = appendQualityProjection({ identity, qualityReport, metadata, add });
  appendAuditLogs({ qualityReport, stdout, stderr, add });
  const inventory = [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([name, { data, redacted }]) => ({ path: name, bytes: data.length, sha256: digest(data), redacted }));
  const safeMetadata = sanitizeValue(metadata);
  const manifest = { schemaVersion: 1, identity, auditedSha: candidate?.sha ?? null, candidate,
    command: sanitizeAuditText(command), args: safeArguments(args), startedAt, durationMs,
    requestedScope: safeMetadata?.requestedScope ?? { arguments: safeArguments(args) },
    analyzedScope: safeMetadata?.analyzedScope ?? { mode: "NATIVE_ENGINE_INPUTS", verification: "UNVERIFIED" },
    completeness: safeMetadata?.completeness ?? "UNVERIFIED",
    executionStatus: safeMetadata?.executionStatus ?? "UNVERIFIED",
    policyStatus: safeMetadata?.policyStatus ?? "NOT_MEASURED", exitCode, metadata: safeMetadata,
    ...(projectionSummary ? { projection: projectionSummary } : {}),
    files: inventory, omissions, limits };
  const zip = createQualityIndexZip([...inventory.map(({ path: name }) => ({ name, data: entries.get(name).data })),
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2)) }]);
  verifyAuditArchive(zip);
  const target = path.join(latest, `${identity}.zip`);
  const temporary = path.join(latest, `.${identity}.${process.pid}.${randomUUID()}.tmp`);
  let cleanupError;
  try {
    withArtifactLifecycleLock(root, () => removeAbandonedArchives(latest, identity));
    fs.writeFileSync(temporary, zip, { flag: "wx", mode: 0o600 });
    const stored = readFileNoFollowSync(temporary, { maxBytes: MAX_TOTAL + 2 * 1024 * 1024, label: "audit archive" }).bytes;
    verifyAuditArchive(stored);
    if (digest(stored) !== digest(zip)) throw new Error("AUDIT_EXPORT_WRITE_MISMATCH");
    withArtifactLifecycleLock(root, () => {
      try { const stat = fs.lstatSync(target); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("AUDIT_EXPORT_TARGET_UNSAFE"); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      fs.renameSync(temporary, target);
    });
  } finally {
    try { fs.unlinkSync(temporary); }
    catch (error) { if (error.code !== "ENOENT") cleanupError = error; }
  }
  if (cleanupError) throw cleanupError;
  return { path: target, bytes: zip.length, sha256: digest(zip), manifest };
}
