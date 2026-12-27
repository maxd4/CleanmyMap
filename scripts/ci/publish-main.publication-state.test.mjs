import * as support from "./publish-main.test-support.mjs";
const { assert, execFileSync, spawn, spawnSync, fs, os, path, test, captureWorktreeCandidate, commitCandidateImpl, diagnosePhantomCallerIndexDeletions, makeCandidateRevalidationError, publishMainImpl, preserveCallerIndexBeforeRecovery, runCandidateCoverageGate, validatePushBypassAcknowledgement, verifyCallerIndexRecoverySnapshot, acquirePublicationFinalizationLock, verifyGitHubPushAuthorization, removePathWithRetry, prepareCommitAttributionIntent, readCommitAttributionIntent, readCommitProvenance, readPublicationQueue, recoverPostCommitAttribution, reservePublicationAttempt, commitCandidate, fixtureRepository, exactCandidatePatch, captureCandidate, fakeGit, publishMain, pushCalls } = support;

test("keeps the first attributed candidate when a later local writer advances before publication", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", foreign: "candidate" },
    onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
    },
  });
  const result = await publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} });
  assert.equal(result, "candidate");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "foreign:refs/heads/main"]]);
});

test("rejects an unattested remote descendant after a successful push before checkout reconciliation", async () => {
  const fake = fakeGit({ parents: { candidate: "base", foreign: "candidate" }, onPush: ({ state }) => { state.remote = "foreign"; } });
  const verified = [];
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAttributions: ({ remoteSha, candidateSha }) => {
      verified.push([remoteSha, candidateSha]);
      if (remoteSha === "candidate" && candidateSha === "foreign") throw new Error("FOREIGN_UNATTESTED");
    },
    acquireFinalizationLock: () => ({ token: "test", nested: true, release() {} }),
  }), /FOREIGN_UNATTESTED/);
  assert.ok(verified.some(([base, tip]) => base === "candidate" && tip === "foreign"));
  assert.equal(fake.state.local, "candidate");
  assert.equal(fake.calls.some((args) => args[0] === "update-ref"), false);
});

test("DEPLOY refuses a substituted local descendant even with an unchanged remote base", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", foreign: "candidate" },
    onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
    },
  });
  await assert.rejects(publishMain({ runGitCommand: fake.runGitCommand, expectedRemoteSha: "base", expectedCandidateSha: "candidate", sleep: async () => {} }), /DEPLOY.*CANDIDATE|validated DEPLOY candidate/i);
  assert.equal(pushCalls(fake).length, 0);
});

test("publication retry exhaustion survives a new publisher invocation", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-publish-budget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fake = fakeGit({ pushResults: [{ status: 1, stdout: "", stderr: "rejected non-fast-forward" }] });
  const options = { repositoryRoot: root, runGitCommand: fake.runGitCommand, maxAttempts: 2, sleep: async () => {}, reserveAttempt: reservePublicationAttempt };
  await assert.rejects(publishMain(options), /failed|exhausted|budget/i);
  assert.equal(pushCalls(fake).length, 2);
  await assert.rejects(publishMain(options), /budget|exhausted/i);
  assert.equal(pushCalls(fake).length, 2, "restarting the command must not reset the budget");
});

test("publication retry exhaustion survives foreign remote base advances across invocations", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-publish-foreign-budget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = fakeGit({ remote: "base-1", parents: { candidate: "base-1" }, pushResults: [{ status: 1, stdout: "", stderr: "rejected non-fast-forward" }] });
  const options = { repositoryRoot: root, attributedCandidateSha: "candidate", runGitCommand: first.runGitCommand, maxAttempts: 2, sleep: async () => {}, reserveAttempt: reservePublicationAttempt };
  await assert.rejects(publishMain(options), /failed|exhausted|budget/i);
  assert.equal(pushCalls(first).length, 2);

  const second = fakeGit({ remote: "base-2", parents: { candidate: "base-2" } });
  await assert.rejects(publishMain({ ...options, runGitCommand: second.runGitCommand }), /PUBLISH_ATTEMPT_BUDGET_EXHAUSTED/);
  assert.equal(pushCalls(second).length, 0, "a foreign remote base advance must not reset the lot push budget");
});

test("reconciliation retry exhaustion survives restarting before any push", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reconcile-budget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fake = fakeGit({ pushResults: [{ status: 1, stderr: "permission denied" }], parents: { candidate: "base", foreign: "candidate" }, onFetch: ({ fetchCount, state }) => {
    if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
  } });
  const options = { repositoryRoot: root, runGitCommand: fake.runGitCommand, maxAttempts: 2, reserveAttempt: reservePublicationAttempt };
  await assert.rejects(publishMain(options), /permission denied/);
  assert.equal(pushCalls(fake).length, 1);
  const restarted = fakeGit({ local: "foreign", parents: { candidate: "base", foreign: "candidate", next: "foreign" }, onFetch: ({ fetchCount, state }) => {
    if (fetchCount === 2) { state.local = "next"; state.branch = "next"; }
  } });
  await assert.rejects(publishMain({ ...options, runGitCommand: restarted.runGitCommand }), /PUBLISH_ATTEMPT_BUDGET_EXHAUSTED/);
  assert.equal(pushCalls(restarted).length, 0);
});

test("refuses an unverified local advance and a divergent local replacement", async () => {
  for (const [foreign, parent] of [["foreign", "candidate"], ["foreign", "other"]]) {
    const fake = fakeGit({ parents: { candidate: "base", [foreign]: parent }, onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) { state.local = foreign; state.branch = foreign; }
    } });
    await assert.rejects(publishMain({ runGitCommand: fake.runGitCommand, verifyAttributions: ({ remoteSha, candidateSha }) => {
      if (remoteSha === "candidate" && candidateSha === foreign) throw new Error("LOCAL_UNATTESTED");
    } }), /LOCAL_UNATTESTED|PUBLISH_LOCAL_CANDIDATE_DIVERGED/);
    assert.equal(pushCalls(fake).length, 0);
  }
});

