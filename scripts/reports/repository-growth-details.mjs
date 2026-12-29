import { execFileSync } from "node:child_process";
import { inspectCandidateArtifactManifests } from "../checks/candidate-artifacts.mjs";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";

export const DEFAULT_GROWTH_BUDGETS = Object.freeze({
  maxNewFileBytes: 10 * 1024 * 1024,
  maxNetGrowthBytes: 50 * 1024 * 1024,
  largeBinaryBytes: 1024 * 1024,
});

const PROFILE_ORDER = Object.freeze([
  "captures",
  "pdfs",
  "generated_data",
  "candidate_patches",
  "vendored_dependencies",
  "artifacts",
  "large_binaries",
]);

const PROFILE_LABELS = Object.freeze({
  captures: "Captures and browser traces",
  pdfs: "PDF documents",
  generated_data: "Generated data and source",
  candidate_patches: "Candidate patches and diffs",
  vendored_dependencies: "Vendored dependencies",
  artifacts: "Versioned and generated artifacts",
  large_binaries: "Large binary files",
});

function normalizedPath(value) {
  return String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}

export function profilesForPath(value, sizeBytes, { largeBinaryBytes = DEFAULT_GROWTH_BUDGETS.largeBinaryBytes } = {}) {
  const file = normalizedPath(value);
  const profiles = [];
  if (/(?:^|\/)(?:capture|captures|screenshot|screenshots|playwright-traces|traces)(?:\/|$)/i.test(file)
    || /\.(?:har|trace|trace\.zip)$/i.test(file)) profiles.push("captures");
  if (/\.pdf$/i.test(file)) profiles.push("pdfs");
  if (/(?:^|\/)(?:generated|__generated__)(?:\/|$)|\.generated\./i.test(file)) profiles.push("generated_data");
  if (/^documentation\/specs\/.*\/(?:candidates\/.*\/)?[^/]+\.(?:patch|diff)$/i.test(file)
    || /(?:^|\/)(?:candidate|patches?)(?:\/|$).*\.(?:patch|diff)$/i.test(file)) profiles.push("candidate_patches");
  if (/(?:^|\/)(?:node_modules|vendor|third_party)(?:\/|$)/i.test(file)) profiles.push("vendored_dependencies");
  if (/(?:^|\/)artifacts(?:\/|$)/i.test(file)) profiles.push("artifacts");
  if (Number.isSafeInteger(sizeBytes) && sizeBytes > largeBinaryBytes
    && /\.(?:avif|bmp|gif|ico|jpeg|jpg|mp3|mp4|mov|ogg|otf|png|psd|ttf|wav|webm|webp|woff2?|zip|gz|7z|tar|wasm|bin)$/i.test(file)) {
    profiles.push("large_binaries");
  }
  return profiles;
}

export function measureDetailedProfiles(entries, options = {}) {
  const profiles = Object.fromEntries(PROFILE_ORDER.map((key) => [key, { label: PROFILE_LABELS[key], files: 0, bytes: 0 }]));
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    for (const key of profilesForPath(entry.path, entry.size, options)) {
      profiles[key].files += 1;
      profiles[key].bytes += entry.size;
    }
  }
  return { accounting: "overlapping_profiles_not_additive", profiles };
}

export function evaluateGrowthBudgets({ addedFiles = [], netGrowthBytes = null, budgets = DEFAULT_GROWTH_BUDGETS } = {}) {
  const alerts = [];
  const sortedAdded = [...addedFiles].sort((a, b) => b.sizeBytes - a.sizeBytes || a.path.localeCompare(b.path, "en"));
  for (const file of sortedAdded) {
    if (file.sizeBytes > budgets.maxNewFileBytes) {
      alerts.push({ code: "NEW_FILE_OVER_BUDGET", path: file.path, sizeBytes: file.sizeBytes, limitBytes: budgets.maxNewFileBytes });
    }
  }
  if (Number.isSafeInteger(netGrowthBytes) && netGrowthBytes > budgets.maxNetGrowthBytes) {
    alerts.push({ code: "NET_GROWTH_OVER_BUDGET", netGrowthBytes, limitBytes: budgets.maxNetGrowthBytes });
  }
  return {
    status: netGrowthBytes === null ? "NOT_MEASURED" : alerts.length > 0 ? "ALERT" : "WITHIN_BUDGET",
    budgets: { maxNewFileBytes: budgets.maxNewFileBytes, maxNetGrowthBytes: budgets.maxNetGrowthBytes },
    addedFileCount: sortedAdded.length,
    addedFileBytes: sortedAdded.reduce((total, file) => total + file.sizeBytes, 0),
    netGrowthBytes,
    alerts,
  };
}

