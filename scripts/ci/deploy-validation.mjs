#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gitExecutable } from "./git-executable.mjs";
import {
  dependencyGraphSnapshotsEqual,
  isDependencyAuditRelevantFile,
  isWebRelevantFile,
} from "../checks/validation-policy.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const CANONICAL_REPOSITORY = "maxd4/CleanmyMap";
const DEPLOYMENT_REFERENCE_VERSION = 1;
const VERCEL_API_BASE = "https://api.vercel.com";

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
    .map((line) => line.slice(3).trim())
    .filter(Boolean)
    .map(normalizePath);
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

function readLinkedVercelProject(repositoryRoot) {
  for (const candidate of [
    path.join(repositoryRoot, "apps", "web", ".vercel", "project.json"),
    path.join(repositoryRoot, ".vercel", "project.json"),
  ]) {
    try {
      const project = JSON.parse(fs.readFileSync(candidate, "utf8"));
      if (project?.projectId) return project;
    } catch {
      // The authenticated API remains the source of truth; a missing local link blocks DEPLOY.
    }
  }
  return null;
}

export async function inspectVercelProjectCompatibility({
  repositoryRoot,
  linkedProjectRoot = process.env.CMM_CANONICAL_REPO_ROOT || repositoryRoot,
  fetchImpl = globalThis.fetch,
  token = process.env.VERCEL_TOKEN?.trim() || "",
  cliApiRequest = requestVercelApiWithCli,
  projectId = process.env.VERCEL_PROJECT_ID?.trim() || readLinkedVercelProject(linkedProjectRoot)?.projectId || "",
  teamId = process.env.VERCEL_ORG_ID?.trim() || readLinkedVercelProject(linkedProjectRoot)?.orgId || "",
} = {}) {
  if (!projectId || ((token && typeof fetchImpl !== "function"))) {
    return { valid: false, reason: "DEPLOY_VERCEL_AUTH_UNAVAILABLE" };
  }
  try {
    const project = await fetchVercelJson(
      fetchImpl,
      `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${vercelQueryString(teamId)}`,
      token,
      cliApiRequest,
    );
    const repository = resolveVercelRepository(project, {});
    const inspection = {
      verified: project.id === projectId
        && project.name === "web"
        && project.rootDirectory === "apps/web"
        && project.nodeVersion === "24.x"
        && isCanonicalRepository(repository),
      projectId: project.id ?? "",
      projectName: project.name ?? "",
      rootDirectory: project.rootDirectory ?? "",
      nodeVersion: project.nodeVersion ?? "",
      repository,
      verificationMethod: "vercel-api-project-compatibility-readonly",
    };
    return inspection.verified
      ? { valid: true, inspection }
      : { valid: false, inspection, reason: "DEPLOY_VERCEL_PROJECT_INCOMPATIBLE" };
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function vercelQuery(teamId) {
  return teamId ? `&teamId=${encodeURIComponent(teamId)}` : "";
}

function vercelQueryString(teamId) {
  const query = vercelQuery(teamId);
  return query ? `?${query.slice(1)}` : "";
}

function resolveVercelCliEntry() {
  const candidates = [
    process.env.VERCEL_CLI_ENTRY,
    process.env.APPDATA ? path.join(process.env.APPDATA, "npm", "node_modules", "vercel", "dist", "vc.js") : "",
    process.env.NPM_CONFIG_PREFIX ? path.join(process.env.NPM_CONFIG_PREFIX, "node_modules", "vercel", "dist", "vc.js") : "",
    path.join(process.cwd(), "node_modules", "vercel", "dist", "vc.js"),
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? "";
}

function requestVercelApiWithCli(url) {
  const parsedUrl = new URL(url);
  if (parsedUrl.origin !== VERCEL_API_BASE) throw new Error("VERCEL_CLI_API_ORIGIN_INVALID");
  const cliEntry = resolveVercelCliEntry();
  if (process.platform === "win32" && !cliEntry) throw new Error("VERCEL_CLI_ENTRY_UNAVAILABLE");
  const command = cliEntry ? process.execPath : "vercel";
  const args = cliEntry
    ? [cliEntry, "api", `${parsedUrl.pathname}${parsedUrl.search}`, "--scope", "maxdperso", "--raw"]
    : ["api", `${parsedUrl.pathname}${parsedUrl.search}`, "--scope", "maxdperso", "--raw"];
  const output = execFileSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  try {
    return JSON.parse(output);
  } catch {
    throw new Error("VERCEL_CLI_API_RESPONSE_INVALID");
  }
}

async function fetchVercelJson(fetchImpl, url, token, cliApiRequest = requestVercelApiWithCli) {
  if (!token) return cliApiRequest(url);
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Vercel API ${response.status} ${response.statusText}`);
  return response.json();
}

function resolveVercelRepository(project, deployment) {
  const projectRepository = project.link?.org && project.link?.repo
    ? `${project.link.org}/${project.link.repo}`
    : "";
  const deploymentRepository = deployment.meta?.githubCommitOrg && deployment.meta?.githubCommitRepo
    ? `${deployment.meta.githubCommitOrg}/${deployment.meta.githubCommitRepo}`
    : deployment.gitSource?.org && deployment.gitSource?.repo
      ? `${deployment.gitSource.org}/${deployment.gitSource.repo}`
      : "";
  if (projectRepository && deploymentRepository && projectRepository !== deploymentRepository) return "";
  return projectRepository || deploymentRepository;
}

export async function inspectVercelProduction({
  repositoryRoot,
  proof,
  fetchImpl = globalThis.fetch,
  token = process.env.VERCEL_TOKEN?.trim() || "",
  cliApiRequest = requestVercelApiWithCli,
  projectId = process.env.VERCEL_PROJECT_ID?.trim() || readLinkedVercelProject(repositoryRoot)?.projectId || "",
  teamId = process.env.VERCEL_ORG_ID?.trim() || readLinkedVercelProject(repositoryRoot)?.orgId || "",
} = {}) {
  if ((token && typeof fetchImpl !== "function") || !projectId || !proof?.deploymentId || !proof?.productionAlias) {
    return { valid: false, reason: "DEPLOY_VERCEL_AUTH_UNAVAILABLE" };
  }
  try {
    const expectedSha = proof.sha ?? proof.commitSha ?? proof.gitCommitSha ?? "";
    const query = vercelQueryString(teamId);
    const project = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${query}`, token, cliApiRequest);
    const deployment = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v13/deployments/${encodeURIComponent(proof.deploymentId)}${query}`, token, cliApiRequest);
    const aliases = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v2/deployments/${encodeURIComponent(proof.deploymentId)}/aliases${query}`, token, cliApiRequest);
    const alias = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v4/aliases/${encodeURIComponent(proof.productionAlias)}${query}`, token, cliApiRequest);
    const repository = resolveVercelRepository(project, deployment);
    const meta = deployment.meta ?? {};
    const verifiedCliProvenance = meta.cleanmymapProvenanceVersion === "1"
      && meta.cleanmymapGitSha === expectedSha
      && meta.cleanmymapTreeSha === proof.treeSha
      && meta.cleanmymapValidationFingerprint === proof.validationFingerprint
      && /^[0-9a-f]{40}$/i.test(meta.cleanmymapTreeSha ?? "")
      && /^[0-9a-f]{64}$/i.test(meta.cleanmymapValidationFingerprint ?? "");
    const gitSha = deployment.gitSource?.sha ?? meta.githubCommitSha ?? meta.gitCommitSha
      ?? (verifiedCliProvenance ? meta.cleanmymapGitSha : "");
    const aliasNames = (Array.isArray(aliases) ? aliases : aliases.aliases ?? []).map((alias) => typeof alias === "string" ? alias : alias?.alias).filter(Boolean);
    const aliasDeploymentId = alias?.deploymentId ?? alias?.deployment?.id ?? "";
    const aliasProjectId = alias?.projectId ?? "";
    const aliasDeletedAt = alias?.deletedAt ?? null;
    const inspection = {
      verified: project.id === projectId
        && proof.projectId === project.id
        && project.name === "web"
        && project.rootDirectory === "apps/web"
        && isCanonicalRepository(repository)
        && deployment.id === proof.deploymentId
        && deployment.projectId === project.id
        && deployment.target === "production"
        && deployment.readyState === "READY"
        && gitSha === expectedSha
        && aliasNames.includes(proof.productionAlias)
        && alias?.alias === proof.productionAlias
        && aliasDeploymentId === proof.deploymentId
        && aliasProjectId === project.id
        && aliasDeletedAt === null,
      projectId: project.id ?? "",
      projectName: project.name ?? "",
      rootDirectory: project.rootDirectory ?? "",
      repository,
      deploymentId: deployment.id ?? deployment.uid ?? "",
      deploymentProjectId: deployment.projectId ?? "",
      target: deployment.target ?? "",
      readyState: deployment.readyState ?? "",
      gitSha,
      gitTreeSha: verifiedCliProvenance ? meta.cleanmymapTreeSha : "",
      validationFingerprint: verifiedCliProvenance ? meta.cleanmymapValidationFingerprint : "",
      productionAlias: proof.productionAlias,
      aliases: aliasNames,
      alias: alias?.alias ?? "",
      aliasDeploymentId,
      aliasProjectId,
      aliasDeletedAt,
      verificationMethod: "vercel-api-readonly",
    };
    return inspection.verified
      ? { valid: true, inspection }
      : { valid: false, inspection, reason: "DEPLOY_VERCEL_PROVENANCE_MISMATCH" };
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function inspectVercelProductionBootstrap({
  repositoryRoot,
  fetchImpl = globalThis.fetch,
  token = process.env.VERCEL_TOKEN?.trim() || "",
  cliApiRequest = requestVercelApiWithCli,
  projectId = process.env.VERCEL_PROJECT_ID?.trim() || readLinkedVercelProject(repositoryRoot)?.projectId || "",
  teamId = process.env.VERCEL_ORG_ID?.trim() || readLinkedVercelProject(repositoryRoot)?.orgId || "",
  productionAlias = "cleanmymap.fr",
} = {}) {
  if ((token && typeof fetchImpl !== "function") || !projectId) {
    return { valid: false, reason: "DEPLOY_VERCEL_AUTH_UNAVAILABLE" };
  }
  try {
    const query = vercelQueryString(teamId);
    const project = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${query}`, token, cliApiRequest);
    const alias = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v4/aliases/${encodeURIComponent(productionAlias)}${query}`, token, cliApiRequest);
    const deploymentId = alias?.deploymentId ?? alias?.deployment?.id ?? "";
    if (!deploymentId) return { valid: false, reason: "DEPLOY_BOOTSTRAP_PRODUCTION_ALIAS_UNRESOLVED" };
    const deployment = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v13/deployments/${encodeURIComponent(deploymentId)}${query}`, token, cliApiRequest);
    const aliases = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v2/deployments/${encodeURIComponent(deploymentId)}/aliases${query}`, token, cliApiRequest);
    const repository = resolveVercelRepository(project, deployment);
    const deploymentAliases = (Array.isArray(aliases) ? aliases : aliases.aliases ?? [])
      .map((entry) => typeof entry === "string" ? entry : entry?.alias)
      .filter(Boolean);
    const gitSha = deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha ?? deployment.meta?.gitCommitSha
      ?? deployment.meta?.cleanmymapGitSha ?? "";
    const inspection = {
      verified: project.id === projectId
        && project.name === "web"
        && project.rootDirectory === "apps/web"
        && project.nodeVersion === "24.x"
        && isCanonicalRepository(repository)
        && deployment.id === deploymentId
        && deployment.projectId === project.id
        && deployment.target === "production"
        && deployment.readyState === "READY"
        && alias.alias === productionAlias
        && (alias.projectId ?? project.id) === project.id
        && (alias.deletedAt ?? null) === null
        && deploymentAliases.includes(productionAlias),
      projectId: project.id ?? "",
      projectName: project.name ?? "",
      rootDirectory: project.rootDirectory ?? "",
      nodeVersion: project.nodeVersion ?? "",
      repository,
      deploymentId: deployment.id ?? "",
      deploymentProjectId: deployment.projectId ?? "",
      target: deployment.target ?? "",
      readyState: deployment.readyState ?? "",
      gitSha,
      productionAlias,
      aliases: deploymentAliases,
      alias: alias.alias ?? "",
      aliasDeploymentId: deploymentId,
      aliasProjectId: alias.projectId ?? project.id ?? "",
      aliasDeletedAt: alias.deletedAt ?? null,
      verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
    };
    return inspection.verified
      ? {
        valid: true,
        reference: {
          mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
          provider: "vercel",
          projectName: "web",
          rootDirectory: "apps/web",
          projectId,
          deploymentId,
          productionAlias,
          verified: true,
          verificationMethod: inspection.verificationMethod,
          vercelInspection: inspection,
        },
        inspection,
      }
      : { valid: false, inspection, reason: "DEPLOY_BOOTSTRAP_PRODUCTION_INSPECTION_MISMATCH" };
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function inspectVercelCandidateDeployment({
  repositoryRoot,
  deploymentId,
  candidateSha,
  expectedTarget = "production",
  expectedUrl = "",
  fetchImpl = globalThis.fetch,
  token = process.env.VERCEL_TOKEN?.trim() || "",
  cliApiRequest = requestVercelApiWithCli,
  projectId = process.env.VERCEL_PROJECT_ID?.trim() || readLinkedVercelProject(repositoryRoot)?.projectId || "",
  teamId = process.env.VERCEL_ORG_ID?.trim() || readLinkedVercelProject(repositoryRoot)?.orgId || "",
} = {}) {
  if (!deploymentId || !SHA_PATTERN.test(candidateSha ?? "") || !projectId) {
    return { valid: false, reason: "DEPLOY_CANDIDATE_DEPLOYMENT_ARGUMENTS_INVALID" };
  }
  if ((token && typeof fetchImpl !== "function")) return { valid: false, reason: "DEPLOY_VERCEL_AUTH_UNAVAILABLE" };
  try {
    const query = vercelQueryString(teamId);
    const [project, deployment] = await Promise.all([
      fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${query}`, token, cliApiRequest),
      fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v13/deployments/${encodeURIComponent(deploymentId)}${query}`, token, cliApiRequest),
    ]);
    const repository = resolveVercelRepository(project, deployment);
    const meta = deployment.meta ?? {};
    const gitSha = deployment.gitSource?.sha ?? meta.githubCommitSha ?? meta.gitCommitSha ?? "";
    const branch = deployment.gitSource?.ref ?? meta.githubCommitRef ?? "";
    const url = deployment.url ? `https://${deployment.url}` : "";
    // Vercel snapshots projectSettings on the deployment. Its explicit
    // nodeVersion overrides that snapshot; the live project setting may have
    // changed since this deployment was built and is reported separately.
    const deploymentNodeVersion = deployment.nodeVersion ?? deployment.projectSettings?.nodeVersion ?? "";
    const provenanceVerified = project.id === projectId
      && project.name === "web"
      && project.rootDirectory === "apps/web"
      && isCanonicalRepository(repository)
      && deployment.id === deploymentId
      && deployment.projectId === project.id
      && deployment.readyState === "READY"
      && deployment.target === expectedTarget
      && gitSha === candidateSha
      && branch === "main";
    const inspection = {
      verified: provenanceVerified && deploymentNodeVersion === "24.x",
      projectId: project.id ?? "",
      projectName: project.name ?? "",
      rootDirectory: project.rootDirectory ?? "",
      repository,
      deploymentId: deployment.id ?? "",
      target: deployment.target ?? "",
      readyState: deployment.readyState ?? "",
      nodeVersion: deploymentNodeVersion,
      projectNodeVersion: project.nodeVersion ?? "",
      gitSha,
      branch,
      url,
      verificationMethod: "vercel-api-candidate-deployment-readonly",
    };
    return inspection.verified
      ? { valid: true, inspection }
      : { valid: false, inspection, reason: !provenanceVerified
        ? "DEPLOY_CANDIDATE_DEPLOYMENT_PROVENANCE_MISMATCH"
        : "DEPLOY_CANDIDATE_DEPLOYMENT_RUNTIME_INCOMPATIBLE" };
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function listCandidateWebFiles(repositoryRoot, candidateSha) {
  return git(repositoryRoot, ["ls-tree", "-r", "--name-only", candidateSha])
    .split(/\r?\n/)
    .filter((file) => file && isWebRelevantFile(file))
    .sort((left, right) => left.localeCompare(right, "en"));
}