test("explicit attributed identity survives an already published foreign descendant", async () => {
  const fake = fakeGit({ local: "foreign", remote: "foreign", parents: { candidate: "base", foreign: "candidate" } });
  const result = await publishMain({ runGitCommand: fake.runGitCommand, attributedCandidateSha: "candidate" });
  assert.equal(result, "candidate");
  assert.equal(pushCalls(fake).length, 0);
});

test("keeps the task identity when a foreign technical candidate is published during finalization", async () => {
  const fake = fakeGit({ parents: { candidate: "base", foreign: "candidate" }, onFetch: ({ fetchCount, state }) => {
    if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
    if (fetchCount === 4) state.remote = "foreign";
  } });
  assert.equal(await publishMain({ runGitCommand: fake.runGitCommand }), "candidate");
  assert.equal(pushCalls(fake).length, 0);
});

test("DEPLOY refuses a validated prefix substitution", async () => {
  const fake = fakeGit({ parents: { candidate: "prior", prior: "base" } });
  await assert.rejects(publishMain({ runGitCommand: fake.runGitCommand, expectedRemoteSha: "base", expectedCandidateSha: "candidate",
    coverageGate: () => ({ publishCandidateSha: "prior" }) }), /DEPLOY_CANDIDATE_CHANGED/);
  assert.equal(pushCalls(fake).length, 0);
});

test("publishes exactly the immutable candidate SHA with an explicit refspec", async () => {
  const fake = fakeGit({
    local: "candidate",
    remote: "base",
    parents: { candidate: "base" },
  });

  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    backoffMs: 1,
    acquireFinalizationLock: () => ({ token: "immutable-candidate-test", nested: false, release() {} }),
  });

  assert.equal(published, "candidate");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.equal(fake.state.local, "candidate");
  assert.equal(fake.state.remote, "candidate");
  assert.equal(fake.calls.some((args) => ["reset", "stash", "clean"].includes(args[0])), false);
});

test("keeps state-machine fixtures independent from attribution while preserving validation failures", async () => {
  const noAllowlist = fakeGit();
  const published = await publishMain({ runGitCommand: noAllowlist.runGitCommand, sleep: async () => {} });
  assert.equal(published, "candidate");
  assert.equal(pushCalls(noAllowlist).length, 1);
  const foreign = fakeGit({ commitFiles: { candidate: ["AGENTS.md", "foreign.txt"] } });
  const publishedForeign = await publishMain({ runGitCommand: foreign.runGitCommand, sleep: async () => {} });
  assert.equal(publishedForeign, "candidate");
  assert.equal(pushCalls(foreign).length, 1);
  const invalid = fakeGit();
  await assert.rejects(publishMain({ runGitCommand: invalid.runGitCommand, coverageGate: () => { throw new Error("SECURITY_VALIDATION_FAILED: fixture"); }, sleep: async () => {} }), /SECURITY_VALIDATION_FAILED/);
  assert.equal(pushCalls(invalid).length, 0);
});

test("refuses the real publication path when a candidate commit has no attestation", async () => {
  const root = fixtureRepository();
  const remote = `${root}-origin.git`;
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", remote]);
    execFileSync("git", ["remote", "add", "origin", remote], { cwd: root });
    execFileSync("git", ["push", "--quiet", "-u", "origin", "main"], { cwd: root });
    const emptyHooks = path.join(root, "empty-hooks");
    fs.mkdirSync(emptyHooks);
    execFileSync("git", ["config", "core.hooksPath", emptyHooks], { cwd: root });
    const publishedBase = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    fs.writeFileSync(path.join(root, "apps", "web", "src", "unattested.ts"), "export const value = true;\n");
    execFileSync("git", ["add", "--", "apps/web/src/unattested.ts"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "unattested candidate"], { cwd: root });
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const parentSha = execFileSync("git", ["rev-parse", `${candidateSha}^`], { cwd: root, encoding: "utf8" }).trim();
    const treeSha = execFileSync("git", ["rev-parse", `${candidateSha}^{tree}`], { cwd: root, encoding: "utf8" }).trim();
    assert.throws(() => prepareCommitAttributionIntent({
      repositoryRoot: root,
      parentSha,
      treeSha,
      files: ["apps/web/src/unattested.ts"],
      scope: "retroactive fixture",
    }), /PUBLISH_ATTRIBUTION_INTENT_LATE/);

    await assert.rejects(
      publishMainImpl({
        repositoryRoot: root,
        runGitCommand: (args) => {
          const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
          return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
        },
        verifyAuthorization: async () => ({ login: "publisher" }),
        acquireFinalizationLock: () => ({ token: "unattested-candidate", nested: false, release() {} }),
      }),
      /PUBLISH_ATTRIBUTION_MISSING:.*Local chain origin\/main\.\.main .*no fully attested prefix.*Do not fabricate a retroactive attestation.*recover:unpublished-chain.*--dry-run/s,
    );

    assert.equal(execFileSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main"], { encoding: "utf8" }).trim(), publishedBase);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidateSha);
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remote, { recursive: true });
  }
});

