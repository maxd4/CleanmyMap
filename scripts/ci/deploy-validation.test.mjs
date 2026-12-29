import {
  test,
} from "node:test";
import {
  assert,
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
} from './deploy-validation.test-support.mjs';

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
    const foreignBase = execFileSync("git", [
      "-c", "user.name=fixture", "-c", "user.email=fixture@cleanmymap.local",
      "commit-tree", `${productionSha}^{tree}`, "-m", "foreign base",
    ], { cwd: root, encoding: "utf8" }).trim();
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
