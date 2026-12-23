import { createHash } from "node:crypto";
import { findingId } from "../checks/dead-code-policy.mjs";
import { violationSignature } from "../checks/check-architecture-import-boundary.mjs";
import { cycleFingerprint } from "../checks/check-cycles.mjs";
import { baselineKey } from "../checks/complexity-policy.mjs";
import { execFileSync } from "node:child_process";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";
import { parseQualityNameStatus } from "./quality-git-changes.mjs";

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const present = (value) => typeof value === "string" && value.length > 0;
const projectionOwners = new Set(["hotspots", "testability", "maintainability"]);

// Only native contracts with an unambiguous identity can override the legacy
// representation key. Locations alone never establish equivalence.
function nativeQualityIdentity(producer, finding) {
  if (producer === "architecture-boundary" && present(finding.signature)) return [producer, finding.signature];
  if (producer === "dead-code" && present(finding.file) && present(finding.type)) return [producer, findingId(finding)];
  if (producer === "complexity" && present(finding.key)) return [producer, finding.key];
  if (producer === "cycles" && Array.isArray(finding.files) && Array.isArray(finding.edges) && present(finding.kind)) {
    return [producer, cycleFingerprint({ kind: finding.kind, files: finding.files, edges: finding.edges })];
  }
  if (producer === "maintainability" && present(finding.file) && present(finding.ruleId) && Number.isInteger(finding.line)) {
    return [producer, finding.file, finding.ruleId, finding.functionIdentity ?? null, finding.line, finding.column ?? null,
      finding.endLine ?? null, finding.endColumn ?? null];
  }
  if (producer === "duplication" && present(finding.scope) && present(finding.fingerprint)
    && present(finding.occurrenceA?.path) && present(finding.occurrenceB?.path)) {
    const occurrence = (entry) => [entry.path, entry.startLine ?? null, entry.endLine ?? null];
    const pair = [occurrence(finding.occurrenceA), occurrence(finding.occurrenceB)]
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en"));
    return [producer, finding.scope, finding.fingerprint, pair];
  }
  return null;
}

function renamedNativeFinding(producer, finding, renames) {
  const native = structuredClone(finding);
  for (const field of ["file", "path", "from", "to"]) {
    if (renames.has(native[field])) native[field] = renames.get(native[field]);
  }
  for (const field of ["occurrenceA", "occurrenceB"]) {
    if (renames.has(native[field]?.path)) native[field].path = renames.get(native[field].path);
  }
  if (producer === "architecture-boundary" && finding.signature === violationSignature(finding.rule, finding)) {
    native.signature = violationSignature(native.rule, native);
  }
  if (producer === "complexity" && present(finding.metric) && present(finding.path) && present(finding.functionIdentity)
    && finding.key === baselineKey(finding.metric, finding.path, finding.functionIdentity)) {
    native.key = baselineKey(native.metric, native.path, native.functionIdentity);
  }
  if (producer === "cycles" && Array.isArray(native.files) && Array.isArray(native.edges)) {
    native.files = native.files.map((file) => renames.get(file) ?? file).sort((a, b) => a.localeCompare(b));
    native.edges = native.edges.map((edge) => ({ ...edge, from: renames.get(edge.from) ?? edge.from, to: renames.get(edge.to) ?? edge.to }))
      .sort((a, b) => `${a.from}->${a.to}:${a.kind}:${a.sourceKind}`.localeCompare(`${b.from}->${b.to}:${b.kind}:${b.sourceKind}`, "en"));
  }
  return native;
}

export function qualityFindingOrigin(producer, finding) {
  if (producer !== "debt-prioritization" || !projectionOwners.has(finding.source)) return { producer, finding, projection: false };
  const { source, ...native } = finding;
  return { producer: source, finding: native, projection: true };
}

export function qualityDefectIdentity(producer, finding, legacyId) {
  const native = nativeQualityIdentity(producer, finding);
  return { defectId: native ? hash(native) : legacyId, identityBasis: native ? "NATIVE_SIGNATURE" : "LEGACY_REPRESENTATION" };
}

// Rename evidence is taken from two immutable Git commits. Copies do not
// establish continuity, and an ambiguous match remains unresolved.
export function readQualityIdentityRenames(root, baseSha, candidateSha) {
  if (![baseSha, candidateSha].every((sha) => /^[0-9a-f]{40}$/i.test(sha ?? ""))) throw new Error("INVALID_IDENTITY_REFS");
  const output = execFileSync(gitExecutable(), ["diff", "--name-status", "-z", "--find-renames", baseSha, candidateSha, "--"],
    { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: trustedCommandEnvironment(), stdio: ["ignore", "pipe", "pipe"] });
  return new Map(parseQualityNameStatus(output).filter((entry) => entry.kind === "RENAMED").map((entry) => [entry.from, entry.file]));
}

export function reportFindingIdentity(finding) {
  if (present(finding.defectId)) return finding.defectId;
  const producer = finding.provenance?.[0]?.originProducer ?? finding.provenance?.[0]?.producer ?? finding.sources?.[0];
  if (producer && finding.finding) {
    const origin = qualityFindingOrigin(producer, finding.finding);
    const native = nativeQualityIdentity(origin.producer, origin.finding);
    if (native) return hash(native);
  }
  return finding.id ?? null;
}

export function compareQualityIdentities(previous, current, renames = new Map()) {
  const currentByKey = new Map();
  for (const finding of current) {
    const key = reportFindingIdentity(finding);
    if (!key) continue;
    const entries = currentByKey.get(key) ?? [];
    entries.push(finding);
    currentByKey.set(key, entries);
  }
  const matched = [], unmatched = [], ambiguous = [], added = [];
  const proposed = new Map();
  for (const finding of previous) {
    let key = reportFindingIdentity(finding);
    const origin = finding.provenance?.[0]?.originProducer ?? finding.provenance?.[0]?.producer ?? finding.sources?.[0];
    if (!currentByKey.has(key) && origin && finding.finding && renames.size) {
      const source = qualityFindingOrigin(origin, finding.finding);
      const native = renamedNativeFinding(source.producer, source.finding, renames);
      const identity = nativeQualityIdentity(source.producer, native);
      if (identity) key = hash(identity);
    }
    const candidates = currentByKey.get(key) ?? [];
    if (!candidates.length) { unmatched.push(reportFindingIdentity(finding)); continue; }
    const entries = proposed.get(key) ?? [];
    entries.push(finding);
    proposed.set(key, entries);
  }
  for (const [key, entries] of proposed) {
    const candidates = currentByKey.get(key);
    if (entries.length !== 1 || candidates.length !== 1) ambiguous.push({ previous: entries.map(reportFindingIdentity), current: candidates.map(reportFindingIdentity) });
    else matched.push({ previous: reportFindingIdentity(entries[0]), current: reportFindingIdentity(candidates[0]),
      renamed: reportFindingIdentity(entries[0]) !== reportFindingIdentity(candidates[0]) });
  }
  for (const [key, entries] of currentByKey) {
    if (!proposed.has(key)) added.push(...entries.map(reportFindingIdentity));
  }
  return { matched, unmatched, ambiguous, added };
}
