import {
  DUPLICATION_POLICY_VERSION, DUPLICATION_TOOL, DUPLICATION_TOOL_VERSION, DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS, DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING, DUPLICATION_TARGET_PERCENTAGE,
  DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION, DUPLICATION_DURABLE_CLASSIFICATIONS, DUPLICATION_GRACE,
  DUPLICATION_SCOPES, DUPLICATION_PATH_PREFIXES,
} from "./duplication-policy-config.mjs";
import {
  listGitCandidateFiles, listGitUntrackedFilesForScope, isPathAdmissibleForDuplicationScope, canonicalizeJscpdOccurrencePath,
  findDuplicationPathMatches, resolveDuplicationPath, duplicationRuntimeForPath,
  classifyCloneRuntimeAttribution, summarizeDuplicationByRuntime, normalizeOccurrencePath,
} from "./duplication-policy-paths.mjs";
import {
  computeDuplicationPolicyFingerprint, DUPLICATION_POLICY_FINGERPRINT,
  buildJscpdArguments, validateDuplicationMetricsBaseline, compareDuplicationMetrics, evaluateDuplicationTarget,
  readJscpdMetrics, nativeBaselineFingerprintCount, readJscpdFingerprints,
} from "./duplication-policy-metrics.mjs";
export {
  DUPLICATION_POLICY_VERSION, DUPLICATION_TOOL, DUPLICATION_TOOL_VERSION, DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS, DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING, DUPLICATION_TARGET_PERCENTAGE,
  DUPLICATION_GRACE, DUPLICATION_SCOPES, DUPLICATION_PATH_PREFIXES, DUPLICATION_POLICY_FINGERPRINT,
  computeDuplicationPolicyFingerprint, validateDuplicationMetricsBaseline,
  buildJscpdArguments,
  compareDuplicationMetrics, evaluateDuplicationTarget, readJscpdMetrics, nativeBaselineFingerprintCount,
  readJscpdFingerprints, listGitCandidateFiles, listGitUntrackedFilesForScope, isPathAdmissibleForDuplicationScope,
  canonicalizeJscpdOccurrencePath, findDuplicationPathMatches, resolveDuplicationPath, duplicationRuntimeForPath,
  classifyCloneRuntimeAttribution, summarizeDuplicationByRuntime,
};

function firstString(...values) {
  return values.find((value) => typeof value === "string" && value.length > 0) ?? null;
}

function firstInteger(...values) {
  return values.find((value) => Number.isInteger(value)) ?? null;
}

function canonicalizeReportPathOrThrow(sourcePath, repositoryRoot, context) {
  const canonical = canonicalizeJscpdOccurrencePath(sourcePath, repositoryRoot);
  if (!canonical) {
    throw new Error(`jscpd report contains an external or ambiguous path (${context}): ${sourcePath}`);
  }
  return canonical;
}

export function canonicalizeJscpdReports(report, sarifReport, repositoryRoot = process.cwd()) {
  const nextReport = structuredClone(report);
  if (Array.isArray(nextReport?.duplicates)) {
    for (const [index, duplicate] of nextReport.duplicates.entries()) {
      for (const side of ["firstFile", "secondFile"]) {
        const location = duplicate?.[side];
        if (!location || typeof location !== "object") continue;
        for (const key of ["name", "path", "file", "fileName", "uri"]) {
          if (typeof location[key] === "string" && location[key].length > 0) {
            location[key] = canonicalizeReportPathOrThrow(location[key], repositoryRoot, `JSON duplicate ${index + 1} ${side}.${key}`);
          }
        }
      }
    }
  }
  const nextSarif = structuredClone(sarifReport);
  if (Array.isArray(nextSarif?.runs)) {
    for (const run of nextSarif.runs) {
      if (Array.isArray(run?.artifacts)) {
        for (const [index, artifact] of run.artifacts.entries()) {
          if (typeof artifact?.location?.uri === "string" && artifact.location.uri.length > 0) {
            artifact.location.uri = canonicalizeReportPathOrThrow(artifact.location.uri, repositoryRoot, `SARIF artifact ${index + 1}`);
          }
        }
      }
      if (Array.isArray(run?.results)) {
        for (const [index, result] of run.results.entries()) {
          for (const loc of result?.locations ?? []) {
            if (typeof loc?.physicalLocation?.artifactLocation?.uri === "string" && loc.physicalLocation.artifactLocation.uri.length > 0) {
              const rawUri = loc.physicalLocation.artifactLocation.uri;
              const canonicalUri = canonicalizeReportPathOrThrow(rawUri, repositoryRoot, `SARIF result ${index + 1} location`);
              loc.physicalLocation.artifactLocation.uri = canonicalUri;
              if (typeof result?.message?.text === "string") {
                result.message.text = result.message.text.replaceAll(rawUri, canonicalUri);
              }
            }
          }
          for (const rel of result?.relatedLocations ?? []) {
            if (typeof rel?.physicalLocation?.artifactLocation?.uri === "string" && rel.physicalLocation.artifactLocation.uri.length > 0) {
              const rawUri = rel.physicalLocation.artifactLocation.uri;
              const canonicalUri = canonicalizeReportPathOrThrow(rawUri, repositoryRoot, `SARIF result ${index + 1} relatedLocation`);
              rel.physicalLocation.artifactLocation.uri = canonicalUri;
              if (typeof rel?.message?.text === "string") {
                rel.message.text = rel.message.text.replaceAll(rawUri, canonicalUri);
              }
              if (typeof result?.message?.text === "string") {
                result.message.text = result.message.text.replaceAll(rawUri, canonicalUri);
              }
            }
          }
        }
      }
    }
  }
  return { report: nextReport, sarifReport: nextSarif };
}

