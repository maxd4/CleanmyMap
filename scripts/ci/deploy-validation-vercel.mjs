import { execFileSync } from "node:child_process";
import fs from 'node:fs';
import path from 'node:path';

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const CANONICAL_REPOSITORY = 'maxd4/CleanMyMap';
const CANONICAL_REPOSITORY_LOWER = CANONICAL_REPOSITORY.toLocaleLowerCase('en-US');
const VERCEL_API_BASE = 'https://api.vercel.com';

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
    const project = await fetchVercelProject({ fetchImpl, projectId, teamId, token, cliApiRequest });
    return projectCompatibilityResult(project, projectId);
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fetchVercelProject({ fetchImpl, projectId, teamId, token, cliApiRequest }) {
  return fetchVercelJson(
    fetchImpl,
    `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${vercelQueryString(teamId)}`,
    token,
    cliApiRequest,
  );
}

function projectCompatibilityResult(project, projectId) {
  const repository = resolveVercelRepository(project, {});
  const inspection = {
    verified: project.id === projectId
      && project.name === "web"
      && project.rootDirectory === "apps/web"
      && project.nodeVersion === "24.x"
      && String(repository ?? '').toLocaleLowerCase('en-US') === CANONICAL_REPOSITORY_LOWER,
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

function projectIdentityEvidence(project, projectId, repository, { requireNodeVersion = false } = {}) {
  return {
    idMatches: project.id === projectId,
    nameMatches: project.name === "web",
    rootMatches: project.rootDirectory === "apps/web",
    repositoryMatches: String(repository ?? '').toLocaleLowerCase('en-US') === CANONICAL_REPOSITORY_LOWER,
    nodeVersionMatches: !requireNodeVersion || project.nodeVersion === "24.x",
  };
}

function productionDeploymentEvidence(deployment, proof, gitSha) {
  const expectedSha = proof.sha ?? proof.commitSha ?? proof.gitCommitSha ?? "";
  return {
    idMatches: deployment.id === proof.deploymentId,
    projectMatches: deployment.projectId === proof.projectId,
    productionTarget: deployment.target === "production",
    ready: deployment.readyState === "READY",
    commitMatches: gitSha === expectedSha,
  };
}

function productionAliasEvidence(proof, aliasNames, alias, projectId, aliasDeploymentId, aliasProjectId, aliasDeletedAt) {
  return {
    listed: aliasNames.includes(proof.productionAlias),
    identityMatches: alias?.alias === proof.productionAlias,
    deploymentMatches: aliasDeploymentId === proof.deploymentId,
    projectMatches: aliasProjectId === projectId,
    active: aliasDeletedAt === null,
  };
}

function bootstrapDeploymentEvidence(deployment, deploymentId, projectId, productionAlias, deploymentAliases) {
  return {
    idMatches: deployment.id === deploymentId,
    projectMatches: deployment.projectId === projectId,
    productionTarget: deployment.target === "production",
    ready: deployment.readyState === "READY",
    aliasAttached: deploymentAliases.includes(productionAlias),
  };
}

function candidateDeploymentEvidence(deployment, deploymentId, expectedTarget, candidateSha, branch) {
  const gitSha = deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha ?? deployment.meta?.gitCommitSha ?? "";
  return {
    idMatches: deployment.id === deploymentId,
    ready: deployment.readyState === "READY",
    targetMatches: deployment.target === expectedTarget,
    commitMatches: gitSha === candidateSha,
    mainBranch: branch === "main",
  };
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
    const records = await fetchProductionRecords({ fetchImpl, projectId, proof, teamId, token, cliApiRequest });
    return productionResult(records, proof, projectId);
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fetchProductionRecords({ fetchImpl, projectId, proof, teamId, token, cliApiRequest }) {
  const query = vercelQueryString(teamId);
  const [project, deployment, aliases, alias] = await Promise.all([
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${query}`, token, cliApiRequest),
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v13/deployments/${encodeURIComponent(proof.deploymentId)}${query}`, token, cliApiRequest),
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v2/deployments/${encodeURIComponent(proof.deploymentId)}/aliases${query}`, token, cliApiRequest),
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v4/aliases/${encodeURIComponent(proof.productionAlias)}${query}`, token, cliApiRequest),
  ]);
  return { project, deployment, aliases, alias };
}

function productionResult({ project, deployment, aliases, alias }, proof, projectId) {
  const repository = resolveVercelRepository(project, deployment);
  const meta = deployment.meta ?? {};
  const verifiedCliProvenance = hasVerifiedCliProvenance(meta, proof);
  const gitSha = deployment.gitSource?.sha ?? meta.githubCommitSha ?? meta.gitCommitSha
    ?? (verifiedCliProvenance ? meta.cleanmymapGitSha : "");
  const aliasNames = normalizeAliasNames(aliases);
  const aliasDeploymentId = alias?.deploymentId ?? alias?.deployment?.id ?? "";
  const aliasProjectId = alias?.projectId ?? "";
  const aliasDeletedAt = alias?.deletedAt ?? null;
  const identityEvidence = projectIdentityEvidence(project, projectId, repository);
  const deploymentEvidence = productionDeploymentEvidence(deployment, proof, gitSha);
  const aliasEvidence = productionAliasEvidence(proof, aliasNames, alias, project.id, aliasDeploymentId, aliasProjectId, aliasDeletedAt);
  const inspection = productionInspection({ project, deployment, proof, repository, gitSha, aliasNames, alias, aliasDeploymentId, aliasProjectId, aliasDeletedAt, verifiedCliProvenance, meta, identityEvidence, deploymentEvidence, aliasEvidence });
  return inspection.verified
    ? { valid: true, inspection }
    : { valid: false, inspection, reason: "DEPLOY_VERCEL_PROVENANCE_MISMATCH" };
}

function hasVerifiedCliProvenance(meta, proof) {
  const expectedSha = proof.sha ?? proof.commitSha ?? proof.gitCommitSha ?? "";
  return meta.cleanmymapProvenanceVersion === "1"
    && meta.cleanmymapGitSha === expectedSha
    && meta.cleanmymapTreeSha === proof.treeSha
    && meta.cleanmymapValidationFingerprint === proof.validationFingerprint
    && /^[0-9a-f]{40}$/i.test(meta.cleanmymapTreeSha ?? "")
    && /^[0-9a-f]{64}$/i.test(meta.cleanmymapValidationFingerprint ?? "");
}

function normalizeAliasNames(aliases) {
  const values = Array.isArray(aliases) ? aliases : aliases.aliases ?? [];
  return values.map((entry) => typeof entry === "string" ? entry : entry?.alias).filter(Boolean);
}

function productionInspection(context) {
  const { project, deployment, proof, repository, gitSha, aliasNames, alias, aliasDeploymentId, aliasProjectId, aliasDeletedAt, verifiedCliProvenance, meta, identityEvidence, deploymentEvidence, aliasEvidence } = context;
  return {
    verified: proof.projectId === project.id
      && Object.values(identityEvidence).every(Boolean)
      && Object.values(deploymentEvidence).every(Boolean)
      && Object.values(aliasEvidence).every(Boolean),
    ...projectInspectionFields(project, repository),
    ...deploymentInspectionFields(deployment, gitSha),
    gitTreeSha: verifiedCliProvenance ? meta.cleanmymapTreeSha : "",
    validationFingerprint: verifiedCliProvenance ? meta.cleanmymapValidationFingerprint : "",
    productionAlias: proof.productionAlias, aliases: aliasNames, alias: alias?.alias ?? "",
    aliasDeploymentId, aliasProjectId, aliasDeletedAt, verificationMethod: "vercel-api-readonly",
  };
}

function projectInspectionFields(project, repository) {
  return { projectId: project.id ?? "", projectName: project.name ?? "", rootDirectory: project.rootDirectory ?? "", repository };
}

function deploymentInspectionFields(deployment, gitSha) {
  return {
    deploymentId: deployment.id ?? deployment.uid ?? "", deploymentProjectId: deployment.projectId ?? "",
    target: deployment.target ?? "", readyState: deployment.readyState ?? "", gitSha,
  };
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
    const records = await fetchBootstrapRecords({ fetchImpl, projectId, teamId, productionAlias, token, cliApiRequest });
    if (!records.deploymentId) return { valid: false, reason: "DEPLOY_BOOTSTRAP_PRODUCTION_ALIAS_UNRESOLVED" };
    return bootstrapResult(records, projectId, productionAlias);
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fetchBootstrapRecords({ fetchImpl, projectId, teamId, productionAlias, token, cliApiRequest }) {
  const query = vercelQueryString(teamId);
  const project = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${query}`, token, cliApiRequest);
  const alias = await fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v4/aliases/${encodeURIComponent(productionAlias)}${query}`, token, cliApiRequest);
  const deploymentId = alias?.deploymentId ?? alias?.deployment?.id ?? "";
  if (!deploymentId) return { project, alias, deploymentId };
  const [deployment, aliases] = await Promise.all([
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v13/deployments/${encodeURIComponent(deploymentId)}${query}`, token, cliApiRequest),
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v2/deployments/${encodeURIComponent(deploymentId)}/aliases${query}`, token, cliApiRequest),
  ]);
  return { project, alias, deploymentId, deployment, aliases };
}

