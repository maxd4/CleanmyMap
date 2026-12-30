#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import path from "node:path";
import { gitExecutable } from "./git-executable.mjs";
import { inspectVercelProduction, inspectVercelProductionBootstrap } from "./deploy-validation-vercel.mjs";
export { inspectVercelCandidateDeployment, inspectVercelProjectCompatibility, inspectVercelProduction, inspectVercelProductionBootstrap } from "./deploy-validation-vercel.mjs";
import { recordDeploymentProof } from "../dev/artifact-retention.mjs";
import {
  dependencyGraphSnapshotsEqual,
  isDependencyAuditRelevantFile,
  isWebRelevantFile,
} from "../checks/validation-policy.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const CANONICAL_REPOSITORY = "maxd4/CleanmyMap";
const DEPLOYMENT_REFERENCE_VERSION = 1;

function isCanonicalRepository(value) {
  return String(value ?? "").toLocaleLowerCase("en-US") === CANONICAL_REPOSITORY.toLocaleLowerCase("en-US");
}

function git(repositoryRoot, args, { allowFailure = false } = {}) {
  try {
    return execFileSync(gitExecutable(), args, {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", allowFailure ? "pipe" : "inherit"],
    }).trim();
  } catch (error) {
    if (allowFailure) return "";
    throw error;
  }
}

function normalizePath(value) {
  return String(value).replaceAll("\\", "/").replace(/^\.\//, "");
}

function dirtyWorktreeFiles(repositoryRoot, { includeUntracked = true } = {}) {
  return git(
    repositoryRoot,
    ["status", "--porcelain", includeUntracked ? "--untracked-files=all" : "--untracked-files=no"],
    { allowFailure: true },
  )
    .split(/\r?\n/)
    .filter((line) => line.length >= 4)
    .filter((line) => {
      const file = normalizePath(line.slice(3).trim());
      if (line.startsWith("?? ") && (file.startsWith("artifacts/deploy/") || file.startsWith("artifacts/ci/deploy-proof/"))) {
        return false;
      }
      return true;
    })
    .map((line) => normalizePath(line.slice(3).trim()))
    .filter(Boolean);
}

function listDiffFiles(repositoryRoot, baseSha, candidateTreeSha) {
  return git(repositoryRoot, ["diff", "--name-only", baseSha, candidateTreeSha, "--"])
    .split(/\r?\n/)
    .map(normalizePath)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, "en"));
}

function readGitFile(repositoryRoot, sha, file) {
  return git(repositoryRoot, ["show", `${sha}:${file}`], { allowFailure: true });
}

function isPackageManifest(file) {
  return /(^|\/)package\.json$/.test(normalizePath(file));
}

function isLockfile(file) {
  return /(^|\/)package-lock\.json$/.test(normalizePath(file));
}

function isWebDependencyManifest(file) {
  const normalized = normalizePath(file);
  return normalized === "package.json" || normalized === "apps/web/package.json";
}

export function resolveDependencyGraphChange({ repositoryRoot, baseSha, candidateSha, candidateTreeSha = candidateSha, changedFiles = null } = {}) {
  const files = changedFiles ?? listDiffFiles(repositoryRoot, baseSha, candidateTreeSha);
  const manifestFiles = files.filter(isPackageManifest);
  const lockfileFiles = files.filter(isLockfile);
  const changedManifestFiles = manifestFiles.filter((file) => {
    const before = readGitFile(repositoryRoot, baseSha, file);
    const after = readGitFile(repositoryRoot, candidateTreeSha, file);
    return !dependencyGraphSnapshotsEqual(before, after);
  });
  const graphChanged = lockfileFiles.length > 0 || changedManifestFiles.length > 0;
  const webGraphChanged = lockfileFiles.length > 0
    || changedManifestFiles.some(isWebDependencyManifest)
    || files.some(isDependencyAuditRelevantFile);
  return {
    graphChanged,
    webGraphChanged,
    lockfileChanged: lockfileFiles.length > 0,
    manifestFiles,
    changedManifestFiles,
    lockfileFiles,
  };
}

