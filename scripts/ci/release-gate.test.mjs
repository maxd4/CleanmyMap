import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { evaluateReleaseGate } from "./release-gate.mjs";
import { inspectVercelCandidateDeployment } from "./deploy-validation.mjs";

const sha = "a".repeat(40);
const otherSha = "b".repeat(40);
const evidence = {
  version: 2,
  candidateSha: sha,
  baseSha: sha,
  completionSha: sha,
  candidateFingerprint: "candidate-fingerprint",
  completionFingerprint: "candidate-fingerprint",
  checkoutStable: true,
  attestationStatus: "ATTESTED_CANDIDATE",
  candidateScope: "WORKTREE",
  mode: "FULL",
  verdict: "PASS",
  releaseReady: true,
  passed: ["full-check"],
  reused: [],
  failed: [],
  blocked: [],
  notRun: [],
  preexisting: [],
};

const requiredChecks = ["full-check"];
const provenance = {
  repository: "maxd4/CleanmyMap",
  branch: "main",
  originMainSha: sha,
  originVerified: true,
};
const deploymentEnabled = {
  sha,
  main: false,
  expectedTarget: "production",
  actualTarget: "production",
  projectName: "web",
  rootDirectory: "apps/web",
};

const deployBaseSha = "c".repeat(40);
const deployTreeSha = "d".repeat(40);
const deployChangedFiles = ["apps/web/src/app/page.tsx"];
const deployRequiredChecks = ["deploy-candidate", "build", "vercel-deployment-provenance", "deploy-smoke"];
const deployPublicationReference = {
  version: 1,
  sha: deployBaseSha,
  proofSha: deployBaseSha,
  provider: "vercel",
  projectName: "web",
  rootDirectory: "apps/web",
  target: "production",
  projectId: "prj_test",
  deploymentId: "dpl_test",
  productionAlias: "cleanmymap.fr",
  verified: true,
  verificationMethod: "vercel-inspection",
  vercelInspection: {
    verified: true,
    projectId: "prj_test",
    projectName: "web",
    rootDirectory: "apps/web",
    repository: "maxd4/CleanmyMap",
    deploymentId: "dpl_test",
    deploymentProjectId: "prj_test",
    target: "production",
    readyState: "READY",
    gitSha: deployBaseSha,
    productionAlias: "cleanmymap.fr",
    alias: "cleanmymap.fr",
    aliasDeploymentId: "dpl_test",
    aliasProjectId: "prj_test",
    aliasDeletedAt: null,
  },
};
const deployEvidence = {
  version: 2,
  mode: "DEPLOY",
  profile: "deploy",
  candidateSha: sha,
  completionSha: sha,
  candidateFingerprint: "deploy-fingerprint",
  completionFingerprint: "deploy-fingerprint",
  candidateTreeSha: deployTreeSha,
  completionTreeSha: deployTreeSha,
  candidateScope: "WORKTREE",
  checkoutStable: true,
  attestationStatus: "ATTESTED_CANDIDATE",
  baseRef: deployBaseSha,
  baseSha: deployBaseSha,
  baselineMode: "VERIFIED_PRODUCTION",
  productionBaseSha: deployBaseSha,
  publicationReference: deployPublicationReference,
  dependencyGraphChanged: false,
  changedFiles: deployChangedFiles,
  scopeEstablished: true,
  scopeComplete: true,
  deploymentUrl: "https://web-candidate.vercel.app",
  deploymentId: "dpl_candidate",
  vercelDeploymentInspection: {
    verified: true,
    projectId: "prj_test",
    projectName: "web",
    rootDirectory: "apps/web",
    repository: "maxd4/CleanMyMap",
    deploymentId: "dpl_candidate",
    target: "production",
    readyState: "READY",
    nodeVersion: "24.x",
    gitSha: sha,
    branch: "main",
  },
  plannedChecks: deployRequiredChecks,
  verdict: "PASS",
  releaseReady: true,
  passed: deployRequiredChecks,
  reused: [],
  failed: [],
  blocked: [],
  notRun: [],
  preexisting: [],
};
const deployScope = {
  valid: true,
  candidateTreeSha: deployTreeSha,
  baseSha: deployBaseSha,
  publicationReference: deployPublicationReference,
  changedFiles: deployChangedFiles,
};