function bootstrapResult({ project, alias, deploymentId, deployment, aliases }, projectId, productionAlias) {
  const repository = resolveVercelRepository(project, deployment);
  const deploymentAliases = normalizeAliasNames(aliases);
  const gitSha = deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha ?? deployment.meta?.gitCommitSha
    ?? deployment.meta?.cleanmymapGitSha ?? "";
  const identityEvidence = projectIdentityEvidence(project, projectId, repository, { requireNodeVersion: true });
  const deploymentEvidence = bootstrapDeploymentEvidence(deployment, deploymentId, project.id, productionAlias, deploymentAliases);
  const inspection = bootstrapInspection({ project, alias, deploymentId, deployment, productionAlias, deploymentAliases, repository, gitSha, identityEvidence, deploymentEvidence });
  if (!inspection.verified) return { valid: false, inspection, reason: "DEPLOY_BOOTSTRAP_PRODUCTION_INSPECTION_MISMATCH" };
  return {
    valid: true,
    reference: {
      mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION", provider: "vercel", projectName: "web", rootDirectory: "apps/web",
      projectId, deploymentId, productionAlias, verified: true, verificationMethod: inspection.verificationMethod,
      vercelInspection: inspection,
    },
    inspection,
  };
}

function bootstrapInspection(context) {
  const { project, alias, deploymentId, deployment, productionAlias, deploymentAliases, repository, gitSha, identityEvidence, deploymentEvidence } = context;
  return {
    verified: Object.values(identityEvidence).every(Boolean)
      && alias.alias === productionAlias
      && (alias.projectId ?? project.id) === project.id
      && (alias.deletedAt ?? null) === null
      && Object.values(deploymentEvidence).every(Boolean),
    ...projectInspectionFields(project, repository),
    ...deploymentInspectionFields(deployment, gitSha),
    nodeVersion: project.nodeVersion ?? "", productionAlias, aliases: deploymentAliases,
    alias: alias.alias ?? "", aliasDeploymentId: deploymentId,
    aliasProjectId: alias.projectId ?? project.id ?? "", aliasDeletedAt: alias.deletedAt ?? null,
    verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
  };
}

