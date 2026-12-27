import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { withArtifactLifecycleLock } from "../ci/candidate-lifecycle.mjs";
import { assertSafeDirectoryRoot, openRegularFileNoFollowSync, readFileNoFollowSync, resolvePathWithinRoot, unlinkIfUnchangedSync } from "../ci/safe-paths.mjs";
import { createQualityIndexZip, readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";
import { qualityExportProjection, QUALITY_FINDING_CSV_COLUMNS, QUALITY_FINDING_CSV_COLUMNS_V2, qualityCsvValue } from "./quality-export-projection.mjs";
import { qualityExportSelection, qualitySelectionDigest } from "./audit-command-registry.mjs";
import { summarizeQualityFindings } from "./quality-finding-qualification.mjs";

const MAX_FILE = 32 * 1024 * 1024;
const MAX_TOTAL = 96 * 1024 * 1024;
const MAX_PRODUCER_DIAGNOSTIC_BYTES = 256 * 1024;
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
  const stat = fs.lstatSync(absolute);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("UNSAFE_FILE");
  if (stat.size > MAX_FILE) {
    let descriptor;
    try {
      const opened = openRegularFileNoFollowSync(absolute, { label: "oversized audit export input" });
      descriptor = opened.descriptor;
      if (opened.stat.dev !== stat.dev || opened.stat.ino !== stat.ino || opened.stat.size !== stat.size) throw new Error("INPUT_CHANGED");
      const hash = createHash("sha256");
      const chunk = Buffer.allocUnsafe(64 * 1024);
      let bytes = 0;
      for (;;) {
        const count = fs.readSync(descriptor, chunk, 0, chunk.length, null);
        if (!count) break;
        hash.update(chunk.subarray(0, count));
        bytes += count;
      }
      const after = fs.fstatSync(descriptor);
      if (after.dev !== opened.stat.dev || after.ino !== opened.stat.ino || after.size !== opened.stat.size
        || after.mtimeMs !== opened.stat.mtimeMs || bytes !== opened.stat.size) throw new Error("INPUT_CHANGED");
      throw Object.assign(new Error("INPUT_SIZE_LIMIT"), { code: "SIZE_LIMIT", inputMetadata: { bytes, sha256: hash.digest("hex") } });
    } finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
  }
  const { bytes } = readFileNoFollowSync(absolute, { maxBytes: MAX_FILE, label: "audit export input" });
  if (bytes.includes(0)) throw new Error("BINARY_EXCLUDED");
  return { relative, bytes };
}

