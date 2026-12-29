import test from "node:test";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  assert,
  candidateSha,
  computeCoverageFileHash,
  createHash,
  createPublicationRoot,
  enforcedMobilePolicy,
  enforcedWebPolicy,
  execFileSync,
  fs,
  getCoveragePublicationRequirements,
  gitAt,
  gitExecutable,
  os,
  path,
  repositoryRoot,
  resolveCoverageCandidate,
  runCoverageCheck,
  runCoveragePublicationGate,
  spawnSync,
  validateCoveragePublicationProof,
  writeMobileProof,
  writeWebProof,
} from './coverage-publication.test-support.mjs';

test("an unknown Web domain cannot bypass an active Web gate", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/src/lib/notifications/server.ts"],
    policy: enforcedWebPolicy(),
  });
  assert.deepEqual(result.requirements.map(({ scope }) => scope), ["web"]);
});

test("an ENFORCE candidate requires an exact proof and accepts a conforming report", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-coverage-proof-");
  writeWebProof(temporaryRoot, sha);
  const result = runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    baseRef: sha,
    changedFiles: ["apps/web/src/lib/authz.ts"],
    policy: enforcedWebPolicy(),
    coverageCheck: () => ({ policyStatus: "PASS" }),
  });
  assert.equal(result.status, "PASS");
  assert.equal(validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }).proof.candidateSha, sha);
});

test("the real publication gate rejects an under-threshold file despite 100% aggregate metrics", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-candidate-file-gate-");
  writeWebProof(temporaryRoot, sha, { candidateBranchPct: 69 });
  const observedCoverageResults = [];
  assert.throws(() => runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    baseRef: sha,
    changedFiles: ["apps/web/src/lib/authz.ts"],
    candidateDiffResolver: () => ["apps/web/src/lib/authz.ts"],
    policy: enforcedWebPolicy(),
    onCoverageResult: ({ scope, result }) => observedCoverageResults.push({ scope, result }),
  }), /Coverage ENFORCE failed for web/);
  assert.equal(observedCoverageResults.length, 1);
  assert.equal(observedCoverageResults[0].scope, "web");
  assert.equal(observedCoverageResults[0].result.enforcementStatus, "FAIL");
  assert.equal(observedCoverageResults[0].result.candidateFileCoverage.failures[0].failures[0].metric, "branches");
});

test("the real publication gate rejects a candidate file omitted from the report", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-candidate-file-omitted-");
  writeWebProof(temporaryRoot, sha, { omitActionRow: true });
  assert.throws(() => runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    baseRef: sha,
    candidateDiffResolver: () => ["apps/web/src/lib/authz.ts"],
    policy: enforcedWebPolicy(),
  }), /Targeted V8 report omits a changed instrumentable file/);
});

test("an ENFORCE candidate with missing proof is rejected", () => {
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: candidateSha(),
      baseRef: candidateSha(),
      changedFiles: ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
    }),
    /Coverage proof is missing or unreadable|Web coverage proof has incomplete targeted provenance|Targeted Web coverage test manifest is stale/,
  );
});

test("a valid proof with an under-threshold verdict is rejected", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-coverage-under-threshold-");
  writeWebProof(temporaryRoot, sha);
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: sha,
      changedFiles: ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
      coverageCheck: () => ({ enforcementStatus: "FAIL", policyStatus: "FAIL" }),
    }),
    /Coverage ENFORCE failed for web/,
  );
});

test("a node ENFORCE activation is rejected before a proof can become PASS", () => {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.suspension.active = false;
  policy.scopes.node.state = "ENFORCE";
  policy.scopes.node.activation = { version: 1, sourceCommit: candidateSha() };
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: candidateSha(),
      changedFiles: ["scripts/checks/example.mjs"],
      policy,
    }),
    /node ENFORCE is not implemented/,
  );
});

test("an absent or differently fingerprinted proof fails closed", () => {
  const policy = enforcedWebPolicy();
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-stale-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha, { candidate: "f".repeat(40) });
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
      /Coverage proof candidate mismatch|Web coverage evidence is not bound/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: sha,
      changedFiles: ["apps/web/src/lib/authz.ts"],
      policy,
      coverageCheck: () => ({ policyStatus: "PASS" }),
    }),
    /Coverage proof is missing|Coverage proof policy fingerprint|Targeted Web coverage test manifest is stale|incomplete targeted provenance/,
  );
  assert.equal(MOBILE_COVERAGE_SCOPE_FINGERPRINT.length, 64);
});