test("real publisher pushes two attested commits and preserves the unattested descendant", async (t) => {
  const root = fixtureRepository();
  const remote = `${root}-origin.git`;
  t.after(() => {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remote, { recursive: true });
  });
  execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", remote]);
  execFileSync("git", ["remote", "add", "origin", remote], { cwd: root });
  execFileSync("git", ["push", "--quiet", "-u", "origin", "main"], { cwd: root });
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  fs.writeFileSync(path.join(root, "apps", "web", "src", "attested-one.ts"), "export const value = 'first';\n");
  const firstCandidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/attested-one.ts"] });
  const { commitSha: firstAttested } = commitCandidate({ repositoryRoot: root, candidate: firstCandidate, commitMessage: "first attested lot", runPreCommit: false });
  firstCandidate.cleanup();
  fs.writeFileSync(path.join(root, "apps", "web", "src", "attested-two.ts"), "export const value = 'second';\n");
  const secondCandidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/attested-two.ts"] });
  const { commitSha: attestedPrefix } = commitCandidate({ repositoryRoot: root, candidate: secondCandidate, commitMessage: "second attested lot", runPreCommit: false });
  secondCandidate.cleanup();

  fs.writeFileSync(path.join(root, "unattested.md"), "created without a pre-commit intent\n");
  execFileSync("git", ["add", "--", "unattested.md"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "unattested descendant"], { cwd: root });
  const unattestedTip = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const runGitCommand = (args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
    return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };

  const published = await publishMainImpl({
    repositoryRoot: root,
    runGitCommand,
    verifyAuthorization: async () => ({ login: "publisher" }),
    acquireFinalizationLock: () => ({ token: "real-prefix-attribution-test", nested: false, release() {} }),
    sleep: async () => {},
    log: () => {},
  });

  const remoteTip = execFileSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main"], { encoding: "utf8" }).trim();
  assert.equal(published, attestedPrefix);
  assert.equal(remoteTip, attestedPrefix);
  assert.doesNotThrow(() => execFileSync("git", ["merge-base", "--is-ancestor", firstAttested, remoteTip], { cwd: root, stdio: "ignore" }));
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), unattestedTip);
  assert.doesNotThrow(() => execFileSync("git", ["merge-base", "--is-ancestor", baseSha, remoteTip], { cwd: root, stdio: "ignore" }));
  assert.notEqual(remoteTip, unattestedTip);
});

test("secondary provenance projection failures do not undo a successful push", async () => {
  const fake = fakeGit();
  const result = await publishMain({
    repositoryRoot: path.join(os.tmpdir(), "missing-cleanmymap-attribution-repository"),
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => ({ login: "publisher" }),
    sleep: async () => {},
    log: () => {},
  });
  assert.equal(result, "candidate");
  assert.equal(pushCalls(fake).length, 1);
});

test("authenticates the effective push URL instead of the fetch URL", async () => {
  const fake = fakeGit({ pushDestinations: ["https://github.com/another-owner/another-repo.git"] });
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: verifyGitHubPushAuthorization,
    sleep: async () => {},
  }), /PUBLISH_AUTH_REMOTE_UNSUPPORTED/);
  assert.ok(fake.calls.some((args) => args.join(" ") === "remote get-url --push --all origin"));
  assert.equal(pushCalls(fake).length, 0);
});

test("blocks if the effective push destination changes during authorization", async () => {
  const fake = fakeGit({
    pushDestinations: (read) => [read === 1
      ? "https://github.com/maxd4/CleanMyMap.git"
      : "https://github.com/another-owner/another-repo.git"],
  });
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
  }), /PUBLISH_PUSH_DESTINATION_CHANGED/);
  assert.equal(pushCalls(fake).length, 0);
});

test("refuses multiple effective push destinations before authorization or push", async () => {
  const fake = fakeGit({
    pushDestinations: [
      "https://github.com/maxd4/CleanMyMap.git",
      "https://github.com/mirror/CleanMyMap.git",
    ],
  });
  let authorizationCalls = 0;
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => { authorizationCalls += 1; },
  }), /PUBLISH_PUSH_DESTINATION_AMBIGUOUS/);
  assert.equal(authorizationCalls, 0);
  assert.equal(pushCalls(fake).length, 0);
});

test("publishes validated commits from multiple writers using Git object paths", async () => {
  const fake = fakeGit({ parents: { first: "base", second: "first", candidate: "second" }, changedFiles: [], commitFiles: { first: ["AGENTS.md"], second: ["CHATGPT.md"], candidate: ["scripts/AGENTS.md"] } });
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
  });

  assert.equal(published, "candidate");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.equal(fake.calls.filter((args) => args[0] === "diff-tree").length, 0);
});

test("inspects every real commit so a foreign add-then-delete cannot disappear from the net diff", async () => {
  const root = fixtureRepository();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-origin-"));
  const origin = path.join(bare, "origin.git");
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", origin]);
    git(["remote", "add", "origin", origin]);
    git(["push", "--quiet", "-u", "origin", "main"]);
    const remoteSha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, "lot-a.md"), "lot a\n");
    git(["add", "--", "lot-a.md"]);
    git(["commit", "--quiet", "-m", "lot A"]);
    const lotASha = git(["rev-parse", "HEAD"]);
    assert.equal(git(["diff-tree", "--no-commit-id", "--name-only", "-r", lotASha]), "lot-a.md");
    fs.writeFileSync(path.join(root, "foreign.txt"), "temporary foreign change\n");
    git(["add", "--", "foreign.txt"]);
    git(["commit", "--quiet", "-m", "foreign add"]);
    const foreignSha = git(["rev-parse", "HEAD"]);
    assert.equal(git(["diff-tree", "--no-commit-id", "--name-only", "-r", foreignSha]), "foreign.txt");
    fs.rmSync(path.join(root, "foreign.txt"));
    fs.writeFileSync(path.join(root, "lot-b.md"), "lot b\n");
    git(["add", "--", "lot-b.md"]);
    git(["add", "-u", "--", "foreign.txt"]);
    git(["commit", "--quiet", "-m", "lot B and foreign revert"]);
    const lotBSha = git(["rev-parse", "HEAD"]);
    assert.equal(git(["diff", "--name-only", `${remoteSha}..${lotBSha}`]).includes("foreign.txt"), false);

    const runGitCommand = (args) => {
      const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
      return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    const published = await publishMain({
      runGitCommand,
      verifyAuthorization: async () => ({ login: "publisher" }),
      sleep: async () => {},
    });
    assert.equal(published, lotBSha);
    assert.equal(git(["rev-parse", "origin/main"]), lotBSha);
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(bare, { recursive: true });
  }
});