function readJscpdOccurrence(location, repositoryRoot = null, options = {}) {
  if (!location || typeof location !== "object") return null;
  const sourcePath = firstString(location.name, location.path, location.file, location.fileName, location.uri);
  const startLine = firstInteger(location.start, location.startLine, location.startLoc?.line, location.region?.startLine);
  const endLine = firstInteger(location.end, location.endLine, location.endLoc?.line, location.region?.endLine);
  if (!sourcePath || startLine === null || endLine === null || startLine < 1 || endLine < startLine) return null;
  const canonicalPath = canonicalizeJscpdOccurrencePath(sourcePath, repositoryRoot, options);
  if (!canonicalPath) return null;
  return { path: canonicalPath, startLine, endLine };
}

function readSarifOccurrence(result, index, repositoryRoot = null, options = {}) {
  const locationEntry = index === 0
    ? result?.locations?.[0]
    : result?.relatedLocations?.[0] ?? result?.locations?.[1];
  const location = locationEntry?.physicalLocation;
  if (!location) return null;
  return readJscpdOccurrence({
    uri: location.artifactLocation?.uri,
    region: location.region,
  }, repositoryRoot, options);
}

function hasSarifOccurrence(result, index) {
  return index === 0
    ? Array.isArray(result?.locations) && result.locations.length > 0
    : (Array.isArray(result?.relatedLocations) && result.relatedLocations.length > 0)
      || (Array.isArray(result?.locations) && result.locations.length > 1);
}