function isUnsupportedDeployPath(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("maintenance/python/")
    || normalized.startsWith(".github/");
}

function isSharedWebContractPath(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("packages/")
    || normalized.startsWith("shared/")
    || normalized.startsWith("src/shared/");
}

function normalizePublicationReference({ publicationReference, deploymentReference, deploymentProof } = {}) {
  const source = publicationReference ?? deploymentReference;
  const proof = source?.proof ?? deploymentProof ?? (source && typeof source === "object" ? source : null);
  if (proof?.mode === "BOOTSTRAP_UNVERIFIED_PRODUCTION") {
    return {
      mode: proof.mode,
      provider: proof.provider ?? "vercel",
      projectName: proof.projectName ?? "",
      rootDirectory: proof.rootDirectory ?? "",
      projectId: proof.projectId ?? "",
      deploymentId: proof.deploymentId ?? "",
      productionAlias: proof.productionAlias ?? "",
      verified: proof.verified === true,
      verificationMethod: proof.verificationMethod ?? "",
      vercelInspection: proof.vercelInspection ?? null,
    };
  }
  const sha = source?.sha ?? source?.commitSha ?? source?.gitCommitSha
    ?? proof?.sha ?? proof?.commitSha ?? proof?.gitCommitSha ?? "";
  if (!proof || typeof proof !== "object") return null;
  const proofSha = proof.sha ?? proof.commitSha ?? proof.gitCommitSha ?? "";
  return {
    version: Number(proof.version ?? DEPLOYMENT_REFERENCE_VERSION),
    sha,
    proofSha,
    provider: proof.provider ?? proof.source ?? "",
    projectName: proof.projectName ?? "",
    rootDirectory: proof.rootDirectory ?? "",
    target: proof.target ?? proof.environment ?? "",
    projectId: proof.projectId ?? "",
    deploymentId: proof.deploymentId ?? proof.deploymentUid ?? proof.uid ?? "",
    productionAlias: proof.productionAlias ?? proof.alias ?? "",
    treeSha: proof.treeSha ?? source?.treeSha ?? "",
    validationFingerprint: proof.validationFingerprint ?? source?.validationFingerprint ?? "",
    verified: proof.verified === true,
    verificationMethod: proof.verificationMethod ?? "",
    vercelInspection: proof.vercelInspection ?? null,
  };
}

function listCandidateWebFiles(repositoryRoot, candidateSha) {
  return git(repositoryRoot, ["ls-tree", "-r", "--name-only", candidateSha])
    .split(/\r?\n/)
    .filter((file) => file && isWebRelevantFile(file))
    .sort((left, right) => left.localeCompare(right, "en"));
}