test("records already converged refs without issuing an empty push", async () => {
  const fake = fakeGit({ local: "base", remote: "base", parents: { base: "root" } });
  let authorizationCalls = 0;
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    expectedRemoteSha: "outdated-reference",
    verifyAuthorization: async () => { authorizationCalls += 1; },
  });

  assert.equal(published, "base");
  assert.equal(pushCalls(fake).length, 0);
  assert.equal(fake.calls.filter((args) => args[0] === "fetch").length, 1);
  assert.equal(authorizationCalls, 0);
});

test("ignores an attribution whose commit is already behind the fetched remote", async () => {
  const fake = fakeGit({ local: "candidate", remote: "published", parents: { candidate: "published" } });
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => ({ login: "publisher" }),
    sleep: async () => {},
  });
  assert.equal(published, "candidate");
  assert.equal(pushCalls(fake).length, 1);
});

test("publishes when supplementary coverage is blocked and preserves actual failures", async () => {
  const fake = fakeGit({
    local: "candidate",
    remote: "base",
    parents: { candidate: "base" },
  });
  let gateCalls = 0;
  const messages = [];

  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    log: (message) => messages.push(message),
    verifyAuthorization: async () => ({ login: "publisher" }),
    coverageGate: ({ candidateSha, baseRef }) => {
      gateCalls += 1;
      assert.equal(candidateSha, "candidate");
      assert.equal(baseRef, "base");
      throw new Error("Coverage proof is missing for enforced web scope.");
    },
  });
  assert.equal(published, "candidate");
  assert.equal(gateCalls, 1);
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.ok(messages.some((message) => message.includes("PUBLISH_VALIDATION_BLOCKED")));

  const failed = fakeGit({ local: "candidate", remote: "base", parents: { candidate: "base" } });
  await assert.rejects(
    publishMain({
      runGitCommand: failed.runGitCommand,
      sleep: async () => {},
      verifyAuthorization: async () => ({ login: "publisher" }),
      coverageGate: () => { throw new Error("FAIL: changed behavior assertion failed"); },
    }),
    /FAIL: changed behavior assertion failed/,
  );
  assert.equal(pushCalls(failed).length, 0);
});

test("publisher runs final-candidate coverage with the exact base and candidate", () => {
  const calls = [];
  const result = runCandidateCoverageGate({
    candidateSha: "final-candidate-sha",
    baseRef: "origin-base-sha",
    repositoryRoot: "C:/repo",
    runCommand: (_command, args, options) => {
      calls.push({ args, options });
      if (args[0].endsWith("coverage-publication.mjs") && args.includes("--print-web-runtime-files")) {
        return { status: 0, stdout: '["apps/web/src/lib/example.ts"]', stderr: "" };
      }
      return { status: 0, stdout: "", stderr: "" };
    },
  });
  assert.deepEqual(result, {
    candidateSha: "final-candidate-sha",
    baseRef: "origin-base-sha",
    files: ["apps/web/src/lib/example.ts"],
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ args }) => args.some((arg) => arg === "--candidate-ref=final-candidate-sha" || arg === "--ref=final-candidate-sha")));
  assert.ok(calls.every(({ args }) => args.some((arg) => arg === "--base-ref=origin-base-sha")));
  assert.ok(calls[1].args.join(" ").includes("run-targeted-web-coverage.mjs"));
  assert.equal(calls[0].options.env.CMM_COVERAGE_BASE_SHA, "origin-base-sha");
});

test("publisher refuses a failed final candidate coverage run", () => {
  let calls = 0;
  assert.throws(() => runCandidateCoverageGate({
    candidateSha: "undercovered-final",
    baseRef: "base",
    runCommand: (_command, args) => {
      calls += 1;
      return args.includes("--print-web-runtime-files")
        ? { status: 0, stdout: '["apps/web/src/secret.ts"]', stderr: "" }
        : { status: 1, stdout: "COVERAGE_PUBLICATION_GATE_BLOCKED", stderr: "" };
    },
  }), /Final candidate behavioral and V8 validation failed/);
  assert.equal(calls, 2);
});

test("publisher does not scan historical prefixes after infrastructure failures", () => {
  let calls = 0;
  assert.throws(() => runCandidateCoverageGate({
    candidateSha: "infra-failure-candidate",
    baseRef: "base",
    runCommand: (_command, args) => {
      calls += 1;
      return args.includes("--print-web-runtime-files")
        ? { status: 0, stdout: '["apps/web/src/example.ts"]', stderr: "" }
        : { status: 1, stdout: "HOST_ENVIRONMENT: network unavailable", stderr: "" };
    },
  }), /HOST_ENVIRONMENT: network unavailable/);
  assert.equal(calls, 2, "scope and candidate checks run, historical prefixes are skipped");
});

test("publishes independent same-file hunks and leaves the failing descendant local", async () => {
  const fake = fakeGit({
    local: "tip",
    parents: { first: "base", good: "first", blocked: "good", tip: "blocked" },
    commitFiles: { first: ["apps/web/src/page.tsx"], good: ["apps/web/src/page.tsx"], blocked: ["apps/web/src/page.tsx"], tip: ["scripts/AGENTS.md"] },
  });
  const validated = [];
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    coverageGate: ({ candidateSha }) => {
      validated.push(candidateSha);
      if (candidateSha === "tip") return { publishCandidateSha: "good" };
      throw new Error("must not revalidate a selected prefix");
    },
    verifyAuthorization: async ({ candidateSha }) => ({ login: "publisher", candidateSha }),
    sleep: async () => {},
  });

  assert.equal(published, "good");
  assert.deepEqual(validated, ["tip"]);
  assert.deepEqual(pushCalls(fake), [["push", "origin", "good:refs/heads/main"]]);
  assert.equal(fake.state.local, "tip");
  assert.equal(fake.state.branch, "tip");
  assert.equal(fake.state.remote, "good");
});