export function readJscpdOccurrences(
  report,
  sarifReport,
  scopeName,
  { repositoryRoot = process.cwd(), candidateFiles = null } = {},
) {
  if (typeof scopeName !== "string" || scopeName.length === 0) {
    throw new Error("jscpd occurrence projection requires a scope name.");
  }
  const duplicates = report?.duplicates;
  const results = sarifReport?.runs?.[0]?.results;
  if (!Array.isArray(duplicates)) {
    throw new Error("jscpd report malformed: duplicates is required for occurrence projection.");
  }
  if (!Array.isArray(results)) {
    throw new Error("jscpd SARIF report malformed: runs[0].results is required for occurrence projection.");
  }
  if (duplicates.length !== results.length) {
    throw new Error(`jscpd occurrence projection mismatch: ${duplicates.length} JSON clones versus ${results.length} SARIF results.`);
  }

  const occurrenceOptions = { candidateFiles, scopeName: candidateFiles ? scopeName : null };

  return duplicates.map((duplicate, index) => {
    const fingerprint = results[index]?.partialFingerprints?.["jscpdCloneHash/v1"];
    if (typeof fingerprint !== "string" || fingerprint.length === 0) {
      throw new Error("jscpd SARIF report malformed: jscpdCloneHash/v1 is required for occurrence projection.");
    }
    const jsonOccurrenceA = readJscpdOccurrence(duplicate?.firstFile, repositoryRoot, occurrenceOptions);
    const jsonOccurrenceB = readJscpdOccurrence(duplicate?.secondFile, repositoryRoot, occurrenceOptions);
    const sarifOccurrenceA = readSarifOccurrence(results[index], 0, repositoryRoot, occurrenceOptions);
    const sarifOccurrenceB = readSarifOccurrence(results[index], 1, repositoryRoot, occurrenceOptions);
    if ((duplicate?.firstFile && !jsonOccurrenceA) || (duplicate?.secondFile && !jsonOccurrenceB)) {
      throw new Error(`jscpd occurrence projection malformed at clone ${index + 1}: invalid JSON source location.`);
    }
    if ((hasSarifOccurrence(results[index], 0) && !sarifOccurrenceA)
      || (hasSarifOccurrence(results[index], 1) && !sarifOccurrenceB)) {
      throw new Error(`jscpd occurrence projection malformed at clone ${index + 1}: invalid SARIF source location.`);
    }
    if (jsonOccurrenceA && sarifOccurrenceA && JSON.stringify(jsonOccurrenceA) !== JSON.stringify(sarifOccurrenceA)) {
      throw new Error(`jscpd occurrence projection incoherent at clone ${index + 1}: first source location differs between JSON and SARIF.`);
    }
    if (jsonOccurrenceB && sarifOccurrenceB && JSON.stringify(jsonOccurrenceB) !== JSON.stringify(sarifOccurrenceB)) {
      throw new Error(`jscpd occurrence projection incoherent at clone ${index + 1}: second source location differs between JSON and SARIF.`);
    }
    const occurrenceA = jsonOccurrenceA ?? sarifOccurrenceA;
    const occurrenceB = jsonOccurrenceB ?? sarifOccurrenceB;
    if (!occurrenceA || !occurrenceB) {
      throw new Error(`jscpd occurrence projection malformed at clone ${index + 1}: two source locations are required.`);
    }
    return {
      scope: scopeName,
      fingerprint,
      occurrenceA,
      occurrenceB,
    };
  });
}

function justificationError(message) {
  throw new Error(`duplication justifications malformed: ${message}`);
}