export function verifyAuditArchive(bytes) {
  const entries = readQualityIndexZipEntries(bytes, { maxBytes: MAX_TOTAL + 1024 * 1024 });
  const manifest = JSON.parse(entries.get("manifest.json")?.toString("utf8") ?? "null");
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.files) || entries.size !== manifest.files.length + 1) throw new Error("AUDIT_EXPORT_MANIFEST_INVALID");
  if (manifest.exportMode && !["COMPACT", "FULL_RAW"].includes(manifest.exportMode)) throw new Error("AUDIT_EXPORT_MODE_INVALID");
  for (const file of manifest.files) {
    const data = entries.get(file.path);
    if (!data || file.path === "manifest.json" || data.length !== file.bytes || digest(data) !== file.sha256
      || /(^\/|^[A-Za-z]:|(?:^|\/)\.\.(?:\/|$)|\\)/.test(file.path)) throw new Error("AUDIT_EXPORT_HASH_INVALID");
  }
  if (new Set(manifest.files.map((file) => file.path)).size !== manifest.files.length) throw new Error("AUDIT_EXPORT_DUPLICATE");
  if (manifest.identity?.startsWith("quality-") && !manifest.projection) throw new Error("AUDIT_EXPORT_PROJECTION_MISSING");
  if (manifest.projection) {
    const summary = JSON.parse(entries.get("audit-export/summary.json")?.toString("utf8") ?? "null");
    for (const name of ["summary.json", "summary.md", "findings.json", "findings.csv", "producers.json",
      "triage-summary.md", "actionable-findings.json",
      ...(summary?.schemaVersion >= 4 ? ["specialized-controls.json"] : [])]) {
      if (!entries.has("audit-export/" + name)) throw new Error("AUDIT_EXPORT_PROJECTION_MISSING");
    }
    if (entries.get("audit-export/triage-summary.md").length >= 15 * 1024
      || entries.get("audit-export/actionable-findings.json").length >= 250 * 1024) throw new Error("AUDIT_EXPORT_TRIAGE_SIZE_LIMIT");
    const findings = JSON.parse(entries.get("audit-export/findings.json").toString("utf8"));
    const actionableFindings = JSON.parse(entries.get("audit-export/actionable-findings.json").toString("utf8"));
    const producers = JSON.parse(entries.get("audit-export/producers.json").toString("utf8"));
    if (manifest.exportMode === "COMPACT") {
      let diagnosticsBytes = 0;
      for (const producer of producers) {
        const exported = producer.diagnosticsExport;
        if (!exported) continue;
        if (exported.mode !== "COMPACT" || !Number.isSafeInteger(exported.originalCount) || exported.originalCount < 0
          || !Number.isSafeInteger(exported.includedCount) || exported.includedCount < 0
          || !Number.isSafeInteger(exported.omittedCount) || exported.omittedCount < 0
          || exported.originalCount !== exported.includedCount + exported.omittedCount
          || !Number.isSafeInteger(exported.originalBytes) || exported.originalBytes < 0
          || !/^[a-f0-9]{64}$/.test(exported.sha256)
          || !Array.isArray(producer.diagnostics) || producer.diagnostics.length !== exported.includedCount) {
          throw new Error("AUDIT_EXPORT_DIAGNOSTICS_INVALID");
        }
        diagnosticsBytes += Buffer.byteLength(JSON.stringify(producer.diagnostics));
      }
      if (diagnosticsBytes > MAX_PRODUCER_DIAGNOSTIC_BYTES) throw new Error("AUDIT_EXPORT_DIAGNOSTICS_SIZE_LIMIT");
    }
    const specializedControls = summary.specializedControls ?? [];
    if (summary.schemaVersion >= 4 && JSON.stringify(JSON.parse(entries.get("audit-export/specialized-controls.json").toString("utf8"))) !== JSON.stringify(specializedControls)) {
      throw new Error("AUDIT_EXPORT_CONTROL_REFERENCE_MISMATCH");
    }
    const rows = parseFindingCsv(entries.get("audit-export/findings.csv").toString("utf8"));
    const identityColumns = summary.schemaVersion >= 3 ? QUALITY_FINDING_CSV_COLUMNS : QUALITY_FINDING_CSV_COLUMNS_V2;
    if (summary.schemaVersion >= 2 && (JSON.stringify(rows[0]) !== JSON.stringify(identityColumns)
      || rows.slice(1).some((row, index) => identityColumns.some((field, column) =>
        row[column] !== qualityCsvValue(findings[index]?.[field]))))) throw new Error("AUDIT_EXPORT_COUNT_MISMATCH");
    if (summary.debt && Array.isArray(findings)) {
      const expected = summarizeQualityFindings(findings);
      const fields = ["baselineStatus", "policyImpact", "disposition", "ratchetViolation", "justificationRef"];
      if (Object.entries(expected).some(([key, value]) => summary.debt[key] !== value)
        || fields.some((field) => !rows[0]?.includes(field)
          || rows.slice(1).some((row, index) => row[rows[0].indexOf(field)] !== String(findings[index]?.[field] ?? "")))) {
        throw new Error("AUDIT_EXPORT_COUNT_MISMATCH");
      }
    }
    if (!Array.isArray(findings) || !Array.isArray(producers) || (summary.findingsAvailable ? findings.length !== summary.findingCount : summary.findingCount !== null)
      || summary.findingCount !== manifest.projection.findingCount || summary.findingsAvailable !== manifest.projection.findingsAvailable
      || !summary.findingsAvailable && summary.completeness === "COMPLETE"
      || !summary.findingsAvailable && findings.length !== 0
      || !entries.get("audit-export/summary.md").toString("utf8").includes("Findings disponibles : " + (summary.findingsAvailable ? findings.length : "indisponibles") + "\n")
      || manifest.exportStatus && manifest.metadata?.completeness && manifest.metadata.completeness !== manifest.completeness
      || JSON.stringify(producers.map(({ id, measurementStatus, policyStatus, durationMs }) => ({ id, measurementStatus, policyStatus, durationMs }))) !== JSON.stringify(summary.producers)
      || rows.length !== findings.length + 1 || rows[0]?.[0] !== "id"
      || rows.slice(1).some((row, index) => row.length !== rows[0].length || row[0] !== String(findings[index]?.id ?? ""))
      || ["executionStatus", "policyStatus", "completeness"].some((key) => summary[key] !== manifest[key])) {
      throw new Error("AUDIT_EXPORT_COUNT_MISMATCH");
    }
    const actionableKeys = new Set(findings.filter((finding) => finding.classification === "POLICY_VIOLATION" || finding.policyImpact === "BLOCKING"
      || finding.baselineStatus === "NEW" || finding.ratchetViolation === true
      || ["ratchetViolations", "reviewRatchetViolations"].includes(finding.rule)).map((finding) =>
      `${finding.file ?? finding.folder ?? "UNKNOWN"}\0${finding.id ?? `${finding.rule ?? finding.cause ?? "UNKNOWN"}\0${finding.line ?? ""}\0${finding.message ?? ""}`}`));
    const actionableTotal = actionableKeys.size;
    if (actionableFindings?.schemaVersion !== 1 || actionableFindings.findingsAvailable !== summary.findingsAvailable
      || actionableFindings.totalActionableFindings !== (summary.findingsAvailable ? actionableTotal : null)
      || actionableFindings.includedFindings + actionableFindings.omittedFindings !== (summary.findingsAvailable ? actionableTotal : 0)
      || !Array.isArray(actionableFindings.files)
      || actionableFindings.files.some((file) => !file.file || !Array.isArray(file.findings) || file.count !== file.findings.length)
      || !entries.get("audit-export/triage-summary.md").toString("utf8").includes(`Findings actionnables : ${summary.findingsAvailable ? actionableTotal : "NOT_MEASURED"}`)) {
      throw new Error("AUDIT_EXPORT_TRIAGE_INVALID");
    }
  }
  return manifest;
}

function parseFindingCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if (char === "\n" && !quoted) { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  if (quoted || row.length || cell) throw new Error("AUDIT_EXPORT_CSV_INVALID");
  return rows;
}

function compactProducerDetails(producers, fullRaw) {
  if (fullRaw) return producers;
  let remaining = MAX_PRODUCER_DIAGNOSTIC_BYTES;
  return producers.map((producer) => {
    if (!Array.isArray(producer?.diagnostics)) return producer;
    const source = producer.diagnostics;
    const sourceBytes = Buffer.from(JSON.stringify(source));
    const kept = [];
    let omittedCount = 0;
    remaining = Math.max(0, remaining - 2);
    for (const diagnostic of source) {
      const currentBytes = Buffer.byteLength(JSON.stringify(kept));
      const next = [...kept, diagnostic];
      const delta = Buffer.byteLength(JSON.stringify(next)) - currentBytes;
      if (delta <= remaining) { kept.push(diagnostic); remaining -= delta; }
      else omittedCount += 1;
    }
    return { ...producer, diagnostics: kept,
      diagnosticsExport: { mode: "COMPACT", originalCount: source.length, includedCount: kept.length, omittedCount,
        originalBytes: sourceBytes.length, sha256: digest(sourceBytes) } };
  });
}

function qualityProjectionEntries(qualityReport, metadata, fullRaw) {
  const projection = qualityExportProjection(sanitizeValue(qualityReport), sanitizeValue(metadata));
  const projectionSummary = { findingCount: projection.summary.findingCount, findingsAvailable: projection.summary.findingsAvailable };
  const producerDetails = compactProducerDetails(Array.isArray(qualityReport?.producers) ? qualityReport.producers : [], fullRaw);
  const files = [
    ["audit-export/summary.md", projection.markdown],
    ["audit-export/summary.json", JSON.stringify(projection.summary, null, 2)],
    ["audit-export/findings.json", JSON.stringify(projection.findings)],
    ["audit-export/findings.csv", projection.csv],
    ["audit-export/triage-summary.md", projection.triageMarkdown],
    ["audit-export/actionable-findings.json", JSON.stringify(projection.actionableFindings, null, 2)],
    ["audit-export/producers.json", JSON.stringify(producerDetails, null, 2)],
    ["audit-export/specialized-controls.json", JSON.stringify(projection.summary.specializedControls, null, 2)],
    ["README.md", "# Audit qualité\n\n- manifest.json contient la provenance, les empreintes et omissions.\n- audit-export/summary.md et summary.json présentent les compteurs.\n- audit-export/triage-summary.md et actionable-findings.json donnent la vue compacte des findings actionnables.\n- findings.json et findings.csv contiennent les findings consolidés disponibles.\n- producers.json décrit les producteurs et leurs mesures.\n- specialized-controls.json référence les contrôles exécutés hors Quality Full et garde leur état `NOT_RUN` ou `SUSPENDED / NOT_RUN` dans ce périmètre.\n- Les rapports natifs et preuves restent à leurs chemins relatifs.\n- Consulter la complétude et les journaux pour les mesures absentes.\n"],
  ].map(([name, text]) => [name, Buffer.from(text)]);
  return { summary: projectionSummary, files, bytes: files.reduce((total, [, data]) => total + data.length, 0) };
}