test("candidate gate stops at the first failing prefix and keeps later commits out", () => {
  const root = fixtureRepository();
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const base = git(["rev-parse", "HEAD"]);
  const commit = (file, contents, message) => {
    const absolute = path.join(root, ...file.split("/"));
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, contents);
    execFileSync("git", ["add", "--", file], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", message], { cwd: root });
    return git(["rev-parse", "HEAD"]);
  };
  const valid = commit("docs.md", "valid\n", "valid lot");
  const secondValid = commit("docs-2.md", "another valid lot\n", "second valid lot");
  const blocked = commit("apps/web/src/page.tsx", "export const value = 'blocked';\n", "blocked lot");
  const tip = commit("tail.md", "later\n", "later lot");
  const checked = [];
  const runCommand = (_executable, args) => {
    const refArgument = args.find((argument) => argument.startsWith("--candidate-ref=") || argument.startsWith("--ref="));
    const ref = refArgument.slice(refArgument.indexOf("=") + 1);
    checked.push(ref);
    const isScope = args.includes("--print-web-runtime-files");
    if (isScope) return { status: 0, stdout: JSON.stringify(ref === valid ? [] : ["apps/web/src/page.tsx"]), stderr: "" };
    const isBehavioral = args.includes("scripts/ci/run-dynamic-candidate-check.mjs");
    return { status: isBehavioral && (ref === blocked || ref === tip) ? 1 : 0, stdout: "", stderr: "" };
  };

  const result = runCandidateCoverageGate({ candidateSha: tip, baseRef: base, repositoryRoot: root, runCommand });
  assert.equal(result.publishCandidateSha, secondValid);
  assert.equal(result.blockedCandidateSha, tip);
  assert.equal(result.blockedAtSha, blocked);
  assert.ok(checked.includes(secondValid));
  assert.ok(checked.includes(blocked));
  assert.equal(checked.includes(valid), false, "the newest passing prefix makes validation of its ancestors unnecessary");
  assert.equal(checked.filter((sha) => sha === tip).length, 2);
  assert.equal(git(["rev-parse", "HEAD"]), tip);
  fs.rmSync(root, { recursive: true, force: true });
});

test("accepts only the configured main update bypass and still verifies convergence", async () => {
  let authorizationCalls = 0;
  const fake = fakeGit({
    pushResults: [{ status: 0, stdout: "remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref.", stderr: "" }],
    onPush: () => assert.equal(authorizationCalls, 1, "authorization must be verified before push"),
  });
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    verifyAuthorization: async ({ pushUrl, targetRef }) => {
      authorizationCalls += 1;
      assert.equal(pushUrl, "https://github.com/maxd4/CleanMyMap.git");
      assert.equal(targetRef, "refs/heads/main");
    },
  });
  assert.equal(published, "candidate");
  assert.equal(fake.state.remote, "candidate");
  assert.equal(authorizationCalls, 1);
});

test("authorization failure blocks before any effective push", async () => {
  const fake = fakeGit();
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => { throw new Error("PUBLISH_AUTH_UPDATE_BYPASS_UNAUTHORIZED:25034548"); },
  }), /PUBLISH_AUTH_UPDATE_BYPASS_UNAUTHORIZED/);
  assert.equal(pushCalls(fake).length, 0);
});

test("rejects bypass acknowledgements for another rule, another ref, or additional violations", () => {
  assert.equal(validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref."), true);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot delete this branch."), /PUSH_BYPASS_UNEXPECTED_RULES/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref.\nremote: - Required status check failed."), /PUSH_BYPASS_UNEXPECTED_RULES/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/other:\nremote: - Cannot update this protected ref."), /PUSH_BYPASS_UNEXPECTED_REF/);
  assert.throws(() => validatePushBypassAcknowledgement("Bypassed rule violations for refs/heads/main"), /PUSH_BYPASS_MALFORMED/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: no violation details"), /PUSH_BYPASS_UNEXPECTED_RULES/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref.\nremote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref."), /PUSH_BYPASS_MALFORMED/);
});

test("blocks a new local commit created between candidate capture and push", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", local2: "candidate" },
    onHeadRead: ({ headReads, state }) => {
      if (headReads === 2) {
        state.local = "local2";
        state.branch = "local2";
      }
    },
  });

  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }),
    /Local main changed immediately before push.*candidate candidate.*Reconcile/,
  );
  assert.equal(pushCalls(fake).length, 0);
});

test("recognizes publication without touching a new local commit created after push", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", local2: "candidate" },
    onPush: ({ state }) => {
      state.local = "local2";
      state.branch = "local2";
    },
  });

  assert.equal(await publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }), "candidate");
  assert.equal(fake.state.local, "local2");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
});

test("reconciles a compatible remote fast-forward after the candidate push", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", remote2: "candidate" },
    onPush: ({ state }) => {
      state.remote = "remote2";
    },
  });

  const validated = [];
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    coverageGate: ({ candidateSha }) => { validated.push(candidateSha); },
    sleep: async () => {},
    backoffMs: 1,
    acquireFinalizationLock: () => ({ token: "post-push-fast-forward-test", nested: true, release() {} }),
  });

  assert.equal(published, "candidate", "the task result remains its attributed candidate after a foreign descendant is reconciled");
  assert.deepEqual(validated, ["candidate"], "a compatible foreign advancement does not rerun candidate validation");
  assert.equal(fake.state.local, "remote2");
  assert.equal(fake.state.remote, "remote2");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.ok(fake.calls.some((args) => args[0] === "update-ref" && args[1] === "refs/heads/main"));
});

test("recognizes an already published task candidate beneath repeated compatible remote advances", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", remote2: "candidate", remote3: "remote2" },
    onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) state.remote = "remote2";
      if (fetchCount === 3) state.remote = "remote3";
    },
  });
  const validated = [];
  const result = await publishMain({
    runGitCommand: fake.runGitCommand,
    coverageGate: ({ candidateSha }) => { validated.push(candidateSha); },
    sleep: async () => {},
    acquireFinalizationLock: () => ({ token: "pre-push-advance-test", nested: true, release() {} }),
  });
  assert.equal(result, "candidate");
  assert.equal(fake.state.local, "remote3");
  assert.equal(fake.state.remote, "remote3");
  assert.deepEqual(validated, ["candidate"]);
  assert.equal(pushCalls(fake).length, 0);
});

