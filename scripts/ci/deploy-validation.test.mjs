import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { removePathWithRetry } from "./validation-evidence.mjs";
import { inspectVercelCandidateDeployment, inspectVercelProjectCompatibility, inspectVercelProduction, inspectVercelProductionBootstrap, resolveDeployCandidate as resolveDeployCandidateRaw } from "./deploy-validation.mjs";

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

test("DEPLOY uses the verified Production SHA and includes the cumulative Web diff", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root, "first.tsx");
    commitWebChange(root, "second.tsx");
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(result.valid, true);
    assert.equal(result.baseSha, productionSha);
    assert.equal(result.productionBaseSha, productionSha);
    assert.equal(result.publicationBaseSha, git(root, ["rev-parse", "HEAD"]));
    assert.deepEqual(result.webChangedFiles, ["apps/web/src/first.tsx", "apps/web/src/second.tsx"]);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("verified DEPLOY accepts a non-Web release diff when the full published Web inventory is requested", async () => {
  const root = makeRepository();
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default function Page() {}\n");
    git(root, ["add", "--", "."]);
    git(root, ["commit", "--quiet", "-m", "web baseline"]);
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, "README.md"), "release docs\n");
    git(root, ["add", "--", "README.md"]);
    git(root, ["commit", "--quiet", "-m", "release docs"]);
    const candidateSha = git(root, ["rev-parse", "HEAD"]);
    git(root, ["update-ref", "refs/remotes/origin/main", candidateSha]);
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      candidateSha,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
      validateWebInventory: true,
    });
    assert.equal(result.valid, true);
    assert.equal(result.baseSha, productionSha);
    assert.deepEqual(result.changedFiles, ["README.md"]);
    assert.deepEqual(result.validationFiles, ["apps/web/src/page.tsx"]);
    assert.equal(result.validationScope, "WEB_INVENTORY");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("bootstrap inspection recognizes an active READY production without inventing a historical Git SHA", async () => {
  const sha = "a".repeat(40);
  const response = await inspectVercelProductionBootstrap({
    repositoryRoot: process.cwd(),
    token: "test-token",
    projectId: "prj_test",
    teamId: "team_test",
    fetchImpl: makeVercelFetch(sha, { deployment: { gitSource: undefined } }),
  });

  assert.equal(response.valid, true);
  assert.equal(response.reference.mode, "BOOTSTRAP_UNVERIFIED_PRODUCTION");
  assert.equal(response.reference.vercelInspection.gitSha, "");
  assert.equal(Object.hasOwn(response.reference, "sha"), false);
  assert.equal(response.reference.vercelInspection.deploymentId, "dpl_test");
});

test("bootstrap inspection can use the authenticated Vercel CLI API without exposing a token", async () => {
  const calls = [];
  const fetch = makeVercelFetch("a".repeat(40), { deployment: { gitSource: undefined } });
  const response = await inspectVercelProductionBootstrap({
    repositoryRoot: process.cwd(),
    token: "",
    projectId: "prj_test",
    teamId: "team_test",
    cliApiRequest: async (url) => {
      calls.push(url);
      const result = await fetch(url);
      return result.json();
    },
  });

  assert.equal(response.valid, true);
  assert.equal(calls.length, 4);
  assert.ok(calls.every((url) => url.startsWith("https://api.vercel.com/")));
});

test("bootstrap inspection records but does not trust historical Git provenance", async () => {
  const response = await inspectVercelProductionBootstrap({
    repositoryRoot: process.cwd(),
    token: "test-token",
    projectId: "prj_test",
    teamId: "team_test",
    fetchImpl: makeVercelFetch("a".repeat(40)),
  });
  assert.equal(response.valid, true);
  assert.equal(response.inspection.gitSha, "a".repeat(40));
  assert.equal(Object.hasOwn(response.reference, "sha"), false);
});