test("release gate requires exact SHA, clean worktree, and disabled main auto-deployment", () => {
  const result = evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks,
  });
  assert.equal(result.ready, true, JSON.stringify(result));

  assert.equal(evaluateReleaseGate({
    evidence,
    current: otherSha,
    clean: true,
    deploymentEnabled: { ...deploymentEnabled, sha: otherSha },
    provenance,
    requiredChecks,
  }).ready, false);

  assert.equal(evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled: { ...deploymentEnabled, main: true },
    provenance,
    requiredChecks,
  }).ready, false);

  assert.equal(evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled: { ...deploymentEnabled, actualTarget: "preview" },
    provenance,
    requiredChecks,
  }).ready, false);
});

test("a targeted publication proof cannot satisfy FULL or RELEASE_READY", () => {
  const targetedOnly = {
    ...evidence,
    mode: "TARGETED_PUBLICATION",
    candidateScope: "DYNAMIC_CANDIDATE",
    targetedCoverage: { candidateSha: sha, status: "PASS", files: ["apps/web/src/lib/example.ts"] },
  };
  const result = evaluateReleaseGate({
    evidence: targetedOnly,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks,
  });
  assert.equal(result.ready, false);
  assert.ok(result.reasons.some((reason) => /FULL evidence/.test(reason)));
});

test("DEPLOY release readiness requires the candidate to be published before Vercel provenance is attested", () => {
  const candidateSha = "e".repeat(40);
  const pendingEvidence = { ...deployEvidence, candidateSha, completionSha: candidateSha };
  const pendingDeployment = { ...deploymentEnabled, sha: candidateSha };
  const pendingProvenance = {
    ...provenance,
    originMainSha: sha,
    candidateDescendsFromOriginBase: true,
  };

  assert.equal(evaluateReleaseGate({
    evidence: pendingEvidence,
    current: candidateSha,
    clean: true,
    deploymentEnabled: pendingDeployment,
    provenance: pendingProvenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
    pendingPublishBaseSha: sha,
  }).ready, false);

  assert.equal(evaluateReleaseGate({
    evidence: pendingEvidence,
    current: candidateSha,
    clean: true,
    deploymentEnabled: pendingDeployment,
    provenance: { ...pendingProvenance, originMainSha: otherSha },
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
    pendingPublishBaseSha: sha,
  }).ready, false);
});

test("release gate rejects incomplete, failed, stale, and out-of-procedure candidates", () => {
  const cases = [
    { name: "missing required check", evidence: { ...evidence, passed: [] } },
    { name: "failed required check", evidence: { ...evidence, verdict: "FAIL", releaseReady: false, failed: ["full-check"] } },
    { name: "preexisting failure", evidence: { ...evidence, preexisting: ["full-check: PREEXISTING_PARALLEL_FAILURE"] } },
    { name: "stale evidence", evidence: { ...evidence, candidateSha: otherSha } },
  ];
  for (const entry of cases) {
    assert.equal(evaluateReleaseGate({
      evidence: entry.evidence,
      current: sha,
      clean: true,
      deploymentEnabled,
      provenance,
      requiredChecks,
    }).ready, false, entry.name);
  }

  assert.equal(evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance: { ...provenance, repository: "attacker/fork" },
    requiredChecks,
  }).ready, false);

  assert.equal(evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance: { ...provenance, originMainSha: otherSha },
    requiredChecks,
  }).ready, false);

  assert.equal(evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance: { ...provenance, originVerified: false },
    requiredChecks,
  }).ready, false);

  assert.equal(evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled: { ...deploymentEnabled, projectName: "wrong-project" },
    provenance,
    requiredChecks,
  }).ready, false);
});

test("release gate reports every missing proof without treating malformed evidence as green", () => {
  const result = evaluateReleaseGate({
    evidence: {
      ...evidence,
      candidateSha: "not-a-sha",
      passed: null,
      reused: null,
      failed: ["unexpected"],
      blocked: ["blocked-check"],
      notRun: ["not-run-check"],
      preexisting: ["preexisting-check"],
    },
    current: "not-a-sha",
    clean: false,
    deploymentEnabled: { ...deploymentEnabled, sha: "not-a-sha" },
    provenance: { ...provenance, originMainSha: otherSha },
    requiredChecks,
  });

  assert.equal(result.ready, false);
  assert.deepEqual(result.missingChecks, requiredChecks);
  assert.deepEqual(result.reasons, [
    "worktree is not clean",
    "FULL evidence does not match the requested SHA",
    "FULL evidence is not green",
    "FULL evidence is missing required checks: full-check",
    "candidate provenance must match maxd4/CleanmyMap main at the candidate SHA",
  ]);
});