test("stops after the configured transient push attempts are exhausted", async () => {
  const fake = fakeGit({
    pushResults: [
      { status: 1, stdout: "", stderr: "rejected non-fast-forward" },
      { status: 1, stdout: "", stderr: "rejected non-fast-forward" },
    ],
  });
  let sleeps = 0;
  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, maxAttempts: 2, sleep: async () => { sleeps += 1; } }),
    /Publication retries exhausted|git push candidate candidate:refs\/heads\/main failed/,
  );
  assert.equal(pushCalls(fake).length, 2);
  assert.equal(sleeps, 1);
  assert.equal(fake.state.remote, "base");
});

test("keeps bounded retries for a transient concurrent push rejection", async () => {
  const fake = fakeGit({
    pushResults: [
      { status: 1, stdout: "", stderr: "rejected non-fast-forward" },
      { status: 0, stdout: "", stderr: "" },
    ],
  });

  let locked = false;
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => { assert.equal(locked, false, "retry backoff must not hold finalization lock"); },
    backoffMs: 1,
    acquireFinalizationLock: () => {
      locked = true;
      return { token: "retry-lock-token", release: () => { locked = false; } };
    },
  });

  assert.equal(published, "candidate");
  assert.deepEqual(pushCalls(fake), [
    ["push", "origin", "candidate:refs/heads/main"],
    ["push", "origin", "candidate:refs/heads/main"],
  ]);
  assert.equal(fake.calls.filter((args) => args[0] === "fetch").length, 5);
});

test("revalidates a compatible local advance while keeping the attributed candidate", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", local2: "candidate" },
    onHeadRead: ({ headReads, state }) => {
      if (headReads === 3) {
        state.local = "local2";
        state.branch = "local2";
      }
    },
  });

  const validatedCandidates = [];
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    backoffMs: 1,
    coverageGate: ({ candidateSha }) => {
      validatedCandidates.push(candidateSha);
    },
    attributedCandidateSha: "candidate",
  });
  assert.equal(published, "candidate");
  assert.deepEqual(validatedCandidates, ["candidate", "local2"]);
  assert.deepEqual(pushCalls(fake), [["push", "origin", "local2:refs/heads/main"]]);
});

test("runs behavioral and authorization checks before acquiring the finalization lock", async () => {
  const fake = fakeGit();
  let locked = false;
  const callsUnderLock = [];
  const published = await publishMain({
    runGitCommand: (args) => {
      if (locked) callsUnderLock.push(args[0]);
      return fake.runGitCommand(args);
    },
    attributedCommits: [{ commitSha: "candidate", files: ["AGENTS.md"] }],
    coverageGate: () => assert.equal(locked, false, "long validation must not hold finalization lock"),
    verifyAuthorization: async () => {
      assert.equal(locked, false, "remote authorization checks must not hold finalization lock");
      return { login: "publisher" };
    },
    acquireFinalizationLock: () => {
      assert.equal(locked, false);
      locked = true;
      return { token: "test-finalization-token", release: () => { locked = false; } };
    },
  });

  assert.equal(published, "candidate");
  assert.equal(locked, false, "finalization lock is released after push verification");
  assert.ok(callsUnderLock.includes("fetch"));
  assert.ok(callsUnderLock.includes("push"));
});

test("reports content conflicts for divergent main without force-pushing", async () => {
  const fake = fakeGit({
    local: "candidate",
    remote: "diverged",
    parents: { candidate: "base", diverged: "base" },
  });

  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }),
    /PUBLISH_CONTENT_CONFLICT/,
  );
  assert.equal(pushCalls(fake).length, 0);
  assert.equal(fake.calls.some((args) => args.includes("--force")), false);
});

test("fast-forward reconciliation updates checkout and index while preserving unrelated work", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  let lockAcquisitions = 0;
  await publishMain({
    runGitCommand: fake.runGitCommand,
    attributedCommits: [{ commitSha: "remote", files: ["AGENTS.md"] }],
    acquireFinalizationLock: () => { lockAcquisitions += 1; return { token: "fast-forward-test", nested: false, release() {} }; },
  });
  assert.equal(lockAcquisitions, 1);
  assert.deepEqual(fake.state, { local: "remote", branch: "remote", remote: "remote" });
  assert.ok(fake.calls.some((args) => args[0] === "read-tree" && args[1] === "-m" && args[2] === "-u" && args[3] === "base" && args[4] === "remote"));
  assert.ok(fake.calls.some((args) => args[0] === "update-ref" && args[1] === "refs/heads/main"));
  assert.equal(fake.calls.some((args) => args[0] === "merge" && args[1] === "--ff-only"), false);
});

test("retries only an explicit transient index.lock failure during checkout reconciliation", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  let indexLockFailures = 0;
  await publishMain({
    runGitCommand: (args) => {
      if (args[0] === "read-tree" && indexLockFailures++ === 0) {
        return { status: 128, stdout: "", stderr: "fatal: Unable to create '.git/index.lock': File exists" };
      }
      return fake.runGitCommand(args);
    },
    attributedCommits: [{ commitSha: "remote", files: ["AGENTS.md"] }],
    acquireFinalizationLock: () => ({ token: "index-lock-retry-test", nested: false, release() {} }),
  });
  assert.equal(indexLockFailures, 2);
  assert.deepEqual(fake.state, { local: "remote", branch: "remote", remote: "remote" });
});

