import assert from "node:assert/strict";
import {
  execFileSync,
} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  removePathWithRetry,
} from "./validation-evidence.mjs";
import {
  inspectVercelCandidateDeployment,
  inspectVercelProjectCompatibility,
  inspectVercelProduction,
  inspectVercelProductionBootstrap,
  resolveDeployCandidate as resolveDeployCandidateRaw,
} from "./deploy-validation.mjs";

function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function makeRepository(marker = "baseline") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-deploy-validation-"));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.email", "validation@cleanmymap.local"]);
  git(root, ["config", "user.name", "CleanMyMap validation"]);
  git(root, ["remote", "add", "origin", "https://github.com/maxd4/CleanmyMap.git"]);
  fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), `${marker}\n`);
  git(root, ["add", "--", "."]);
  git(root, ["commit", "--quiet", "-m", "baseline"]);
  git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  return root;
}

function proof(sha, overrides = {}) {
  return {
    version: 1,
    commitSha: sha,
    provider: "vercel",
    projectName: "web",
    rootDirectory: "apps/web",
    target: "production",
    projectId: "prj_test",
    deploymentId: "dpl_test",
    productionAlias: "cleanmymap.fr",
    verified: true,
    verificationMethod: "vercel-inspection",
    ...overrides,
  };
}

const authenticatedVercelClient = async ({ proof: reference, bootstrap = false }) => bootstrap ? ({
  valid: true,
  reference: {
    mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
    provider: "vercel",
    projectName: "web",
    rootDirectory: "apps/web",
    projectId: "prj_test",
    deploymentId: "dpl_test",
    productionAlias: "cleanmymap.fr",
    verified: true,
    verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
    vercelInspection: {
      verified: true, projectId: "prj_test", projectName: "web", rootDirectory: "apps/web",
      repository: "maxd4/CleanMyMap", deploymentId: "dpl_test", target: "production", readyState: "READY",
      gitSha: "a".repeat(40), productionAlias: "cleanmymap.fr", alias: "cleanmymap.fr",
    },
  },
  inspection: { verified: true, deploymentId: "dpl_test", alias: "cleanmymap.fr", gitSha: "a".repeat(40) },
}) : ({
  valid: true,
  inspection: {
    verified: true,
    projectId: reference.projectId,
    projectName: "web",
    rootDirectory: "apps/web",
    repository: "maxd4/CleanmyMap",
    deploymentId: reference.deploymentId,
    deploymentProjectId: reference.projectId,
    target: "production",
    readyState: "READY",
    gitSha: reference.sha,
    productionAlias: reference.productionAlias,
    alias: reference.productionAlias,
    aliasDeploymentId: reference.deploymentId,
    aliasProjectId: reference.projectId,
    aliasDeletedAt: null,
    verificationMethod: "vercel-api-readonly",
  },
});
function jsonResponse(payload) {
  return { ok: true, json: async () => payload };
}

function makeVercelFetch(sha, overrides = {}) {
  const project = {
    id: "prj_test",
    name: "web",
    rootDirectory: "apps/web",
    nodeVersion: "24.x",
    link: { org: "maxd4", repo: "CleanmyMap" },
    ...overrides.project,
  };
  const deployment = {
    id: "dpl_test",
    projectId: "prj_test",
    target: "production",
    readyState: "READY",
    projectSettings: { nodeVersion: "24.x" },
    gitSource: { sha },
    ...overrides.deployment,
  };
  const alias = {
    alias: "cleanmymap.fr",
    deploymentId: "dpl_test",
    projectId: "prj_test",
    deletedAt: null,
    ...overrides.alias,
  };
  return async (url) => {
    if (url.includes("/v9/projects/")) return jsonResponse(project);
    if (url.includes("/v13/deployments/")) return jsonResponse(deployment);
    if (url.includes("/v4/aliases/")) return overrides.aliasResponse ?? jsonResponse(alias);
    if (url.includes("/v2/deployments/") && url.includes("/aliases")) return jsonResponse({ aliases: [{ alias: "cleanmymap.fr" }] });
    throw new Error(`Unexpected Vercel URL: ${url}`);
  };
}

async function resolveDeployCandidate(options) {
  return resolveDeployCandidateRaw({ vercelClient: authenticatedVercelClient, ...options });
}

function commitWebChange(root, file = "page.tsx", contents = "export default function Page() {}\n") {
  fs.writeFileSync(path.join(root, "apps", "web", "src", file), contents);
  git(root, ["add", "--", "."]);
  git(root, ["commit", "--quiet", "-m", "web change"]);
}

function commitManifest(root, manifest) {
  fs.writeFileSync(path.join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  git(root, ["add", "--", "package.json"]);
  git(root, ["commit", "--quiet", "-m", "manifest change"]);
}

export {
  assert,
  commitManifest,
  commitWebChange,
  execFileSync,
  fs,
  git,
  inspectVercelCandidateDeployment,
  inspectVercelProduction,
  inspectVercelProductionBootstrap,
  inspectVercelProjectCompatibility,
  makeRepository,
  makeVercelFetch,
  path,
  proof,
  removePathWithRetry,
  resolveDeployCandidate,
  resolveDeployCandidateRaw,
};