function evidenceCoversOccurrence(evidence, occurrence) {
  const normalizedEvidence = evidence.replaceAll("\\", "/");
  const normalizedPath = normalizeOccurrencePath(occurrence.path);
  if (normalizedEvidence.includes(normalizedPath)) return true;
  return DUPLICATION_PATH_PREFIXES.some((prefix) => {
    if (!normalizedPath.startsWith(prefix)) return false;
    const relativePath = normalizedPath.slice(prefix.length);
    return normalizedEvidence.split(/\s+/).some((token) => {
      const reference = token.replace(/^[([{`"']+/, "").replace(/[)\]},;.!?`"']+$/, "");
      return reference === relativePath || reference.startsWith(relativePath + ":");
    });
  });
}

function evidenceCoversCurrentPair(evidence, occurrences) {
  return occurrences.some((occurrence) => (
    evidenceCoversOccurrence(evidence, occurrence.occurrenceA)
    && evidenceCoversOccurrence(evidence, occurrence.occurrenceB)
  ));
}

export function validateDuplicationJustificationsRegistry(
  registry,
  {
    nativeBaselines = {},
    currentFingerprintsByScope = null,
    currentOccurrencesByScope = null,
    reviewedRefValidation = null,
  } = {},
) {
  if (!registry || registry.schemaVersion !== DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION) {
    justificationError(`schemaVersion ${DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION} required.`);
  }
  if (!Array.isArray(registry.justifications)) {
    justificationError("justifications array is required.");
  }

  const seen = new Set();
  const counts = Object.fromEntries(Object.keys(DUPLICATION_SCOPES).map((scopeName) => [scopeName, 0]));
  const classificationCounts = Object.fromEntries(DUPLICATION_DURABLE_CLASSIFICATIONS.map((classification) => [classification, 0]));
  const classifications = Object.fromEntries(DUPLICATION_DURABLE_CLASSIFICATIONS.map((classification) => [classification, []]));
  const stale = [];
  const staleByClassification = Object.fromEntries(DUPLICATION_DURABLE_CLASSIFICATIONS.map((classification) => [classification, []]));
  const reviewedRefChecks = new Map();
  for (const [index, justification] of registry.justifications.entries()) {
    if (!justification || typeof justification !== "object") {
      justificationError(`entry ${index} must be an object.`);
    }
    const { scope, fingerprint, classification, reason, evidence, reviewedRef } = justification;
    if (!Object.hasOwn(DUPLICATION_SCOPES, scope)) {
      justificationError(`entry ${index} has an unknown scope.`);
    }
    if (typeof fingerprint !== "string" || !/^[0-9a-f]{16}$/i.test(fingerprint)) {
      justificationError(`entry ${index} has an invalid fingerprint.`);
    }
    const identity = `${scope}:${fingerprint}`;
    if (seen.has(identity)) {
      justificationError(`duplicate entry for ${identity}.`);
    }
    seen.add(identity);
    if (!DUPLICATION_DURABLE_CLASSIFICATIONS.includes(classification)) {
      justificationError(`entry ${index} must use KEEP_INTENTIONAL or NO_ACTION_NOISE.`);
    }
    if (typeof reason !== "string" || reason.trim().length === 0) {
      justificationError(`entry ${index} requires a non-empty reason.`);
    }
    if (typeof evidence !== "string" || evidence.trim().length === 0) {
      justificationError(`entry ${index} requires non-empty evidence.`);
    }
    if (typeof reviewedRef !== "string" || !/^[0-9a-f]{40}$/i.test(reviewedRef)) {
      justificationError(`entry ${index} requires a full reviewedRef SHA.`);
    }
    if (reviewedRefValidation) {
      const { auditedSha, gitRunner } = reviewedRefValidation;
      if (typeof auditedSha !== "string" || !/^[0-9a-f]{40}$/i.test(auditedSha)) {
        justificationError("reviewedRef validation requires a full audited SHA.");
      }
      if (typeof gitRunner !== "function") {
        justificationError("reviewedRef validation requires a Git runner.");
      }
      const cacheKey = `${reviewedRef}:${auditedSha}`;
      let reviewedRefCheck = reviewedRefChecks.get(cacheKey);
      if (reviewedRefCheck === undefined) {
        try {
          gitRunner(["cat-file", "-e", `${reviewedRef}^{commit}`]);
        } catch {
          reviewedRefCheck = "missing";
        }
        if (reviewedRefCheck === undefined) {
          try {
            gitRunner(["merge-base", "--is-ancestor", reviewedRef, auditedSha]);
          } catch {
            reviewedRefCheck = "not-ancestor";
          }
        }
        if (reviewedRefCheck === undefined) reviewedRefCheck = "valid";
        reviewedRefChecks.set(cacheKey, reviewedRefCheck);
      }
      if (reviewedRefCheck === "missing") {
        justificationError(`entry ${index} reviewedRef does not resolve to a Git commit.`);
      }
      if (reviewedRefCheck === "not-ancestor") {
        justificationError(`entry ${index} reviewedRef ${reviewedRef} is not an ancestor of audited SHA ${auditedSha}.`);
      }
    }

    const currentFingerprints = currentFingerprintsByScope?.[scope];
    const baseline = nativeBaselines[scope];
    nativeBaselineFingerprintCount(baseline);
    if (!Object.hasOwn(baseline.fingerprints, fingerprint) && !currentFingerprints?.has(fingerprint)) {
      justificationError(`entry ${index} targets an unknown native fingerprint or CURRENT fingerprint.`);
    }

    if (currentFingerprints && !currentFingerprints.has(fingerprint)) {
      stale.push(identity);
      staleByClassification[classification].push(identity);
    }
    const currentOccurrences = currentOccurrencesByScope?.[scope];
    if (currentOccurrences && currentFingerprints?.has(fingerprint)) {
      const matchingOccurrences = currentOccurrences.filter((occurrence) => occurrence.fingerprint === fingerprint);
      if (!evidenceCoversCurrentPair(evidence, matchingOccurrences)) {
        justificationError(`entry ${index} evidence does not cover the CURRENT occurrence pair.`);
      }
    }
    counts[scope] += 1;
    classificationCounts[classification] += 1;
    classifications[classification].push(identity);
  }

  return {
    counts,
    classificationCounts,
    classifications,
    keepIntentional: classificationCounts.KEEP_INTENTIONAL,
    noActionNoise: classificationCounts.NO_ACTION_NOISE,
    stale,
    staleKeepIntentional: staleByClassification.KEEP_INTENTIONAL,
    staleNoActionNoise: staleByClassification.NO_ACTION_NOISE,
  };
}