async function verifyPublicationReference({
  repositoryRoot,
  candidateSha,
  baseRef,
  publicationReference,
  deploymentReference,
  deploymentProof,
  bootstrapUnverifiedProduction = false,
  allowUnpublishedCandidate = false,
  vercelClient,
  persistDeploymentProof = true,
  recordProof = recordDeploymentProof,
} = {}) {
  const reference = normalizePublicationReference({ publicationReference, deploymentReference, deploymentProof });
  if (bootstrapUnverifiedProduction) {
    if (!reference || reference.mode !== "BOOTSTRAP_UNVERIFIED_PRODUCTION"
      || reference.provider !== "vercel" || reference.projectName !== "web"
      || reference.rootDirectory !== "apps/web" || !reference.projectId
      || !reference.deploymentId || reference.productionAlias !== "cleanmymap.fr"
      || reference.verified !== true || reference.verificationMethod !== "vercel-api-readonly-bootstrap-unattested-history"
      || reference.vercelInspection?.verified !== true
      || reference.vercelInspection?.deploymentId !== reference.deploymentId
      || reference.vercelInspection?.alias !== reference.productionAlias) {
      return { valid: false, reference, reason: "DEPLOY_BOOTSTRAP_PROOF_INVALID" };
    }
    const inspected = vercelClient
      ? await vercelClient({ proof: reference, bootstrap: true })
      : await inspectVercelProductionBootstrap({ repositoryRoot, productionAlias: reference.productionAlias });
    if (!inspected.valid || inspected.reference?.deploymentId !== reference.deploymentId
      || inspected.inspection?.verified !== true) {
      return { valid: false, reference, reason: inspected.reason ?? "DEPLOY_BOOTSTRAP_PRODUCTION_CHANGED" };
    }
    if (!allowUnpublishedCandidate) {
      const remoteMainSha = git(repositoryRoot, ["rev-parse", "--verify", "refs/remotes/origin/main"], { allowFailure: true });
      try {
        execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", candidateSha, remoteMainSha], {
          cwd: repositoryRoot,
          stdio: "ignore",
        });
      } catch {
        return { valid: false, reference, reason: "DEPLOY_BOOTSTRAP_CANDIDATE_NOT_PUBLISHED_MAIN" };
      }
    }
    return { valid: true, reference, reason: "DEPLOY_BOOTSTRAP_REFERENCE_VERIFIED" };
  }
  if (!reference || !SHA_PATTERN.test(reference.sha)) {
    return { valid: false, reference, reason: "DEPLOY_PUBLICATION_REFERENCE_UNVERIFIED" };
  }
  if (
    reference.version !== DEPLOYMENT_REFERENCE_VERSION
    || reference.provider !== "vercel"
    || reference.projectName !== "web"
    || reference.rootDirectory !== "apps/web"
    || reference.target !== "production"
    || !reference.projectId
    || reference.proofSha !== reference.sha
    || reference.verified !== true
    || !reference.verificationMethod
    || !reference.deploymentId
    || !reference.productionAlias
  ) {
    return { valid: false, reference, reason: "DEPLOY_PUBLICATION_PROOF_INVALID" };
  }
  const vercel = vercelClient
    ? await vercelClient({ repositoryRoot, proof: reference })
    : await inspectVercelProduction({ repositoryRoot, proof: reference });
  if (!vercel.valid) {
    return { valid: false, reference, reason: vercel.reason ?? "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE" };
  }
  reference.vercelInspection = vercel.inspection;
  const resolvedBaseSha = git(repositoryRoot, ["rev-parse", "--verify", `${reference.sha}^{commit}`], { allowFailure: true });
  if (resolvedBaseSha !== reference.sha) {
    return { valid: false, reference, reason: "DEPLOY_PUBLICATION_SHA_UNVERIFIED" };
  }
  if (baseRef && baseRef !== reference.sha && baseRef !== reference.ref) {
    return { valid: false, reference, reason: "DEPLOY_BASE_REF_NOT_PUBLICATION_REFERENCE" };
  }
  try {
    execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", reference.sha, candidateSha], {
      cwd: repositoryRoot,
      stdio: "ignore",
    });
  } catch {
    return { valid: false, reference, reason: "DEPLOY_PUBLICATION_NOT_ANCESTOR" };
  }
  if (persistDeploymentProof && repositoryRoot && typeof recordProof === "function") {
    reference.recordedProof = recordProof(repositoryRoot, reference);
  }
  return { valid: true, reference, reason: "DEPLOY_PUBLICATION_REFERENCE_VERIFIED" };
}

function isSmokeRelevantPath(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/web/src/app/api/")
    || normalized === "apps/web/vercel.json"
    || normalized === "apps/web/scripts/smoke-tests.mjs";
}