export function findUnreferencedGeneratedCandidates(entries, readBinary, { maximumCandidates = 200, maximumSourceBytes = 1024 * 1024 } = {}) {
  const generated = entries.filter((entry) => entry.type === "blob"
    && profilesForPath(entry.path, entry.size).some((profile) => profile === "generated_data" || profile === "artifacts"))
    .sort((a, b) => b.size - a.size || a.path.localeCompare(b.path, "en"));
  const selected = generated.slice(0, maximumCandidates);
  const references = new Map(selected.map((entry) => [entry.path, 0]));
  let scannedTextFiles = 0;
  for (const source of entries) {
    if (source.type !== "blob" || source.size > maximumSourceBytes) continue;
    const bytes = readBinary(source.path);
    if (bytes.includes(0)) continue;
    const text = bytes.toString("utf8");
    for (const candidate of selected) {
      if (source.path !== candidate.path && text.includes(candidate.path)) references.set(candidate.path, references.get(candidate.path) + 1);
    }
    scannedTextFiles += 1;
  }
  const reviewCandidates = selected.filter((entry) => references.get(entry.path) === 0)
    .map((entry) => ({ path: entry.path, sizeBytes: entry.size, reason: "no_exact_repository_path_reference", deletionAllowed: false }));
  return {
    status: generated.length > maximumCandidates ? "PARTIAL_LIMIT" : "MEASURED",
    source: "exact literal repository-path search in bounded Git blobs",
    filesScanned: scannedTextFiles,
    candidatesChecked: selected.length,
    omittedCandidateCount: Math.max(0, generated.length - selected.length),
    reviewCandidates,
  };
}

export function summarizeConsumedCandidates(repositoryRoot, view) {
  const inspection = inspectCandidateArtifactManifests(repositoryRoot, { view });
  return {
    status: inspection.findings.length > 0 ? "INTEGRITY_FINDINGS" : "CHECKED",
    source: "scripts/checks/candidate-artifacts.mjs exact target fingerprints",
    integrityFindings: inspection.findings,
    candidates: inspection.candidates.filter((candidate) => candidate.status === "POTENTIALLY_CONSUMED")
      .map((candidate) => ({ file: candidate.file, candidateId: candidate.candidateId, status: candidate.status, details: candidate.details })),
  };
}

function git(root, args, input) {
  return execFileSync(gitExecutable(), args, {
    cwd: root,
    env: trustedCommandEnvironment(),
    encoding: "utf8",
    input,
    maxBuffer: 128 * 1024 * 1024,
  });
}

export function measureGitObjectHistory({ root, ref, currentBlobIds = [] }) {
  const ids = [...new Set(git(root, ["rev-list", "--objects", "--no-object-names", ref]).split(/\r?\n/).filter(Boolean))];
  const summary = {
    scope: "unique objects reachable from the selected ref; excludes unreachable garbage and physical pack overhead",
    ref,
    total: { objects: 0, bytes: 0 },
    byType: { commit: { objects: 0, bytes: 0 }, tree: { objects: 0, bytes: 0 }, blob: { objects: 0, bytes: 0 } },
    historicalOnlyBlobs: { objects: 0, bytes: 0 },
  };
  const current = new Set(currentBlobIds);
  for (let offset = 0; offset < ids.length; offset += 4000) {
    const chunk = ids.slice(offset, offset + 4000);
    const raw = git(root, ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], `${chunk.join("\n")}\n`);
    for (const line of raw.split(/\r?\n/)) {
      if (!line) continue;
      const [objectId, type, sizeText] = line.split(" ");
      const sizeBytes = Number(sizeText);
      const record = summary.byType[type];
      if (!record || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0) throw new Error(`Unexpected Git object record: ${line}`);
      summary.total.objects += 1;
      summary.total.bytes += sizeBytes;
      record.objects += 1;
      record.bytes += sizeBytes;
      if (type === "blob" && !current.has(objectId)) {
        summary.historicalOnlyBlobs.objects += 1;
        summary.historicalOnlyBlobs.bytes += sizeBytes;
      }
    }
  }
  return summary;
}