test("does not retry a semantic checkout conflict as an index lock contention", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  let readTreeCalls = 0;
  await assert.rejects(publishMain({
    runGitCommand: (args) => {
      if (args[0] === "read-tree") {
        readTreeCalls += 1;
        return { status: 1, stdout: "", stderr: "error: Your local changes would be overwritten by checkout." };
      }
      return fake.runGitCommand(args);
    },
    acquireFinalizationLock: () => ({ token: "semantic-conflict-test", nested: false, release() {} }),
  }), /PUBLISH_CHECKOUT_RECONCILIATION_FAILED/);
  assert.equal(readTreeCalls, 1);
  assert.deepEqual(fake.state, { local: "base", branch: "base", remote: "remote" });
});

test("recovers checkout and index when the main ref CAS loses to a compatible concurrent advance", async () => {
  const root = fixtureRepository();
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-cas-origin-"));
  const bare = path.join(remoteRoot, "origin.git");
  const remoteClone = path.join(remoteRoot, "writer");
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", bare]);
    execFileSync("git", ["remote", "add", "origin", bare], { cwd: root });
    execFileSync("git", ["push", "origin", "main"], { cwd: root });
    execFileSync("git", ["clone", "--quiet", bare, remoteClone]);
    execFileSync("git", ["config", "user.name", "Remote writer"], { cwd: remoteClone });
    execFileSync("git", ["config", "user.email", "remote@example.invalid"], { cwd: remoteClone });
    fs.writeFileSync(path.join(remoteClone, "remote.md"), "compatible remote change\n");
    execFileSync("git", ["add", "--", "remote.md"], { cwd: remoteClone });
    execFileSync("git", ["commit", "--quiet", "-m", "remote fast-forward"], { cwd: remoteClone });
    execFileSync("git", ["push", "origin", "main"], { cwd: remoteClone });

    let raced = false;
    let concurrentSha = "";
    const runGitCommand = (args) => {
      try {
        if (args[0] === "update-ref" && args[1] === "refs/heads/main" && !raced) {
          raced = true;
          execFileSync("git", ["fetch", "origin"], { cwd: root, stdio: "ignore" });
          const indexDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-cas-index-"));
          const indexPath = path.join(indexDirectory, "index");
          const gitEnv = { ...process.env, GIT_INDEX_FILE: indexPath };
          execFileSync("git", ["read-tree", args[2]], { cwd: root, env: gitEnv });
          const blobSha = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "compatible concurrent local advance\n", encoding: "utf8" }).trim();
          execFileSync("git", ["update-index", "--add", "--cacheinfo", "100644", blobSha, "cas-race.md"], { cwd: root, env: gitEnv });
          const treeSha = execFileSync("git", ["write-tree"], { cwd: root, env: gitEnv, encoding: "utf8" }).trim();
          concurrentSha = execFileSync("git", ["commit-tree", treeSha, "-p", args[2], "-m", "concurrent compatible local advance"], { cwd: root, encoding: "utf8" }).trim();
          removePathWithRetry(indexDirectory, { recursive: true });
          execFileSync("git", ["update-ref", "refs/heads/main", concurrentSha, args[3]], { cwd: root });
        }
        return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" };
      } catch (error) {
        return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" };
      }
    };

    await assert.rejects(publishMain({
      repositoryRoot: root,
      runGitCommand,
      acquireFinalizationLock: () => ({ token: "cas-recovery-test", nested: false, release() {} }),
    }), /Local main advanced during fast-forward; checkout and index were reconciled to/);

    assert.ok(raced, "the ref must advance after checkout materialization and before the expected-old-value update");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), concurrentSha);
    assert.equal(execFileSync("git", ["rev-parse", "refs/heads/main"], { cwd: root, encoding: "utf8" }).trim(), concurrentSha);
    assert.equal(execFileSync("git", ["write-tree"], { cwd: root, encoding: "utf8" }).trim(), execFileSync("git", ["rev-parse", `${concurrentSha}^{tree}`], { cwd: root, encoding: "utf8" }).trim());
    assert.equal(fs.readFileSync(path.join(root, "remote.md"), "utf8").replaceAll("\r\n", "\n"), "compatible remote change\n");
    assert.equal(fs.readFileSync(path.join(root, "cas-race.md"), "utf8").replaceAll("\r\n", "\n"), "compatible concurrent local advance\n");
    assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim(), "");
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remoteRoot, { recursive: true });
  }
});

test("fast-forward reconciliation refuses to mutate the shared checkout without its finalization lock", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand }),
    /PUBLISH_FINALIZATION_LOCK_REQUIRED/,
  );
  assert.deepEqual(fake.state, { local: "base", branch: "base", remote: "remote" });
  assert.equal(fake.calls.some((args) => args[0] === "read-tree"), false);
});