export async function resolveDeployCandidate({
  repositoryRoot,
  candidateSha,
  baseRef = "",
  publicationReference = null,
  deploymentReference = null,
  deploymentProof = null,
  bootstrapUnverifiedProduction = false,
  validateWebInventory = false,
  vercelClient,
  candidateTreeSha = "",
  candidateScope = "WORKTREE",
  allowDirtyCandidate = false,
  allowUnpublishedCandidate = false,
  allowedDirtyFiles = [],
  persistDeploymentProof = true,
  recordProof = recordDeploymentProof,
} = {}) {
  const currentSha = git(repositoryRoot, ["rev-parse", "HEAD"], { allowFailure: true });
  const requestedSha = candidateSha || currentSha;
  const result = {
    candidateSha: requestedSha,
    currentSha,
    candidateTreeSha: "",
    baseRef: baseRef || "",
    baseSha: "",
    productionBaseSha: "",
    publicationBaseSha: "",
    changedFiles: [],
    validationFiles: [],
    validationScope: "DIFF",
    webChangedFiles: [],
    unsupportedFiles: [],
    mobileChangedFiles: [],
    e2eChangedFiles: [],
    sharedChangedFiles: [],
    smokeRelevant: false,
    dependencyGraphChanged: false,
    dependencyGraph: null,
    publicationReference: null,
    scopeComplete: false,
    worktreeClean: false,
    repository: "",
    branch: "",
    originVerified: false,
    valid: false,
    reason: "DEPLOY_SCOPE_NOT_ESTABLISHED",
  };

  if (!SHA_PATTERN.test(requestedSha) || requestedSha !== currentSha) {
    result.reason = "DEPLOY_CANDIDATE_SHA_MISMATCH";
    return result;
  }

  result.candidateTreeSha = candidateTreeSha
    || git(repositoryRoot, ["rev-parse", `${requestedSha}^{tree}`], { allowFailure: true });
  if (!SHA_PATTERN.test(result.candidateTreeSha)) {
    result.reason = "DEPLOY_CANDIDATE_TREE_UNVERIFIED";
    return result;
  }

  const allowedDirty = new Set(allowedDirtyFiles.map((file) => normalizePath(path.relative(repositoryRoot, path.resolve(repositoryRoot, file)))));
  const normalizedScope = String(candidateScope ?? "WORKTREE").toUpperCase();
  const dirtyFiles = dirtyWorktreeFiles(repositoryRoot, {
    includeUntracked: normalizedScope !== "DYNAMIC_CANDIDATE",
  }).filter((file) => !allowedDirty.has(file));
  result.worktreeClean = dirtyFiles.length === 0;
  if (!result.worktreeClean && !allowDirtyCandidate && normalizedScope !== "DYNAMIC_CANDIDATE") {
    result.reason = "DEPLOY_WORKTREE_NOT_CLEAN";
    return result;
  }

  result.branch = git(repositoryRoot, ["branch", "--show-current"], { allowFailure: true });
  const origin = git(repositoryRoot, ["remote", "get-url", "origin"], { allowFailure: true });
  const repositoryMatch = origin.match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/i);
  result.repository = repositoryMatch?.[1] ?? "";
  if (!isCanonicalRepository(result.repository) || result.branch !== "main") {
    result.reason = "DEPLOY_PROVENANCE_UNVERIFIED";
    return result;
  }

  const publicationBaseSha = git(repositoryRoot, ["rev-parse", "--verify", "refs/remotes/origin/main"], { allowFailure: true });
  if (!SHA_PATTERN.test(publicationBaseSha)) {
    result.reason = "DEPLOY_PUBLICATION_BASE_UNVERIFIED";
    return result;
  }
  if (!allowUnpublishedCandidate) {
    try {
      git(repositoryRoot, ["merge-base", "--is-ancestor", requestedSha, publicationBaseSha]);
    } catch {
      result.reason = "DEPLOY_CANDIDATE_NOT_PUBLISHED_MAIN";
      return result;
    }
  }
  result.publicationBaseSha = publicationBaseSha;

  bootstrapUnverifiedProduction = bootstrapUnverifiedProduction
    || (!publicationReference && !deploymentReference && !deploymentProof);
  let bootstrapReference = null;
  if (bootstrapUnverifiedProduction && !publicationReference && !deploymentReference && !deploymentProof) {
    const inspected = vercelClient
      ? await vercelClient({ repositoryRoot, bootstrap: true })
      : await inspectVercelProductionBootstrap({ repositoryRoot });
    if (!inspected.valid) {
      result.reason = inspected.reason ?? "DEPLOY_BOOTSTRAP_PRODUCTION_UNVERIFIED";
      return result;
    }
    bootstrapReference = inspected.reference;
  }

  const publication = await verifyPublicationReference({
    repositoryRoot,
    candidateSha: requestedSha,
    baseRef,
    publicationReference: bootstrapReference ?? publicationReference,
    deploymentReference,
    deploymentProof,
    bootstrapUnverifiedProduction,
    allowUnpublishedCandidate,
    vercelClient,
    persistDeploymentProof,
    recordProof,
  });
  const verifiedPublication = publication;
  result.publicationReference = verifiedPublication.reference;
  if (!verifiedPublication.valid) {
    result.reason = verifiedPublication.reason;
    return result;
  }
  if (bootstrapUnverifiedProduction) {
    result.baseRef = "BOOTSTRAP_NO_VERIFIED_PRODUCTION_SHA";
    result.publicationBaseSha = publicationBaseSha;
    result.bootstrapProductionReference = true;
    result.changedFiles = listCandidateWebFiles(repositoryRoot, requestedSha);
    result.validationFiles = result.changedFiles;
    result.validationScope = "BOOTSTRAP_WEB_INVENTORY";
  } else {
    result.baseSha = verifiedPublication.reference.sha;
    result.productionBaseSha = result.baseSha;
    result.baseRef = verifiedPublication.reference.sha;
    result.changedFiles = listDiffFiles(repositoryRoot, result.baseSha, result.candidateTreeSha);
    result.validationFiles = validateWebInventory
      ? listCandidateWebFiles(repositoryRoot, requestedSha)
      : result.changedFiles;
    result.validationScope = validateWebInventory ? "WEB_INVENTORY" : "DIFF";
  }
  result.webChangedFiles = result.changedFiles.filter((file) => isWebRelevantFile(file) || isSharedWebContractPath(file));
  result.unsupportedFiles = result.changedFiles.filter(isUnsupportedDeployPath);
  result.mobileChangedFiles = result.changedFiles.filter((file) => normalizePath(file).startsWith("apps/mobile/"));
  result.e2eChangedFiles = result.changedFiles.filter((file) => normalizePath(file).startsWith("e2e/"));
  result.sharedChangedFiles = result.changedFiles.filter(isSharedWebContractPath);
  result.smokeRelevant = result.changedFiles.some(isSmokeRelevantPath);
  result.dependencyGraph = bootstrapUnverifiedProduction
    ? {
      webGraphChanged: result.changedFiles.some(isDependencyAuditRelevantFile),
      graphChanged: result.changedFiles.some((file) => /(^|\/)package(?:-lock)?\.json$/.test(file)),
      changedManifestFiles: [],
      lockfileFiles: result.changedFiles.filter((file) => /(^|\/)package-lock\.json$/.test(file)),
    }
    : resolveDependencyGraphChange({
    repositoryRoot,
    baseSha: result.baseSha,
    candidateSha: requestedSha,
    candidateTreeSha: result.candidateTreeSha,
    changedFiles: result.changedFiles,
    });
  result.dependencyGraphChanged = bootstrapUnverifiedProduction ? false : result.dependencyGraph.webGraphChanged;
  if (result.changedFiles.length === 0) {
    result.reason = "DEPLOY_NO_EXPLOITABLE_DIFF";
    return result;
  }
  if (result.unsupportedFiles.length > 0) {
    result.reason = "DEPLOY_SCOPE_NOT_WEB_ONLY";
    return result;
  }
  if (result.webChangedFiles.length === 0 && !validateWebInventory) {
    result.reason = "DEPLOY_NO_WEB_DIFF";
    return result;
  }

  result.originVerified = true;
  result.scopeComplete = true;
  result.valid = true;
  result.reason = "DEPLOY_SCOPE_VERIFIED";
  return result;
}