export async function verifyPublicationReference({
  repositoryRoot,
  candidateSha,
  baseRef,
  publicationReference,
  deploymentReference,
  deploymentProof,
  bootstrapUnverifiedProduction = false,
  allowUnpublishedCandidate = false,
  vercelClient,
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

export function printDeployCandidateResult(result, { log = console.log, error = console.error } = {}) {
  log(`DEPLOY_CANDIDATE_SHA: ${result.candidateSha || "MISSING"}`);
  log(`DEPLOY_BASE_REF: ${result.baseRef || "MISSING"}`);
  log(`DEPLOY_BASE_SHA: ${result.baseSha || "MISSING"}`);
  log(`DEPLOY_PRODUCTION_BASE_SHA: ${result.productionBaseSha || result.baseSha || "MISSING"}`);
  log(`DEPLOY_PUBLICATION_BASE_SHA: ${result.publicationBaseSha || "MISSING"}`);
  log(`DEPLOY_CHANGED_FILES: ${result.changedFiles.length}`);
  log(`DEPLOY_WEB_CHANGED_FILES: ${result.webChangedFiles.length}`);
  log(`DEPLOY_PUBLICATION_REFERENCE: ${result.publicationReference?.sha || "MISSING"}`);
  log(`DEPLOY_WORKTREE_CLEAN: ${result.worktreeClean ? "yes" : "no"}`);
  log(`DEPLOY_SCOPE_STATUS: ${result.reason}`);
  if (!result.valid) {
    error(`CONTROL_STATUS: BLOCKED_DECISION`);
    error(`DEPLOY_SCOPE_ERROR: ${result.reason}`);
    if (result.unsupportedFiles.length > 0) error(`DEPLOY_UNSUPPORTED_FILES: ${result.unsupportedFiles.join(", ")}`);
  }
  return result.valid;
}