function appendAuditLogs({ qualityReport, stdout, stderr, add }) {
  const duplicateOutput = qualityReport && (() => {
    try { const report = JSON.parse(stdout); return Boolean(report.orchestration ?? report.qualityOrchestration); } catch { return false; }
  })();
  add("audit-export/stdout.log", Buffer.from(duplicateOutput ? "Rapport JSON conservé dans les artefacts natifs.\n" : stdout));
  add("audit-export/stderr.log", Buffer.from(stderr));
  if (!duplicateOutput) try { const parsed = JSON.parse(stdout); add("audit-export/native-report.json", Buffer.from(JSON.stringify(parsed, null, 2))); } catch { /* Text output remains in the log. */ }
}

function parseQualityExportReport(bytes) {
  try {
    const parsed = sanitizeValue(JSON.parse(bytes.toString("utf8")));
    const report = parsed.qualityOrchestration ?? parsed.orchestration ?? parsed;
    if (Array.isArray(report.findings) && report.findings.every((finding) => finding && typeof finding === "object" && !Array.isArray(finding))
      && Array.isArray(report.producers)) return report;
    if (parsed.kind === "quality-ui-density" && Array.isArray(parsed.qualityFindings)
      && parsed.qualityFindings.every((finding) => finding && typeof finding === "object" && !Array.isArray(finding))) {
      const measured = parsed.measurementStatus === "MEASURED" && parsed.measurementFailures === 0;
      return {
        findings: parsed.qualityFindings,
        producers: [{ id: "ui-density", measurementStatus: parsed.measurementStatus ?? "NOT_MEASURED" }],
        executionStatus: measured ? "PASS" : "UNVERIFIED",
        policyStatus: parsed.status === "PASS" ? "PASS" : "NOT_MEASURED",
        completeness: measured ? "COMPLETE" : "PARTIAL",
        identitySummary: parsed.qualityIdentitySummary ?? null,
      };
    }
    return null;
  } catch { return null; } // Native reports can use a different format.
}

function resolveQualityReport({ root, args, files, qualityReport }) {
  const profile = args[0];
  const names = [`profile-${profile}--`, `${profile}--`];
  const selected = qualityReport ?? names.map((prefix) => files.find((file) =>
    typeof file === "string" && path.basename(file).startsWith(prefix) && file.endsWith("--report.json"))).find(Boolean);
  if (!selected) return { report: null, reason: "QUALITY_REPORT_MISSING" };
  if (typeof selected !== "string" || !selected.endsWith("--report.json")
    || !files.some((file) => typeof file === "string" && path.resolve(root, file) === path.resolve(root, selected))) {
    return { report: null, reason: "QUALITY_REPORT_UNAVAILABLE" };
  }
  try {
    const entry = safeEntry(root, selected);
    const report = parseQualityExportReport(entry.bytes);
    return { report, reason: report ? null : "QUALITY_REPORT_INVALID" };
  } catch (error) {
    return { report: null, reason: error.code === "SIZE_LIMIT" ? "QUALITY_REPORT_SIZE_LIMIT"
      : error.code === "ENOENT" ? "QUALITY_REPORT_MISSING" : "QUALITY_REPORT_UNAVAILABLE" };
  }
}