test("a report changed after publication proof is rejected", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-coverage-falsified-proof-");
  writeWebProof(temporaryRoot, sha);
  fs.appendFileSync(path.join(temporaryRoot, sha, "web/apps/web/coverage/lcov.info"), "TN:changed\n", "utf8");
  assert.throws(
    () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
    /missing, changed, or falsified/,
  );
});

test("a targeted test manifest changed after proof is rejected", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-targeted-manifest-tamper-");
  writeWebProof(temporaryRoot, sha);
  const manifestPath = path.join(temporaryRoot, sha, "web", "apps/web/coverage/coverage-targeted-tests.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.testCount += 1;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
  assert.throws(
    () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
    /report|manifest/i,
  );
});

test("targeted Web proof from another base cannot authorize publication", (t) => {
  const sha = candidateSha();
  const baseSha = gitAt(repositoryRoot, ["rev-parse", `${sha}^`]);
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-targeted-wrong-base-");
  writeWebProof(temporaryRoot, sha);
  assert.throws(() => runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    baseRef: baseSha,
    candidateDiffResolver: () => ["apps/web/src/lib/authz.ts"],
    policy: enforcedWebPolicy(),
    coverageCheck: () => ({ policyStatus: "PASS" }),
  }), /stale|another candidate\/base/i);
});

test("publication proof requires the complete canonical report manifest", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-coverage-incomplete-manifest-");
  writeWebProof(temporaryRoot, sha);
  const proofPath = path.join(temporaryRoot, sha, "web", "coverage-publication-proof.json");
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  proof.reports = proof.reports.filter((report) => !report.source.endsWith("lcov.info"));
  fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
  assert.throws(
    () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
    /report manifest is incomplete|required report/,
  );
});

test("coverage proof provenance distinguishes CI, dynamic and local candidates", () => {
  const sha = candidateSha();
  assert.deepEqual(resolveCoverageCandidate({ repositoryRoot, environment: { CANDIDATE_SHA: sha } }), {
    candidateSha: sha,
    candidateScope: "CI_CANDIDATE",
  });
  assert.deepEqual(resolveCoverageCandidate({ repositoryRoot, environment: { CMM_DYNAMIC_CANDIDATE_SHA: sha } }), {
    candidateSha: sha,
    candidateScope: "DYNAMIC_CANDIDATE",
  });
  assert.deepEqual(resolveCoverageCandidate({ repositoryRoot, environment: {} }), {
    candidateSha: sha,
    candidateScope: "WORKTREE",
  });
  assert.throws(
    () => resolveCoverageCandidate({ repositoryRoot, environment: { CANDIDATE_SHA: "f".repeat(40) } }),
    /does not match checked-out HEAD/,
  );
});

test("rejects traversal-like candidate input and redirected publication roots", (t) => {
  const sha = candidateSha();
  assert.throws(
    () => resolveCoverageCandidate({ repositoryRoot, environment: { CMM_DYNAMIC_CANDIDATE_SHA: "../HEAD" } }),
    /full candidate SHA/,
  );
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-publication-link-"));
  const linkedRoot = `${temporaryRoot}-linked`;
  try {
    writeWebProof(temporaryRoot, sha);
    try {
      fs.symlinkSync(temporaryRoot, linkedRoot, "junction");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web", publicationRoot: linkedRoot }),
      /symbolic-link|traversal|redirected/,
    );
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
    fs.rmSync(linkedRoot, { recursive: true, force: true });
  }
});

test("rejects an option-like coverage Git ref before invoking Git", () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(repositoryRoot, "scripts/ci/coverage-publication.mjs"), "--candidate-ref=--upload-pack=attacker"],
    { cwd: repositoryRoot, encoding: "utf8" },
  );

  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}\n${result.stderr}`, /Unsafe coverage Git ref/);
});

test("rejects a symbolic coverage Git ref before invoking Git", () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(repositoryRoot, "scripts/ci/coverage-publication.mjs"), "--candidate-ref=refs/heads/main"],
    { cwd: repositoryRoot, encoding: "utf8" },
  );

  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}\n${result.stderr}`, /only HEAD or a full commit SHA is accepted/);
});