test("release gate accepts checks supplied through reused evidence and rejects an invalid current SHA", () => {
  const reused = evaluateReleaseGate({
    evidence: { ...evidence, passed: [], reused: ["full-check"] },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks,
  });
  assert.equal(reused.ready, true);

  const invalid = evaluateReleaseGate({
    evidence,
    current: "invalid",
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks,
  });
  assert.equal(invalid.ready, false);
  assert.match(invalid.reasons.join("\n"), /FULL evidence does not match/);
});

test("release gate rejects a FULL proof whose checkout changed before completion", () => {
  const result = evaluateReleaseGate({
    evidence: {
      ...evidence,
      completionSha: otherSha,
      completionFingerprint: "different-fingerprint",
      checkoutStable: false,
      attestationStatus: "NOT_ATTESTED_CHECKOUT_CHANGED",
    },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks,
  });

  assert.equal(result.ready, false);
  assert.match(result.reasons.join("\n"), /FULL evidence does not match|FULL evidence is not green/);
});

test("FULL release refuses evidence without a resolved base SHA", () => {
  const result = evaluateReleaseGate({
    evidence: { ...evidence, baseSha: "" },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks,
  });
  assert.equal(result.ready, false);
  assert.match(result.reasons.join("\n"), /FULL evidence is not green/);
});

test("release gate accepts a distinct DEPLOY attestation for the exact Web candidate", () => {
  const result = evaluateReleaseGate({
    evidence: deployEvidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(result.ready, true);
});

test("DEPLOY release gate consumes Vercel inspection runtime and provenance without fabricated fields", async () => {
  const inspect = async ({ runtime = "24.x", sha: inspectedSha = sha, includeRuntime = true } = {}) => {
    const project = {
      id: "prj_test", name: "web", rootDirectory: "apps/web", nodeVersion: "22.x",
      link: { org: "maxd4", repo: "CleanmyMap" },
    };
    const deployment = {
      id: "dpl_candidate", projectId: "prj_test", target: "production", readyState: "READY",
      ...(includeRuntime ? { projectSettings: { nodeVersion: "24.x" } } : {}),
      ...(includeRuntime ? { nodeVersion: runtime } : {}),
      gitSource: { sha: inspectedSha, ref: "main" },
    };
    const fetchImpl = async (url) => ({
      ok: true,
      json: async () => url.includes("/v9/projects/") ? project : deployment,
    });
    return inspectVercelCandidateDeployment({
      repositoryRoot: process.cwd(), deploymentId: "dpl_candidate", candidateSha: sha,
      projectId: "prj_test", token: "test-token", fetchImpl,
    });
  };

  const inspected = await inspect();
  assert.equal(inspected.valid, true);
  assert.equal(inspected.inspection.nodeVersion, "24.x");
  assert.equal(inspected.inspection.projectNodeVersion, "22.x");
  const accepted = evaluateReleaseGate({
    evidence: { ...deployEvidence, vercelDeploymentInspection: inspected.inspection },
    current: sha, clean: true, deploymentEnabled, provenance, profile: "deploy",
    requiredChecks: deployRequiredChecks, deployScope,
  });
  assert.equal(accepted.ready, true, JSON.stringify(accepted));

  for (const invalid of [await inspect({ runtime: "22.x" }), await inspect({ includeRuntime: false }), await inspect({ sha: otherSha })]) {
    assert.equal(invalid.valid, false);
    const rejected = evaluateReleaseGate({
      evidence: { ...deployEvidence, vercelDeploymentInspection: invalid.inspection ?? null },
      current: sha, clean: true, deploymentEnabled, provenance, profile: "deploy",
      requiredChecks: deployRequiredChecks, deployScope,
    });
    assert.equal(rejected.ready, false);
  }
});

test("release gate accepts a verified production reference with an attested Web inventory scope", () => {
  const validationFiles = ["apps/web/src/app/page.tsx", "apps/web/src/app/api/health/route.ts"];
  const evidence = {
    ...deployEvidence,
    changedFiles: ["scripts/ci/release-gate.mjs"],
    validationFiles,
    validationScope: "WEB_INVENTORY",
  };
  const scope = {
    ...deployScope,
    changedFiles: evidence.changedFiles,
    validationFiles,
    validationScope: "WEB_INVENTORY",
  };
  const result = evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope: scope,
  });
  assert.equal(result.ready, true, JSON.stringify(result));

  const tampered = evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope: { ...scope, validationFiles: ["apps/web/src/app/page.tsx"] },
  });
  assert.equal(tampered.ready, false);
});