test("fast-forward materializes remote-only files without disturbing dirty local state or the next commit", async () => {
  const root = fixtureRepository();
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-ff-origin-"));
  const bare = path.join(remoteRoot, "origin.git");
  const remoteClone = path.join(remoteRoot, "writer");
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", bare]);
    execFileSync("git", ["remote", "add", "origin", bare], { cwd: root });
    execFileSync("git", ["push", "origin", "main"], { cwd: root });
    const taskCandidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    execFileSync("git", ["clone", "--quiet", bare, remoteClone]);
    execFileSync("git", ["config", "user.name", "Remote writer"], { cwd: remoteClone });
    execFileSync("git", ["config", "user.email", "remote@example.invalid"], { cwd: remoteClone });
    fs.writeFileSync(path.join(remoteClone, "remote.md"), "remote fast-forward lot\n");
    execFileSync("git", ["add", "remote.md"], { cwd: remoteClone });
    execFileSync("git", ["commit", "--quiet", "-m", "remote fast-forward lot"], { cwd: remoteClone });
    execFileSync("git", ["push", "origin", "main"], { cwd: remoteClone });
    fs.writeFileSync(path.join(root, "staged.txt"), "staged foreign\n");
    execFileSync("git", ["add", "--", "staged.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "README.md"), "unstaged foreign\n");
    fs.writeFileSync(path.join(root, "untracked.txt"), "untracked foreign\n");
    const runGitCommand = (args) => {
      try { return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    };

    const reconciled = await publishMain({
      repositoryRoot: root,
      runGitCommand,
      acquireFinalizationLock: () => ({ token: "fast-forward-integration-test", nested: false, release() {} }),
    });
    const remoteSha = execFileSync("git", ["rev-parse", "origin/main"], { cwd: root, encoding: "utf8" }).trim();
    assert.equal(reconciled, taskCandidateSha, "publisher reports the session candidate, not an unrelated remote descendant");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), remoteSha);
    assert.equal(fs.readFileSync(path.join(root, "remote.md"), "utf8").replaceAll("\r\n", "\n"), "remote fast-forward lot\n");
    const stagedPaths = execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: root, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    const unstagedPaths = execFileSync("git", ["diff", "--name-only"], { cwd: root, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    assert.deepEqual(stagedPaths, ["staged.txt"]);
    assert.deepEqual(unstagedPaths, ["README.md"]);
    assert.equal(execFileSync("git", ["ls-files", "--error-unmatch", "remote.md"], { cwd: root, encoding: "utf8" }).trim(), "remote.md");
    assert.equal(fs.readFileSync(path.join(root, "untracked.txt"), "utf8"), "untracked foreign\n");

    fs.writeFileSync(path.join(root, "follow-up.md"), "next local lot\n");
    const followUpIndex = path.join(root, ".git", "follow-up-index");
    const followUpEnv = { ...process.env, GIT_INDEX_FILE: followUpIndex };
    execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env: followUpEnv });
    execFileSync("git", ["add", "--", "follow-up.md"], { cwd: root, env: followUpEnv });
    execFileSync("git", ["commit", "--quiet", "-m", "follow up after fast-forward"], { cwd: root, env: followUpEnv });
    assert.equal(execFileSync("git", ["show", "HEAD:remote.md"], { cwd: root, encoding: "utf8" }).replaceAll("\r\n", "\n"), "remote fast-forward lot\n");
    assert.ok(execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: root, encoding: "utf8" }).includes("staged.txt"));
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remoteRoot, { recursive: true });
  }
});

test("refuses a merge candidate when the mandatory attribution registry is unavailable", async () => {
  const root = fixtureRepository();
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-origin-"));
  const bare = path.join(remoteRoot, "origin.git");
  const remoteClone = path.join(remoteRoot, "writer");
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", bare]);
    execFileSync("git", ["remote", "add", "origin", bare], { cwd: root });
    execFileSync("git", ["push", "origin", "main"], { cwd: root });
    execFileSync("git", ["clone", "--quiet", bare, remoteClone]);
    execFileSync("git", ["config", "user.name", "Remote writer"], { cwd: remoteClone });
    execFileSync("git", ["config", "user.email", "remote@example.invalid"], { cwd: remoteClone });
    fs.writeFileSync(path.join(remoteClone, "remote.md"), "remote lot\n");
    const candidateDirectory = path.join(remoteClone, "documentation", "specs", "pages-site-capture");
    fs.mkdirSync(path.join(candidateDirectory, "candidates"), { recursive: true });
    fs.writeFileSync(path.join(candidateDirectory, "README_CODEX.md"), "received candidate\n");
    fs.writeFileSync(path.join(candidateDirectory, "CANDIDATE.manifest.json"), "{}\n");
    fs.writeFileSync(path.join(candidateDirectory, "candidates", "pages-site-1-tooling.patch"), "+ \n");
    execFileSync("git", ["add", "--", "remote.md", "documentation/specs/pages-site-capture"], { cwd: remoteClone });
    execFileSync("git", ["commit", "--quiet", "-m", "remote lot"], { cwd: remoteClone });
    execFileSync("git", ["push", "origin", "main"], { cwd: remoteClone });
    fs.writeFileSync(path.join(root, "local.md"), "local lot\n");
    execFileSync("git", ["add", "local.md"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "local lot"], { cwd: root });
    const localSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const remoteSha = execFileSync("git", ["rev-parse", "origin/main"], { cwd: remoteClone, encoding: "utf8" }).trim();
    fs.writeFileSync(path.join(root, "staged.txt"), "staged foreign\n");
    execFileSync("git", ["add", "staged.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "README.md"), "unstaged foreign\n");
    fs.writeFileSync(path.join(root, "untracked.txt"), "untracked foreign\n");
    fs.writeFileSync(path.join(root, ".git", "cleanmymap-commit-attribution"), "registry unavailable\n");
    const publisherLogs = [];
    const runGitCommand = (args) => {
      try { return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    };

    await assert.rejects(publishMain({
      repositoryRoot: root,
      runGitCommand,
      mergeTreeDropPaths: ["documentation/specs/pages-site-capture"],
      coverageGate: () => {},
      verifyAuthorization: async () => ({ login: "fixture-publisher" }),
      acquireFinalizationLock: () => ({ token: "fixture-lock", release() {} }),
      log: (message) => publisherLogs.push(message),
    }), /ENOTDIR|PUBLISH_ATTRIBUTION/);
    assert.deepEqual(publisherLogs, [`SESSION_CANDIDATE_SHA: ${localSha}; ATTRIBUTED_COMMITS: ${localSha}`]);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), localSha);
    assert.equal(execFileSync("git", ["rev-parse", "origin/main"], { cwd: root, encoding: "utf8" }).trim(), remoteSha);
    assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), "unstaged foreign\n");
    assert.equal(fs.readFileSync(path.join(root, "untracked.txt"), "utf8"), "untracked foreign\n");
    assert.ok(execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: root, encoding: "utf8" }).includes("staged.txt"));

  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remoteRoot, { recursive: true });
  }
});

test("does not retry a permission failure as a Git race", async () => {
  const fake = fakeGit({
    pushResults: [{ status: 1, stdout: "", stderr: "remote: permission denied" }],
  });

  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }),
    /permission denied/,
  );
  assert.equal(pushCalls(fake).length, 1);
});