test("Web evidence rejects summary, configuration, or environment fingerprint mismatch", () => {
  const sha = candidateSha();
  for (const mismatch of ["summarySha256", "configurationFingerprint", "environmentFingerprint"]) {
    const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-evidence-mismatch-"));
    const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
    try {
      writeWebProof(temporaryRoot, sha);
      const evidencePath = path.join(temporaryRoot, sha, "web", "apps/web/coverage/coverage-evidence.json");
      const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
      evidence[mismatch] = "f".repeat(64);
      fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");
      const proofPath = path.join(temporaryRoot, sha, "web", "coverage-publication-proof.json");
      const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
      const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
      evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
      fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
      assert.throws(
        () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
        new RegExp(`${mismatch}`),
      );
    } finally {
      if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
      else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
  }
});

test("mobile ENFORCE reuses a valid exact-candidate proof without rerunning Vitest", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-coverage-proof-");
  writeMobileProof(temporaryRoot, sha);
  let coverageCheckCalls = 0;
  const coverageCheck = (options) => {
    coverageCheckCalls += 1;
    assert.equal(options.paths.summary, path.join(temporaryRoot, sha, "mobile", "apps/mobile/coverage/coverage-summary.json"));
    return { enforcementStatus: "PASS" };
  };
  const first = runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    changedFiles: ["apps/mobile/src/screens/home.tsx"],
    policy: enforcedMobilePolicy(),
    coverageCheck,
  });
  const second = runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    changedFiles: ["apps/mobile/src/screens/home.tsx"],
    policy: enforcedMobilePolicy(),
    coverageCheck,
  });
  assert.equal(first.status, "PASS");
  assert.equal(second.status, "PASS");
  assert.equal(coverageCheckCalls, 2);
});

test("mobile ENFORCE passe par le checker réel au seuil exact", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-exact-threshold-");
  writeMobileProof(temporaryRoot, sha, { covered: 4, total: 5 });
  const result = runCoveragePublicationGate({
    repositoryRoot,
    candidateSha: sha,
    changedFiles: ["apps/mobile/src/screens/home.tsx"],
    policy: enforcedMobilePolicy(),
    coverageCheck: runCoverageCheck,
  });
  assert.equal(result.status, "PASS");
});

test("mobile publication rejects a proof presented for another candidate", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-stale-proof-");
  writeMobileProof(temporaryRoot, sha, { candidate: "f".repeat(40) });
  assert.throws(
    () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" }),
    /candidate mismatch|gitHead/,
  );
});

test("mobile publication requires a verified candidate identity", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-missing-identity-");
  writeMobileProof(temporaryRoot, sha);
  const proofPath = path.join(temporaryRoot, sha, "mobile", "coverage-publication-proof.json");
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  delete proof.candidateIdentity;
  fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
  assert.throws(
    () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" }),
    /Coverage mobile proof has no verified candidate identity/,
  );
});

test("mobile ENFORCE refuse une preuve absente ou incomplète", (t) => {
  const sha = candidateSha();
  createPublicationRoot(t, "cleanmymap-mobile-missing-proof-");
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      changedFiles: ["apps/mobile/src/screens/home.tsx"],
      policy: enforcedMobilePolicy(),
    }),
    /Coverage proof is missing/,
  );
});

test("mobile publication rejects an old report when its manifest is recreated for a new candidate", (t) => {
  const measuredSha = candidateSha();
  const presentedSha = execFileSync(gitExecutable(), ["rev-parse", "HEAD^"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-recreated-proof-");
  writeMobileProof(temporaryRoot, presentedSha, { candidate: measuredSha, proofCandidate: presentedSha });
  assert.throws(
    () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: presentedSha, scope: "mobile" }),
    /Coverage evidence mismatch: gitHead|candidate mismatch|not attached to the declared Git SHA/,
  );
});