test("release gate accepts first-production bootstrap without claiming a historical SHA", () => {
  const inspection = {
    verified: true,
    projectId: "prj_test",
    projectName: "web",
    rootDirectory: "apps/web",
    repository: "maxd4/CleanMyMap",
    deploymentId: "dpl_legacy_without_sha",
    deploymentProjectId: "prj_test",
    target: "production",
    readyState: "READY",
    gitSha: "e".repeat(40),
    productionAlias: "cleanmymap.fr",
    alias: "cleanmymap.fr",
    aliasDeploymentId: "dpl_legacy_without_sha",
    aliasProjectId: "prj_test",
    aliasDeletedAt: null,
  };
  const reference = {
    mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
    provider: "vercel",
    projectName: "web",
    rootDirectory: "apps/web",
    projectId: "prj_test",
    deploymentId: "dpl_legacy_without_sha",
    productionAlias: "cleanmymap.fr",
    verified: true,
    verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
    vercelInspection: inspection,
  };
  const evidence = {
    ...deployEvidence,
    baseRef: "BOOTSTRAP_NO_VERIFIED_PRODUCTION_SHA",
    baseSha: "",
    baselineMode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
    productionBaseSha: "",
    publicationBaseSha: sha,
    publicationReference: reference,
  };
  const scope = {
    ...deployScope,
    baseSha: "",
    productionBaseSha: "",
    publicationBaseSha: sha,
    publicationReference: reference,
    bootstrapProductionReference: true,
  };
  const bootstrapResult = evaluateReleaseGate({
    evidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    requiredChecks: deployRequiredChecks,
    profile: "deploy",
    deployScope: scope,
  });
  assert.equal(bootstrapResult.ready, true, JSON.stringify(bootstrapResult));
});

test("release gate rejects bootstrap evidence that invents or omits legacy production facts", () => {
  const valid = {
    mode: "BOOTSTRAP_UNVERIFIED_PRODUCTION",
    provider: "vercel",
    projectName: "web",
    rootDirectory: "apps/web",
    projectId: "prj_test",
    deploymentId: "dpl_legacy_without_sha",
    productionAlias: "cleanmymap.fr",
    verified: true,
    verificationMethod: "vercel-api-readonly-bootstrap-unattested-history",
    vercelInspection: { ...deployPublicationReference.vercelInspection, gitSha: "e".repeat(40), deploymentId: "dpl_legacy_without_sha", aliasDeploymentId: "dpl_legacy_without_sha" },
  };
  const invalidCases = [
    { ...valid, sha: deployBaseSha },
    { ...valid, vercelInspection: { ...valid.vercelInspection, aliasDeploymentId: "dpl_another" } },
  ];
  for (const reference of invalidCases) {
    const evidence = { ...deployEvidence, baselineMode: "BOOTSTRAP_UNVERIFIED_PRODUCTION", baseRef: "BOOTSTRAP_NO_VERIFIED_PRODUCTION_SHA", baseSha: "", productionBaseSha: "", publicationBaseSha: sha, publicationReference: reference };
    const scope = { ...deployScope, baseSha: "", productionBaseSha: "", publicationBaseSha: sha, publicationReference: reference, bootstrapProductionReference: true };
    assert.equal(evaluateReleaseGate({ evidence, current: sha, clean: true, deploymentEnabled, provenance, requiredChecks: deployRequiredChecks, profile: "deploy", deployScope: scope }).ready, false);
  }
});