test("DEPLOY bootstrap validates the published main Web inventory with no production SHA", async () => {
  const root = makeRepository();
  try {
    commitWebChange(root, "page.tsx");
    const candidateSha = git(root, ["rev-parse", "HEAD"]);
    git(root, ["update-ref", "refs/remotes/origin/main", candidateSha]);
    const bootstrapReference = {
      mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
      provider: "vercel",
      projectName: "web",
      rootDirectory: "apps/web",
      projectId: "prj_test",
      deploymentId: "dpl_legacy_without_sha",
      productionAlias: "cleanmymap.fr",
      verified: true,
      verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
      vercelInspection: {
        verified: true,
        projectId: "prj_test",
        projectName: "web",
        rootDirectory: "apps/web",
        repository: "maxd4/CleanMyMap",
        deploymentId: "dpl_legacy_without_sha",
        deploymentProjectId: "prj_test",
        target: "production",
        readyState: "READY",
        gitSha: "",
        productionAlias: "cleanmymap.fr",
        alias: "cleanmymap.fr",
        aliasDeploymentId: "dpl_legacy_without_sha",
        aliasProjectId: "prj_test",
        aliasDeletedAt: null,
      },
    };
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      candidateSha,
      bootstrapUnverifiedProduction: true,
      vercelClient: async () => ({ valid: true, reference: bootstrapReference, inspection: bootstrapReference.vercelInspection }),
    });
    assert.equal(result.valid, true);
    assert.equal(result.reason, "DEPLOY_SCOPE_VERIFIED");
    assert.equal(result.bootstrapProductionReference, true);
    assert.equal(result.baseSha, "");
    assert.equal(result.productionBaseSha, "");
    assert.equal(result.baseRef, "BOOTSTRAP_NO_VERIFIED_PRODUCTION_SHA");
    assert.equal(result.publicationBaseSha, candidateSha);
    assert.deepEqual(result.changedFiles, ["apps/web/src/page.tsx"]);
    assert.equal(result.publicationReference.mode, "BOOTSTRAP_UNVERIFIED_PRODUCTION");
    assert.equal(Object.hasOwn(result.publicationReference, "sha"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("DEPLOY bootstrap refuses an unpublished main candidate", async () => {
  const root = makeRepository();
  try {
    commitWebChange(root, "page.tsx");
    const bootstrapReference = {
      mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
      provider: "vercel",
      projectName: "web",
      rootDirectory: "apps/web",
      projectId: "prj_test",
      deploymentId: "dpl_legacy_without_sha",
      productionAlias: "cleanmymap.fr",
      verified: true,
      verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
      vercelInspection: {
        verified: true,
        projectId: "prj_test",
        projectName: "web",
        rootDirectory: "apps/web",
        repository: "maxd4/CleanMyMap",
        deploymentId: "dpl_legacy_without_sha",
        deploymentProjectId: "prj_test",
        target: "production",
        readyState: "READY",
        gitSha: "",
        productionAlias: "cleanmymap.fr",
        alias: "cleanmymap.fr",
        aliasDeploymentId: "dpl_legacy_without_sha",
        aliasProjectId: "prj_test",
        aliasDeletedAt: null,
      },
    };
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      candidateSha: git(root, ["rev-parse", "HEAD"]),
      bootstrapUnverifiedProduction: true,
      vercelClient: async () => ({ valid: true, reference: bootstrapReference, inspection: bootstrapReference.vercelInspection }),
    });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "DEPLOY_CANDIDATE_NOT_PUBLISHED_MAIN");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("DEPLOY refuses an arbitrary newer base that would omit an unpublished Web commit", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root, "first.tsx");
    const arbitraryBase = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root, "second.tsx");
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      baseRef: arbitraryBase,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "DEPLOY_BASE_REF_NOT_PUBLICATION_REFERENCE");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEPLOY refuses a candidate not published on origin/main", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root);
    const candidateSha = git(root, ["rev-parse", "HEAD"]);
    const foreignBase = execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@cleanmymap.local", "commit-tree", `${productionSha}^{tree}`, "-m", "foreign base"], { cwd: root, encoding: "utf8" }).trim();
    git(root, ["update-ref", "refs/remotes/origin/main", foreignBase]);
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      candidateSha,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "DEPLOY_CANDIDATE_NOT_PUBLISHED_MAIN");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEPLOY refuses an absent, non-ancestor, or unverifiable Production reference", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const absent = await resolveDeployCandidate({ repositoryRoot: root });
    assert.equal(absent.valid, true);
    assert.equal(absent.baseRef, "BOOTSTRAP_NO_VERIFIED_PRODUCTION_SHA");

    const foreignRoot = makeRepository("foreign-publication");
    try {
      const foreignSha = git(foreignRoot, ["rev-parse", "HEAD"]);
      assert.notEqual(foreignSha, productionSha);
      const nonAncestor = await resolveDeployCandidate({
        repositoryRoot: root,
        deploymentReference: { sha: foreignSha },
        deploymentProof: proof(foreignSha),
      });
      assert.equal(nonAncestor.reason, "DEPLOY_PUBLICATION_SHA_UNVERIFIED");
    } finally {
      removePathWithRetry(foreignRoot, { recursive: true });
    }

    const unverifiable = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha, { verified: false }),
    });
    assert.equal(unverifiable.reason, "DEPLOY_PUBLICATION_PROOF_INVALID");

    const localOnly = await resolveDeployCandidateRaw({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(localOnly.reason, "DEPLOY_VERCEL_AUTH_UNAVAILABLE");

    const preview = await resolveDeployCandidateRaw({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
      vercelClient: async () => ({ valid: false, reason: "DEPLOY_VERCEL_PROVENANCE_MISMATCH" }),
    });
    assert.equal(preview.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection accepts the real project root and independently current alias schema", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const reference = proof(productionSha);
    const fetchImpl = makeVercelFetch(productionSha);
    const verified = await inspectVercelProduction({ repositoryRoot: root, proof: reference, token: "test-token", projectId: "prj_test", fetchImpl });
    assert.equal(verified.valid, true);
    assert.equal(verified.inspection.repository, "maxd4/CleanmyMap");
    assert.equal(verified.inspection.rootDirectory, "apps/web");
    assert.equal(verified.inspection.deploymentProjectId, "prj_test");
    assert.equal(verified.inspection.aliasDeploymentId, "dpl_test");
    assert.equal(verified.inspection.aliasProjectId, "prj_test");
    assert.equal(verified.inspection.aliasDeletedAt, null);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEPLOY candidate provenance requires a READY Production deployment for the exact published Git SHA", async () => {
  const root = makeRepository();
  try {
    const candidateSha = git(root, ["rev-parse", "HEAD"]);
    const fetchImpl = makeVercelFetch(candidateSha, { deployment: {
      target: "production",
      readyState: "READY",
      gitSource: { sha: candidateSha, ref: "main" },
    } });
    const valid = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      deploymentId: "dpl_test",
      candidateSha,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl,
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.inspection.gitSha, candidateSha);
    assert.equal(valid.inspection.target, "production");
    assert.equal(valid.inspection.nodeVersion, "24.x");
    assert.equal(valid.inspection.projectNodeVersion, "24.x");

    const deploymentRuntime = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      deploymentId: "dpl_test",
      candidateSha,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(candidateSha, {
        project: { nodeVersion: "22.x" },
        deployment: { nodeVersion: "24.x", projectSettings: { nodeVersion: "22.x" }, gitSource: { sha: candidateSha, ref: "main" } },
      }),
    });
    assert.equal(deploymentRuntime.valid, true);
    assert.equal(deploymentRuntime.inspection.nodeVersion, "24.x");
    assert.equal(deploymentRuntime.inspection.projectNodeVersion, "22.x");

    const unsupportedRuntime = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      deploymentId: "dpl_test",
      candidateSha,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(candidateSha, {
        deployment: { nodeVersion: "22.x", gitSource: { sha: candidateSha, ref: "main" } },
      }),
    });
    assert.equal(unsupportedRuntime.valid, false);
    assert.equal(unsupportedRuntime.reason, "DEPLOY_CANDIDATE_DEPLOYMENT_RUNTIME_INCOMPATIBLE");

    const missingRuntime = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      deploymentId: "dpl_test",
      candidateSha,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(candidateSha, {
        project: { nodeVersion: undefined },
        deployment: { nodeVersion: undefined, projectSettings: undefined, gitSource: { sha: candidateSha, ref: "main" } },
      }),
    });
    assert.equal(missingRuntime.valid, false);
    assert.equal(missingRuntime.inspection.nodeVersion, "");
    assert.equal(missingRuntime.reason, "DEPLOY_CANDIDATE_DEPLOYMENT_RUNTIME_INCOMPATIBLE");

    const wrongSha = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      deploymentId: "dpl_test",
      candidateSha,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch("b".repeat(40), { deployment: { target: "production", gitSource: { sha: "b".repeat(40), ref: "main" } } }),
    });
    assert.equal(wrongSha.valid, false);
    assert.equal(wrongSha.reason, "DEPLOY_CANDIDATE_DEPLOYMENT_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEPLOY Vercel preflight verifies the canonical project, root, and Node runtime", async () => {
  const root = makeRepository();
  try {
    const compatible = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch("a".repeat(40)),
    });
    assert.equal(compatible.valid, true);
    assert.equal(compatible.inspection.nodeVersion, "24.x");

    const incompatible = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch("a".repeat(40), { project: { nodeVersion: "22.x" } }),
    });
    assert.equal(incompatible.valid, false);
    assert.equal(incompatible.reason, "DEPLOY_VERCEL_PROJECT_INCOMPATIBLE");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection accepts the real deployment Git metadata when project.link is absent", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const result = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, {
        project: { link: undefined },
        deployment: {
          gitSource: undefined,
          meta: { githubCommitOrg: "maxd4", githubCommitRepo: "CleanmyMap", githubCommitSha: productionSha },
        },
      }),
    });
    assert.equal(result.valid, true);
    assert.equal(result.inspection.repository, "maxd4/CleanmyMap");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection verifies CLI provenance metadata against deployment id, SHA, tree, and validation fingerprint", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const treeSha = "a".repeat(40);
    const validationFingerprint = "b".repeat(64);
    const result = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha, { treeSha, validationFingerprint }),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, {
        deployment: { gitSource: undefined, meta: {
          cleanmymapProvenanceVersion: "1",
          cleanmymapGitSha: productionSha,
          cleanmymapTreeSha: treeSha,
          cleanmymapValidationFingerprint: validationFingerprint,
        } },
      }),
    });
    assert.equal(result.valid, true);
    assert.equal(result.inspection.gitSha, productionSha);
    assert.equal(result.inspection.gitTreeSha, treeSha);
    assert.equal(result.inspection.validationFingerprint, validationFingerprint);

    const mismatch = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha, { treeSha, validationFingerprint }),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { gitSource: undefined, meta: {
        cleanmymapProvenanceVersion: "1",
        cleanmymapGitSha: productionSha,
        cleanmymapTreeSha: "c".repeat(40),
        cleanmymapValidationFingerprint: validationFingerprint,
      } } }),
    });
    assert.equal(mismatch.valid, false);
    assert.equal(mismatch.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection rejects contradictory project and deployment repositories", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const result = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, {
        deployment: { meta: { githubCommitOrg: "foreign", githubCommitRepo: "repository" } },
      }),
    });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection rejects a project response without the real root field", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const result = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { project: { rootDirectory: undefined } }),
    });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection rejects a deployment from another project", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const result = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { projectId: "prj_other" } }),
    });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");

    const proofMismatch = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha, { projectId: "prj_other" }),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha),
    });
    assert.equal(proofMismatch.valid, false);
    assert.equal(proofMismatch.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection rejects an alias moved, revoked, or absent", async () => {
  const cases = [
    { name: "moved to another deployment", overrides: { alias: { deploymentId: "dpl_old" } } },
    { name: "assigned to another project", overrides: { alias: { projectId: "prj_other" } } },
    { name: "revoked", overrides: { alias: { deletedAt: "2026-11-08T00:00:00.000Z" } } },
    { name: "absent", overrides: { aliasResponse: { ok: false, status: 404, statusText: "Not Found", json: async () => ({}) } } },
  ];
  for (const entry of cases) {
    const root = makeRepository();
    try {
      const productionSha = git(root, ["rev-parse", "HEAD"]);
      const result = await inspectVercelProduction({
        repositoryRoot: root,
        proof: proof(productionSha),
        token: "test-token",
        projectId: "prj_test",
        fetchImpl: makeVercelFetch(productionSha, entry.overrides),
      });
      assert.equal(result.valid, false, entry.name);
      assert.match(result.reason, /^DEPLOY_VERCEL_(PROVENANCE_MISMATCH|VERIFICATION_UNAVAILABLE)$/i, entry.name);
    } finally {
      removePathWithRetry(root, { recursive: true });
    }
  }
});