test("mobile publication rejects altered LCOV, summary evidence, and configuration evidence", () => {
  const sha = candidateSha();
  for (const mutation of ["lcov", "evidence", "configuration"]) {
    const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-falsified-proof-"));
    const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
    try {
      writeMobileProof(temporaryRoot, sha);
      const scopeRoot = path.join(temporaryRoot, sha, "mobile");
      if (mutation === "lcov") {
        fs.appendFileSync(path.join(scopeRoot, "apps/mobile/coverage/lcov.info"), "TN:changed\n", "utf8");
      } else {
        const evidencePath = path.join(scopeRoot, "apps/mobile/coverage/coverage-evidence.json");
        const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
        evidence[mutation === "configuration" ? "configurationFingerprint" : "summarySha256"] = "f".repeat(64);
        fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");
        const proofPath = path.join(scopeRoot, "coverage-publication-proof.json");
        const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
        const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
        evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
        fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
      }
      assert.throws(
        () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" }),
        mutation === "lcov" ? /missing, changed, or falsified/ : new RegExp(mutation === "configuration" ? "configurationFingerprint" : "summarySha256"),
      );
    } finally {
      if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
      else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
  }
});

test("mobile ENFORCE bloque un verdict sous le seuil même avec une preuve valide", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-under-threshold-");
  writeMobileProof(temporaryRoot, sha, { covered: 3, total: 5 });
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      changedFiles: ["apps/mobile/src/screens/home.tsx"],
      policy: enforcedMobilePolicy(),
      coverageCheck: runCoverageCheck,
    }),
    /Coverage ENFORCE failed for mobile/,
  );
});

test("web coverage publication proof includes and validates coverage-final.json when evidenceVersion >= 4", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-web-coverage-final-");
  writeWebProof(temporaryRoot, sha);
  const scopeRoot = path.join(temporaryRoot, sha, "web");
  const coverageFinalRel = "apps/web/coverage/coverage-final.json";
  const coverageFinalPath = path.join(scopeRoot, coverageFinalRel);
  fs.writeFileSync(coverageFinalPath, JSON.stringify({ "apps/web/src/lib/authz.ts": { path: "apps/web/src/lib/authz.ts" } }), "utf8");
  const evidencePath = path.join(scopeRoot, "apps/web/coverage/coverage-evidence.json");
  const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  evidence.schemaVersion = 4;
  evidence.evidenceVersion = 4;
  evidence.coverageFinalPath = coverageFinalRel;
  evidence.coverageFinalSha256 = computeCoverageFileHash(coverageFinalPath);
  fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");

  const proofPath = path.join(scopeRoot, "coverage-publication-proof.json");
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
  evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
  proof.reports.push({
    source: coverageFinalRel,
    path: coverageFinalRel,
    sha256: createHash("sha256").update(fs.readFileSync(coverageFinalPath)).digest("hex"),
  });
  fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");

  const validated = validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" });
  assert.equal(validated.proof.reports.some((report) => report.source === coverageFinalRel), true);
});

test("mobile coverage publication proof includes and validates coverage-final.json when evidenceVersion >= 4", (t) => {
  const sha = candidateSha();
  const temporaryRoot = createPublicationRoot(t, "cleanmymap-mobile-coverage-final-");
  writeMobileProof(temporaryRoot, sha);
  const scopeRoot = path.join(temporaryRoot, sha, "mobile");
  const coverageFinalRel = "apps/mobile/coverage/coverage-final.json";
  const coverageFinalPath = path.join(scopeRoot, coverageFinalRel);
  fs.writeFileSync(coverageFinalPath, JSON.stringify({ "apps/mobile/src/screens/home.tsx": { path: "apps/mobile/src/screens/home.tsx" } }), "utf8");
  const evidencePath = path.join(scopeRoot, "apps/mobile/coverage/coverage-evidence.json");
  const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  evidence.schemaVersion = 4;
  evidence.evidenceVersion = 4;
  evidence.coverageFinalPath = coverageFinalRel;
  evidence.coverageFinalSha256 = computeCoverageFileHash(coverageFinalPath);
  fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");

  const proofPath = path.join(scopeRoot, "coverage-publication-proof.json");
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
  evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
  proof.reports.push({
    source: coverageFinalRel,
    path: coverageFinalRel,
    sha256: createHash("sha256").update(fs.readFileSync(coverageFinalPath)).digest("hex"),
  });
  fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");

  const validated = validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" });
  assert.equal(validated.proof.reports.some((report) => report.source === coverageFinalRel), true);
});