export async function inspectVercelCandidateDeployment({
  repositoryRoot,
  deploymentId,
  candidateSha,
  expectedTarget = "production",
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
    const records = await fetchCandidateRecords({ fetchImpl, projectId, deploymentId, teamId, token, cliApiRequest });
    return candidateResult(records.project, records.deployment, { deploymentId, expectedTarget, candidateSha, projectId });
  } catch (error) {
    return {
      valid: false,
      reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fetchCandidateRecords({ fetchImpl, projectId, deploymentId, teamId, token, cliApiRequest }) {
  const query = vercelQueryString(teamId);
  const [project, deployment] = await Promise.all([
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(projectId)}${query}`, token, cliApiRequest),
    fetchVercelJson(fetchImpl, `${VERCEL_API_BASE}/v13/deployments/${encodeURIComponent(deploymentId)}${query}`, token, cliApiRequest),
  ]);
  return { project, deployment };
}

function candidateResult(project, deployment, { deploymentId, expectedTarget, candidateSha, projectId }) {
  const repository = resolveVercelRepository(project, deployment);
  const meta = deployment.meta ?? {};
  const gitSha = deployment.gitSource?.sha ?? meta.githubCommitSha ?? meta.gitCommitSha ?? "";
  const branch = deployment.gitSource?.ref ?? meta.githubCommitRef ?? "";
  const url = deployment.url ? `https://${deployment.url}` : "";
  // Vercel snapshots projectSettings on the deployment. Its explicit
  // nodeVersion overrides that snapshot; the live project setting may have
  // changed since this deployment was built and is reported separately.
  const deploymentNodeVersion = deployment.nodeVersion ?? deployment.projectSettings?.nodeVersion ?? "";
  const identityEvidence = projectIdentityEvidence(project, projectId, repository);
  const deploymentEvidence = candidateDeploymentEvidence(deployment, deploymentId, expectedTarget, candidateSha, branch);
  const provenanceVerified = Object.values(identityEvidence).every(Boolean)
    && deployment.projectId === project.id
    && Object.values(deploymentEvidence).every(Boolean);
  const inspection = candidateInspection({ project, deployment, repository, provenanceVerified, deploymentNodeVersion, gitSha, branch, url });
  if (inspection.verified) return { valid: true, inspection };
  const reason = provenanceVerified
    ? "DEPLOY_CANDIDATE_DEPLOYMENT_RUNTIME_INCOMPATIBLE"
    : "DEPLOY_CANDIDATE_DEPLOYMENT_PROVENANCE_MISMATCH";
  return { valid: false, inspection, reason };
}

function candidateInspection({ project, deployment, repository, provenanceVerified, deploymentNodeVersion, gitSha, branch, url }) {
  return {
    verified: provenanceVerified && deploymentNodeVersion === "24.x",
    ...projectInspectionFields(project, repository),
    deploymentId: deployment.id ?? "", target: deployment.target ?? "", readyState: deployment.readyState ?? "",
    nodeVersion: deploymentNodeVersion, projectNodeVersion: project.nodeVersion ?? "", gitSha, branch, url,
    verificationMethod: "vercel-api-candidate-deployment-readonly",
  };
}