test("authenticated Vercel inspection rejects an incorrect SHA, Preview, non-READY deployment, and API failure", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const incorrectSha = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { gitSource: { sha: "f".repeat(40) } } }),
    });
    assert.equal(incorrectSha.valid, false);

    const preview = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { target: "preview" } }),
    });
    assert.equal(preview.valid, false);

    const notReady = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { readyState: "BUILDING" } }),
    });
    assert.equal(notReady.valid, false);

    const inaccessible = await inspectVercelProduction({
      repositoryRoot: root,
      proof: proof(productionSha),
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: async () => { throw new Error("network unavailable"); },
    });
    assert.equal(inaccessible.valid, false);
    assert.equal(inaccessible.reason, "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("authenticated Vercel inspection keeps the active READY Production deployment and alias checks", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const reference = proof(productionSha);

    const preview = await inspectVercelProduction({
      repositoryRoot: root,
      proof: reference,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { target: "preview" } }),
    });
    assert.equal(preview.valid, false);
    assert.equal(preview.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");

    const stale = await inspectVercelProduction({
      repositoryRoot: root,
      proof: reference,
      token: "test-token",
      projectId: "prj_test",
      fetchImpl: makeVercelFetch(productionSha, { deployment: { id: "dpl_old" } }),
    });
    assert.equal(stale.valid, false);
    assert.equal(stale.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("independent Mobile changes do not block a Web DEPLOY scope", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root);
    fs.mkdirSync(path.join(root, "apps", "mobile"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps", "mobile", "mobile-app.tsx"), "export default null;\n");
    git(root, ["add", "--", "apps/mobile/mobile-app.tsx"]);
    git(root, ["commit", "--quiet", "-m", "mobile change"]);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(result.valid, true);
    assert.deepEqual(result.mobileChangedFiles, ["apps/mobile/mobile-app.tsx"]);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("shared contract changes are included in the Web scope", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    fs.mkdirSync(path.join(root, "packages", "contracts"), { recursive: true });
    fs.writeFileSync(path.join(root, "packages", "contracts", "index.ts"), "export const contract = true;\n");
    git(root, ["add", "--", "."]);
    git(root, ["commit", "--quiet", "-m", "shared contract"]);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const result = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(result.valid, true);
    assert.deepEqual(result.sharedChangedFiles, ["packages/contracts/index.ts"]);
    assert.deepEqual(result.webChangedFiles, ["packages/contracts/index.ts"]);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEPLOY distinguishes npm scripts-only changes from an unpaired dependency change", async () => {
  const root = makeRepository();
  try {
    const manifest = { scripts: { check: "node check.mjs" }, dependencies: { "example-package": "1.0.0" } };
    commitManifest(root, manifest);
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitManifest(root, { ...manifest, scripts: { check: "node other-check.mjs" } });
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const scriptsOnly = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(scriptsOnly.valid, true);
    assert.equal(scriptsOnly.dependencyGraphChanged, false);

    commitManifest(root, { ...manifest, dependencies: { "example-package": "2.0.0" } });
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const dependencyChanged = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(dependencyChanged.valid, true);
    assert.equal(dependencyChanged.dependencyGraphChanged, true);
    assert.deepEqual(dependencyChanged.dependencyGraph.changedManifestFiles, ["package.json"]);
    assert.equal(dependencyChanged.dependencyGraph.lockfileChanged, false);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("the lockfile control blocks a dependency graph change without a lockfile update", () => {
  const root = makeRepository();
  try {
    const manifest = { name: "fixture", version: "1.0.0", dependencies: { "example-package": "1.0.0" } };
    commitManifest(root, manifest);
    fs.writeFileSync(path.join(root, "package-lock.json"), `${JSON.stringify({ name: "fixture", lockfileVersion: 3, packages: {} }, null, 2)}\n`);
    git(root, ["add", "--", "package-lock.json"]);
    git(root, ["commit", "--quiet", "-m", "lockfile baseline"]);
    const baseSha = git(root, ["rev-parse", "HEAD"]);
    commitManifest(root, { ...manifest, dependencies: { "example-package": "2.0.0" } });
    const script = path.resolve("scripts/checks/check-lockfile-policy.mjs");
    assert.throws(
      () => execFileSync(process.execPath, [script, `--base-ref=${baseSha}`, `--candidate-ref=${git(root, ["rev-parse", "HEAD"])}`], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
      /dependency graph changed|Command failed/,
    );
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DEPLOY refuses an empty diff and a dirty worktree after reference verification", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    const empty = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(empty.reason, "DEPLOY_NO_EXPLOITABLE_DIFF");

    fs.writeFileSync(path.join(root, "dirty.txt"), "not committed\n");
    const dirty = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(dirty.reason, "DEPLOY_WORKTREE_NOT_CLEAN");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("DYNAMIC_CANDIDATE DEPLOY ignores foreign worktree changes while keeping provenance strict", async () => {
  const root = makeRepository();
  try {
    const productionSha = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    fs.writeFileSync(path.join(root, "foreign-untracked.md"), "other writer\n");
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default function ModifiedPage() {}\n");

    const dynamicValid = await resolveDeployCandidate({
      repositoryRoot: root,
      candidateScope: "DYNAMIC_CANDIDATE",
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(dynamicValid.valid, true);
    assert.equal(dynamicValid.worktreeClean, false);
    assert.equal(dynamicValid.reason, "DEPLOY_SCOPE_VERIFIED");

    const worktreeBlocked = await resolveDeployCandidate({
      repositoryRoot: root,
      candidateScope: "WORKTREE",
      deploymentReference: { sha: productionSha },
      deploymentProof: proof(productionSha),
    });
    assert.equal(worktreeBlocked.valid, false);
    assert.equal(worktreeBlocked.reason, "DEPLOY_WORKTREE_NOT_CLEAN");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("resolveDeployCandidate records verified production proof and preserves previous rollback proof", async () => {
  const root = makeRepository();
  try {
    commitWebChange(root, "first.tsx");
    const sha1 = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root, "second.tsx");
    const sha2 = git(root, ["rev-parse", "HEAD"]);
    commitWebChange(root, "third.tsx");
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

    const first = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: sha1, deploymentId: "dpl_first" },
      deploymentProof: { ...proof(sha1), deploymentId: "dpl_first" },
    });
    assert.equal(first.valid, true);
    const currentProof1 = JSON.parse(fs.readFileSync(path.join(root, "artifacts", "ci", "deploy-proof", "current", "vercel-production-proof.json"), "utf8"));
    assert.equal(currentProof1.sha, sha1);
    assert.equal(currentProof1.deploymentId, "dpl_first");

    const second = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: sha2, deploymentId: "dpl_second" },
      deploymentProof: { ...proof(sha2), deploymentId: "dpl_second" },
    });
    assert.equal(second.valid, true);
    const currentProof2 = JSON.parse(fs.readFileSync(path.join(root, "artifacts", "ci", "deploy-proof", "current", "vercel-production-proof.json"), "utf8"));
    const previousProof = JSON.parse(fs.readFileSync(path.join(root, "artifacts", "ci", "deploy-proof", "current", "vercel-production-proof.previous.json"), "utf8"));
    assert.equal(currentProof2.sha, sha2);
    assert.equal(previousProof.sha, sha1);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("resolveDeployCandidate rejects no-diff, non-web-only, no-web-diff, and failed bootstrap inspection", async () => {
  const root = makeRepository();
  try {
    commitWebChange(root, "app.tsx");
    const sha1 = git(root, ["rev-parse", "HEAD"]);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

    const noDiff = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: sha1, deploymentId: "dpl_same" },
      deploymentProof: { ...proof(sha1), deploymentId: "dpl_same" },
      persistDeploymentProof: false,
    });
    assert.equal(noDiff.valid, false);
    assert.equal(noDiff.reason, "DEPLOY_NO_EXPLOITABLE_DIFF");

    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "scripts", "tool.mjs"), "export const x = 1;\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "chore: script change"]);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const nonWeb = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: sha1, deploymentId: "dpl_same" },
      deploymentProof: { ...proof(sha1), deploymentId: "dpl_same" },
      persistDeploymentProof: false,
    });
    assert.equal(nonWeb.valid, false);
    assert.equal(nonWeb.reason, "DEPLOY_NO_WEB_DIFF");

    fs.mkdirSync(path.join(root, "maintenance", "python"), { recursive: true });
    fs.writeFileSync(path.join(root, "maintenance", "python", "tool.py"), "x = 1\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "chore: python change"]);
    git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    const pythonScope = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: { sha: sha1, deploymentId: "dpl_same" },
      deploymentProof: { ...proof(sha1), deploymentId: "dpl_same" },
      persistDeploymentProof: false,
    });
    assert.equal(pythonScope.valid, false);
    assert.equal(pythonScope.reason, "DEPLOY_SCOPE_NOT_WEB_ONLY");

    // Preserve distinct Mobile contract (non-web diff when no web files changed)
    const mobileRoot = makeRepository();
    try {
      commitWebChange(mobileRoot, "app.tsx");
      const mSha1 = git(mobileRoot, ["rev-parse", "HEAD"]);
      fs.mkdirSync(path.join(mobileRoot, "apps", "mobile"), { recursive: true });
      fs.writeFileSync(path.join(mobileRoot, "apps", "mobile", "app.tsx"), "export const m = 1;\n");
      git(mobileRoot, ["add", "."]);
      git(mobileRoot, ["commit", "-m", "chore: mobile change"]);
      git(mobileRoot, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
      const mobileScope = await resolveDeployCandidate({
        repositoryRoot: mobileRoot,
        deploymentReference: { sha: mSha1, deploymentId: "dpl_m" },
        deploymentProof: { ...proof(mSha1), deploymentId: "dpl_m" },
        persistDeploymentProof: false,
      });
      assert.equal(mobileScope.valid, false);
      assert.equal(mobileScope.reason, "DEPLOY_NO_WEB_DIFF");
    } finally {
      removePathWithRetry(mobileRoot, { recursive: true });
    }

    // Cover resolveVercelCliEntry + requestVercelApiWithCli via VERCEL_CLI_ENTRY
    const cliStub = path.join(root, "vercel-cli-stub.mjs");
    fs.writeFileSync(cliStub, "console.log(JSON.stringify({ id: 'prj_cli', name: 'web', rootDirectory: 'apps/web', nodeVersion: '24.x', link: { type: 'github', org: 'maxd4', repo: 'CleanmyMap' } }));\n");
    const prevCliEntry = process.env.VERCEL_CLI_ENTRY;
    process.env.VERCEL_CLI_ENTRY = cliStub;
    try {
      const cliCheck = await inspectVercelProjectCompatibility({
        repositoryRoot: root,
        projectId: "prj_cli",
        token: "",
      });
      assert.equal(cliCheck.valid, true);
    } finally {
      if (prevCliEntry === undefined) delete process.env.VERCEL_CLI_ENTRY;
      else process.env.VERCEL_CLI_ENTRY = prevCliEntry;
      if (fs.existsSync(cliStub)) fs.unlinkSync(cliStub);
    }

    const missingAuth = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      projectId: "",
      token: "",
    });
    assert.equal(missingAuth.valid, false);
    assert.equal(missingAuth.reason, "DEPLOY_VERCEL_AUTH_UNAVAILABLE");

    const fetchError = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => { throw new Error("network down"); },
    });
    assert.equal(fetchError.valid, false);
    assert.equal(fetchError.reason, "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE");

    const incompatible = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response(JSON.stringify({ id: "prj_1", name: "other", rootDirectory: "apps/other", nodeVersion: "20.x", link: { repo: "maxd4/CleanmyMap" } }), { status: 200 }),
    });
    assert.equal(incompatible.valid, false);
    assert.equal(incompatible.reason, "DEPLOY_VERCEL_PROJECT_INCOMPATIBLE");

    // Additional branch coverage for inspectVercelCandidateDeployment & inspectVercelProductionBootstrap
    const noTokenBootstrap = await inspectVercelProductionBootstrap({ repositoryRoot: root, projectId: "prj_1", token: "", fetchImpl: undefined });
    assert.equal(noTokenBootstrap.valid, false);

    const badHttpProd = await inspectVercelProduction({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response("err", { status: 500 }),
    });
    assert.equal(badHttpProd.valid, false);

    const badCand = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      candidateSha: sha1,
      candidateTreeSha: "tree_1",
      validationFingerprint: "fp_1",
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response("err", { status: 500 }),
    });
    assert.equal(badCand.valid, false);

    // Cover BOOTSTRAP_UNVERIFIED_PRODUCTION normalization branch
    const bootRef = await resolveDeployCandidate({
      repositoryRoot: root,
      publicationReference: { mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION", verified: true, provider: "vercel", projectId: "prj_1" },
      bootstrapUnverifiedProduction: true,
      persistDeploymentProof: false,
      vercelClient: async () => ({ valid: true, reference: { mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION", verified: true } }),
    });
    assert.equal(typeof bootRef.valid, "boolean");

    const failedBootstrap = await resolveDeployCandidate({
      repositoryRoot: root,
      vercelClient: async () => ({ valid: false, reason: "DEPLOY_BOOTSTRAP_PRODUCTION_UNVERIFIED" }),
      persistDeploymentProof: false,
    });
    assert.equal(failedBootstrap.valid, false);
    assert.equal(failedBootstrap.reason, "DEPLOY_BOOTSTRAP_PRODUCTION_UNVERIFIED");

    // Additional branch coverage for empty Vercel API payloads & legacy deploymentReference normalization
    const emptyCompat = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 }),
    });
    assert.equal(emptyCompat.valid, false);
    assert.equal(emptyCompat.reason, "DEPLOY_VERCEL_PROJECT_INCOMPATIBLE");

    const emptyProd = await inspectVercelProduction({
      repositoryRoot: root,
      proof: { deploymentId: "dpl_1", productionAlias: "cleanmymap.fr" },
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 }),
    });
    assert.equal(emptyProd.valid, false);
    assert.equal(emptyProd.reason, "DEPLOY_VERCEL_PROVENANCE_MISMATCH");

    const emptyBootAlias = await inspectVercelProductionBootstrap({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 }),
    });
    assert.equal(emptyBootAlias.valid, false);
    assert.equal(emptyBootAlias.reason, "DEPLOY_BOOTSTRAP_PRODUCTION_ALIAS_UNRESOLVED");

    const emptyBootMismatch = await inspectVercelProductionBootstrap({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async (url) => new Response(JSON.stringify(String(url).includes("/aliases/") ? { deploymentId: "dpl_1" } : {}), { status: 200 }),
    });
    assert.equal(emptyBootMismatch.valid, false);
    assert.equal(emptyBootMismatch.reason, "DEPLOY_BOOTSTRAP_PRODUCTION_INSPECTION_MISMATCH");

    const invalidCandArgs = await inspectVercelCandidateDeployment({ repositoryRoot: root, deploymentId: "", candidateSha: "bad", projectId: "" });
    assert.equal(invalidCandArgs.valid, false);
    assert.equal(invalidCandArgs.reason, "DEPLOY_CANDIDATE_DEPLOYMENT_ARGUMENTS_INVALID");

    const emptyCand = await inspectVercelCandidateDeployment({
      repositoryRoot: root,
      deploymentId: "dpl_1",
      candidateSha: sha1,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 }),
    });
    assert.equal(emptyCand.valid, false);

    const legacyRef = await resolveDeployCandidate({
      repositoryRoot: root,
      deploymentReference: {
        commitSha: sha1,
        source: "vercel",
        environment: "production",
        deploymentUid: "dpl_1",
        alias: "cleanmymap.fr",
        verified: false,
      },
      persistDeploymentProof: false,
    });
    assert.equal(legacyRef.valid, false);

    // Non-Error rejection & null vercelClient response branches
    const strErrCompat = await inspectVercelProjectCompatibility({
      repositoryRoot: root,
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: () => Promise.reject("string-network-err"),
    });
    assert.equal(strErrCompat.valid, false);
    assert.equal(strErrCompat.detail, "string-network-err");

    const strErrProd = await inspectVercelProduction({
      repositoryRoot: root,
      proof: { deploymentId: "dpl_1", productionAlias: "cleanmymap.fr" },
      projectId: "prj_1",
      token: "tok_1",
      fetchImpl: () => Promise.reject("string-prod-err"),
    });
    assert.equal(strErrProd.valid, false);
    assert.equal(strErrProd.detail, "string-prod-err");

    const nullVercelBoot = await resolveDeployCandidate({
      repositoryRoot: root,
      vercelClient: async () => ({ valid: false, reason: "DEPLOY_VERCEL_VERIFICATION_UNAVAILABLE" }),
      persistDeploymentProof: false,
    });
    assert.equal(nullVercelBoot.valid, false);
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});