test("DEPLOY rejects stale SHA, missing proof, failed build, target errors and empty diff", () => {
  const cases = [
    { name: "stale SHA", evidence: { ...deployEvidence, candidateSha: otherSha }, current: sha },
    { name: "missing proof", evidence: null, current: sha },
    { name: "build failed", evidence: { ...deployEvidence, verdict: "FAIL", releaseReady: false, failed: ["build"] } },
    { name: "empty diff", evidence: { ...deployEvidence, changedFiles: [], scopeEstablished: false, plannedChecks: deployRequiredChecks }, deployScope: { valid: false, baseSha: deployBaseSha, changedFiles: [] } },
    { name: "incomplete scope attestation", evidence: { ...deployEvidence, scopeComplete: false } },
    { name: "missing Production reference", evidence: { ...deployEvidence, publicationReference: null } },
    { name: "wrong target", evidence: deployEvidence, deploymentEnabled: { ...deploymentEnabled, actualTarget: "preview" } },
  ];
  for (const entry of cases) {
    assert.equal(evaluateReleaseGate({
      evidence: entry.evidence,
      current: entry.current ?? sha,
      clean: true,
      deploymentEnabled: entry.deploymentEnabled ?? deploymentEnabled,
      provenance,
      profile: "deploy",
      requiredChecks: deployRequiredChecks,
      deployScope: entry.deployScope ?? deployScope,
    }).ready, false, entry.name);
  }
});

test("DEPLOY rejects an absent required control even when the attestation says PASS", () => {
  const result = evaluateReleaseGate({
    evidence: { ...deployEvidence, plannedChecks: ["deploy-candidate"] },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(result.ready, false);
  assert.match(result.reasons.join("\n"), /missing required checks|not green/);
});

test("DEPLOY never becomes release-ready from a local verified flag without Vercel inspection", () => {
  const result = evaluateReleaseGate({
    evidence: {
      ...deployEvidence,
      publicationReference: { ...deployPublicationReference, vercelInspection: null },
    },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(result.ready, false);
});

test("DEPLOY never becomes release-ready when alias or deployment project provenance is incomplete", () => {
  for (const field of ["deploymentProjectId", "alias", "aliasDeploymentId", "aliasProjectId", "aliasDeletedAt"]) {
    const inspection = { ...deployPublicationReference.vercelInspection };
    if (field === "aliasDeletedAt") inspection[field] = "2026-11-08T00:00:00.000Z";
    else if (field === "alias") inspection[field] = "moved.example";
    else inspection[field] = "tampered";
    const result = evaluateReleaseGate({
      evidence: {
        ...deployEvidence,
        publicationReference: { ...deployPublicationReference, vercelInspection: inspection },
      },
      current: sha,
      clean: true,
      deploymentEnabled,
      provenance,
      profile: "deploy",
      requiredChecks: deployRequiredChecks,
      deployScope,
    });
    assert.equal(result.ready, false, field);
  }
});

test("release gate accepts DYNAMIC_CANDIDATE DEPLOY attestation and rejects stale or incomplete DYNAMIC_CANDIDATE proof", () => {
  const dynamicPayload = {
    verified: true,
    method: "materialized-git-tree-v1",
    candidateSha: sha,
    candidateTreeSha: deployTreeSha,
    repositoryRoot: "C:/repo",
    materializedRoot: "C:/repo/artifacts/validation/prepush-candidate/run",
    candidateRoot: "C:/repo/artifacts/validation/prepush-candidate/run/tree",
  };
  const dynamicAttestation = {
    ...dynamicPayload,
    proofSha: createHash("sha256").update(JSON.stringify(dynamicPayload)).digest("hex"),
  };
  const dynamicEvidence = { ...deployEvidence, candidateScope: "DYNAMIC_CANDIDATE", dynamicCandidate: dynamicAttestation };
  const dynamicValid = evaluateReleaseGate({
    evidence: dynamicEvidence,
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(dynamicValid.ready, true);

  const missingIsolationProof = evaluateReleaseGate({
    evidence: { ...dynamicEvidence, dynamicCandidate: null },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(missingIsolationProof.ready, false);

  const dynamicStale = evaluateReleaseGate({
    evidence: { ...dynamicEvidence, candidateSha: otherSha },
    current: sha,
    clean: true,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(dynamicStale.ready, false);

  const dynamicDirtyTracked = evaluateReleaseGate({
    evidence: dynamicEvidence,
    current: sha,
    clean: false,
    deploymentEnabled,
    provenance,
    profile: "deploy",
    requiredChecks: deployRequiredChecks,
    deployScope,
  });
  assert.equal(dynamicDirtyTracked.ready, false);
});