function appendAuditInputs({ root, files, add, omissions }) {
  for (const file of [...new Set(files)]) {
    if (typeof file !== "string" || !file) {
      omissions.push({ path: "[EXCLUDED_PATH]", reason: "UNSAFE_OR_UNAVAILABLE" });
      continue;
    }
    try {
      const entry = safeEntry(root, file);
      add(entry.relative, entry.bytes);
    }
    catch (error) {
      const relative = normalized(path.relative(root, path.resolve(root, file)));
      omissions.push({ path: relative.startsWith("../") || path.isAbsolute(relative) || sensitivePath.test(relative) ? "[EXCLUDED_PATH]" : sanitizeAuditText(relative),
        reason: error.code === "ENOENT" ? "MISSING" : error.code === "SIZE_LIMIT" ? "SIZE_LIMIT" : "UNSAFE_OR_UNAVAILABLE",
        ...(error.inputMetadata ? error.inputMetadata : {}) });
    }
  }
}

function protectedExportEntry(name) {
  return name.startsWith("audit-export/") || /(?:^|\/)[^/]*--(?:summary\.md|manifest\.json)$/i.test(name)
    || /(?:^|\/)profile-[^/]*--report\.json$/i.test(name)
    || /(?:^|\/)(?:stdout|stderr)\.log$/i.test(name);
}

function pruneExportEntries(entries, total, projectedBytes, omissions) {
  const removable = [...entries.keys()].filter((name) => !protectedExportEntry(name))
    .sort((left, right) => entries.get(right).data.length - entries.get(left).data.length || left.localeCompare(right));
  let removed = false;
  for (const name of removable) {
    if (total + projectedBytes <= MAX_TOTAL) break;
    const data = entries.get(name).data;
    total -= data.length;
    entries.delete(name);
    omissions.push({ path: name, reason: "TOTAL_LIMIT", bytes: data.length, sha256: digest(data) });
    removed = true;
  }
  return { total, removed };
}

function boundedQualityProjection({ qualityReport, resolved, source, sourceCompleteness, executionStatus, policyStatus,
  exportLimits, omissions, entries, total, fullRaw }) {
  let report = qualityReport;
  for (;;) {
    if (omissions.length && !exportLimits.includes("EXPORT_INPUTS_OMITTED")) exportLimits.push("EXPORT_INPUTS_OMITTED");
    const completeness = resolved?.reason || omissions.length || !report ? "PARTIAL" : sourceCompleteness;
    const contract = sanitizeValue({ executionStatus, policyStatus, completeness,
      durationMs: source.durationMs ?? null, exclusions: source.exclusions ?? [], limits: exportLimits });
    const projected = qualityProjectionEntries(report ? { ...report, executionStatus, policyStatus, completeness, contract } : null, contract, fullRaw);
    if (total + projected.bytes <= MAX_TOTAL) return { projected, total, completeness };
    const pruned = pruneExportEntries(entries, total, projected.bytes, omissions);
    total = pruned.total;
    if (pruned.removed) continue;
    if (!report) throw new Error("AUDIT_EXPORT_PROJECTION_SIZE_LIMIT");
    report = null;
    exportLimits.push("QUALITY_PROJECTION_SIZE_LIMIT");
  }
}

function inspectPreviousAuditExport(target, selectionDigest, identity, manifest, replacedArchives) {
  try {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("AUDIT_EXPORT_TARGET_UNSAFE");
    if (!selectionDigest) return;
    const previous = readFileNoFollowSync(target, { maxBytes: MAX_TOTAL + 2 * 1024 * 1024, label: "previous audit export" }).bytes;
    const old = verifyAuditArchive(previous);
    if (old.identity !== identity || qualitySelectionDigest(qualityExportSelection(old.args ?? [])) !== selectionDigest) throw new Error("AUDIT_EXPORT_SELECTION_COLLISION");
    if (manifest.exportStatus !== "COMPLETE" || !manifest.projection?.findingsAvailable || manifest.executionStatus !== "PASS") {
      throw new Error("AUDIT_EXPORT_REPLACEMENT_UNVERIFIED");
    }
    replacedArchives.push({ path: target, bytes: previous.length, sha256: digest(previous) });
  } catch (error) { if (error.code !== "ENOENT") throw error; }
}

function retireEquivalentAuditExports(latest, identity, selectionDigest, replacedArchives) {
  for (const name of fs.readdirSync(latest)) {
    if (name === `${identity}.zip` || !/^quality-[a-z0-9-]+\.zip$/.test(name)) continue;
    const file = path.join(latest, name);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const bytes = readFileNoFollowSync(file, { maxBytes: MAX_TOTAL + 2 * 1024 * 1024, label: "previous audit export" }).bytes;
      const old = verifyAuditArchive(bytes);
      if (old.identity !== name.slice(0, -4) || qualitySelectionDigest(qualityExportSelection(old.args ?? [])) !== selectionDigest) continue;
      if (unlinkIfUnchangedSync(file, stat, { expectedBytes: bytes, label: "equivalent audit export" })) {
        replacedArchives.push({ path: file, bytes: bytes.length, sha256: digest(bytes) });
      }
    } catch { /* Unverified or concurrently changed archives are preserved. */ }
  }
}

export function exportAuditArchive({ root, outputRoot = root, identity, command, args, candidate, startedAt, durationMs, exitCode,
  files = [], qualityReport: selectedQualityReport = null, stdout = "", stderr = "", metadata = null, limits = [], fullRaw = false }) {
  root = path.resolve(root);
  outputRoot = path.resolve(outputRoot);
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(identity)) throw new Error("AUDIT_EXPORT_IDENTITY_INVALID");
  const latest = resolvePathWithinRoot(outputRoot, "artifacts/audit-exports/latest", { label: "audit export directory" });
  fs.mkdirSync(latest, { recursive: true });
  assertSafeDirectoryRoot(latest, { label: "audit export directory" });
  const entries = new Map();
  const omissions = [];
  let total = 0;
  function add(name, bytes, prepared = false) {
    if (entries.has(name)) return;
    const original = bytes.toString("utf8");
    let sanitized = prepared ? original : sanitizeAuditText(original);
    if (!prepared && (name.endsWith(".json") || name.endsWith(".log"))) {
      try {
        const parsed = JSON.parse(original);
        const cleaned = sanitizeValue(parsed);
        sanitized = JSON.stringify(parsed) === JSON.stringify(cleaned) ? original : JSON.stringify(cleaned, null, 2);
      } catch { /* Preserve non-JSON diagnostics as sanitized text. */ }
    }
    const data = Buffer.from(sanitized);
    if (total + data.length > MAX_TOTAL) { omissions.push({ path: name, reason: "TOTAL_LIMIT", bytes: data.length, sha256: digest(data) }); return; }
    total += data.length;
    entries.set(name, { data, redacted: sanitized !== original });
  }
  const isQuality = identity.startsWith("quality-");
  const selection = isQuality ? qualityExportSelection(args) : null;
  // Whole-repository and runtime-only exports are retained independently.
  const scopedSelection = selection && (selection.directories.length || selection.files.length || selection.emptyFiles
    || selection.changed || selection.baseRef || selection.scope !== "all") ? selection : null;
  const selectionDigest = qualitySelectionDigest(scopedSelection);
  const resolved = isQuality ? resolveQualityReport({ root, args, files, qualityReport: selectedQualityReport }) : null;
  const qualityReport = resolved?.report ?? null;
  appendAuditInputs({ root, files, add, omissions });
  appendAuditLogs({ qualityReport, stdout, stderr, add });
  const safeMetadata = sanitizeValue(metadata);
  const source = qualityReport?.contract ?? safeMetadata ?? {};
  const executionStatus = qualityReport?.executionStatus ?? source.executionStatus ?? "UNVERIFIED";
  const policyStatus = qualityReport?.policyStatus ?? source.policyStatus ?? "NOT_MEASURED";
  const sourceCompleteness = qualityReport?.completeness ?? source.completeness ?? "UNVERIFIED";
  const exportLimits = [...(isQuality && Array.isArray(source.limits) ? source.limits : []), ...sanitizeValue(limits)];
  if (resolved?.reason) exportLimits.push(resolved.reason);
  let projectionSummary = null;
  let completeness = sourceCompleteness;
  if (isQuality) {
    const bounded = boundedQualityProjection({ qualityReport, resolved, source, sourceCompleteness, executionStatus, policyStatus,
      exportLimits, omissions, entries, total, fullRaw });
    total = bounded.total;
    completeness = bounded.completeness;
    for (const [name, data] of bounded.projected.files) add(name, data, true);
    projectionSummary = bounded.projected.summary;
  }
  if (isQuality && omissions.length && !exportLimits.includes("EXPORT_INPUTS_OMITTED")) exportLimits.push("EXPORT_INPUTS_OMITTED");
  if (isQuality && exitCode === 0 && (executionStatus === "FAIL" || policyStatus === "FAIL"
    || args.includes("--strict") && (completeness !== "COMPLETE" || !projectionSummary?.findingsAvailable))) {
    exitCode = 1;
    exportLimits.push("CHILD_EXIT_CODE_INCONSISTENT");
  }
  const inventory = [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([name, { data, redacted }]) => ({ path: name, bytes: data.length, sha256: digest(data), redacted }));
  const manifest = { schemaVersion: 1, identity, auditedSha: candidate?.sha ?? null, candidate,
    command: sanitizeAuditText(command), args: safeArguments(args), startedAt, durationMs,
    requestedScope: safeMetadata?.requestedScope ?? { arguments: safeArguments(args) },
    analyzedScope: safeMetadata?.analyzedScope ?? { mode: "NATIVE_ENGINE_INPUTS", verification: "UNVERIFIED" },
    completeness: isQuality ? completeness : safeMetadata?.completeness ?? "UNVERIFIED",
    executionStatus: isQuality ? executionStatus : safeMetadata?.executionStatus ?? "UNVERIFIED",
    policyStatus: isQuality ? policyStatus : safeMetadata?.policyStatus ?? "NOT_MEASURED", exitCode,
    metadata: isQuality ? { ...safeMetadata, executionStatus, policyStatus, completeness } : safeMetadata,
    ...(selectionDigest ? { qualitySelectionSha256: selectionDigest } : {}),
    ...(isQuality ? { exportMode: fullRaw ? "FULL_RAW" : "COMPACT" } : {}),
    ...(isQuality ? { exportStatus: omissions.length || !projectionSummary?.findingsAvailable ? "PARTIAL" : "COMPLETE",
      sourceCompleteness } : {}),
    ...(projectionSummary ? { projection: projectionSummary } : {}),
    files: inventory, omissions, limits: exportLimits };
  const zip = createQualityIndexZip([...inventory.map(({ path: name }) => ({ name, data: entries.get(name).data })),
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2)) }]);
  verifyAuditArchive(zip);
  const target = path.join(latest, `${identity}.zip`);
  const temporary = path.join(latest, `.${identity}.${process.pid}.${randomUUID()}.tmp`);
  let cleanupError;
  const replacedArchives = [];
  try {
    withArtifactLifecycleLock(outputRoot, () => removeAbandonedArchives(latest, identity));
    fs.writeFileSync(temporary, zip, { flag: "wx", mode: 0o600 });
    const stored = readFileNoFollowSync(temporary, { maxBytes: MAX_TOTAL + 2 * 1024 * 1024, label: "audit archive" }).bytes;
    verifyAuditArchive(stored);
    if (digest(stored) !== digest(zip)) throw new Error("AUDIT_EXPORT_WRITE_MISMATCH");
    withArtifactLifecycleLock(outputRoot, () => {
      inspectPreviousAuditExport(target, selectionDigest, identity, manifest, replacedArchives);
      fs.renameSync(temporary, target);
      // Older versions hashed raw arguments. Inspect verified manifests to
      // retire only equivalent scoped exports after the new ZIP is durable.
      if (selectionDigest && manifest.exportStatus === "COMPLETE" && manifest.projection?.findingsAvailable && manifest.executionStatus === "PASS") {
        retireEquivalentAuditExports(latest, identity, selectionDigest, replacedArchives);
      }
    });
  } finally {
    try { fs.unlinkSync(temporary); }
    catch (error) { if (error.code !== "ENOENT") cleanupError = error; }
  }
  if (cleanupError) throw cleanupError;
  return { path: target, bytes: zip.length, sha256: digest(zip), manifest, replacedArchives };
}
