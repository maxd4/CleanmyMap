import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { scanContent } from "./secret-audit.mjs";
import { copyCandidateLifecycleFixture } from "../ci/candidate-lifecycle-test-fixture.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const AUDIT_SOURCE = readFileSync(join(REPO_ROOT, "scripts", "checks", "secret-audit.mjs"), "utf8");
const SCANNER_SOURCE = readFileSync(join(REPO_ROOT, "scripts", "checks", "secret-audit-scanner.mjs"), "utf8");
const QUALITY_EVIDENCE_SOURCE = readFileSync(join(REPO_ROOT, "scripts", "checks", "quality-evidence.mjs"), "utf8");
const QUALITY_AUDIT_POLICY_SOURCE = readFileSync(join(REPO_ROOT, "scripts", "audits", "quality-audit-policy.mjs"), "utf8");

function runGit(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function writeFixture(root, relativePath, content) {
  const targetPath = join(root, relativePath);
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, content);
}

function runAudit({
  candidatePath = "candidate.md",
  candidateContent,
  foreignPath = "foreign.md",
  foreignContent,
  mode = "candidate",
  mutateWorkingTree = false,
}) {
  const testRoot = mkdtempSync(join(tmpdir(), "cleanmymap-secret-audit-"));
  const scriptsRoot = join(testRoot, "scripts", "checks");
  const auditsRoot = join(testRoot, "scripts", "audits");
  const ciRoot = join(testRoot, "scripts", "ci");
  const devRoot = join(testRoot, "scripts", "dev");
  mkdirSync(scriptsRoot, { recursive: true });
  mkdirSync(auditsRoot, { recursive: true });
  mkdirSync(ciRoot, { recursive: true });
  mkdirSync(devRoot, { recursive: true });
  writeFileSync(join(scriptsRoot, "secret-audit.mjs"), AUDIT_SOURCE);
  writeFileSync(join(scriptsRoot, "secret-audit-scanner.mjs"), SCANNER_SOURCE);
  writeFileSync(join(scriptsRoot, "quality-evidence.mjs"), QUALITY_EVIDENCE_SOURCE);
  writeFileSync(join(auditsRoot, "quality-audit-policy.mjs"), QUALITY_AUDIT_POLICY_SOURCE);
  copyCandidateLifecycleFixture({ repositoryRoot: REPO_ROOT, fixtureRoot: testRoot });

  try {
    runGit(testRoot, ["init", "--quiet"]);
    runGit(testRoot, ["config", "user.email", "codex@example.com"]);
    runGit(testRoot, ["config", "user.name", "Codex Test"]);
    writeFixture(testRoot, candidatePath, "baseline\n");
    writeFixture(testRoot, foreignPath, foreignContent);
    runGit(testRoot, ["add", "--", candidatePath, foreignPath]);
    runGit(testRoot, ["commit", "--quiet", "-m", "baseline"]);
    const base = runGit(testRoot, ["rev-parse", "HEAD"]);

    writeFixture(testRoot, candidatePath, candidateContent);
    runGit(testRoot, ["add", "--", candidatePath]);
    runGit(testRoot, ["commit", "--quiet", "-m", "candidate"]);
    const candidate = runGit(testRoot, ["rev-parse", "HEAD"]);

    if (mutateWorkingTree) {
      writeFixture(testRoot, candidatePath, "worktree content must be ignored\n");
    }

    const args = [join(scriptsRoot, "secret-audit.mjs")];
    if (mode === "ref") {
      args.push(`--ref=${candidate}`);
    } else {
      args.push(`--candidate-ref=${candidate}`, `--candidate-range=${base}..${candidate}`);
    }

    return spawnSync(
      process.execPath,
      args,
      { cwd: testRoot, encoding: "utf8", windowsHide: true },
    );
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
}

test("candidate secret is detected", () => {
  const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
  const result = runAudit({
    candidateContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /AWS access key/);
  assert.match(result.stdout, /PUSH_CANDIDATE/);
});

test("a synthetic secret in a Python file is detected", () => {
  const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
  const result = runAudit({
    candidatePath: "maintenance/python/src/secret_fixture.py",
    candidateContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /secret_fixture\.py/);
  assert.match(result.stderr, /AWS access key/);
});

for (const candidatePath of [".env.production", "documentation/secret-fixture.mdx", "documentation/secret-fixture.html"]) {
  test(`a synthetic secret in ${candidatePath} is detected`, () => {
    const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
    const result = runAudit({
      candidatePath,
      candidateContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
      foreignContent: "no secret here\n",
    });

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, new RegExp(candidatePath.replaceAll(".", "\\.")));
    assert.match(result.stderr, /AWS access key/);
    assert.doesNotMatch(result.stderr, new RegExp(syntheticAccessKey));
  });
}

for (const candidatePath of [".env", ".env.production", "documentation/clean-fixture.mdx", "documentation/clean-fixture.html", "documentation/clean-fixture.htm"]) {
  test(`a clean ${candidatePath} passes`, () => {
    const result = runAudit({
      candidatePath,
      candidateContent: "no secret here\n",
      foreignContent: "no secret here\n",
    });

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /1 file\(s\) scanned/);
  });
}

test("a secret in a foreign .env.* file is not scanned by PUSH_CANDIDATE", () => {
  const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
  const result = runAudit({
    candidatePath: "candidate.md",
    candidateContent: "candidate only\n",
    foreignPath: ".env.production",
    foreignContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /PUSH_CANDIDATE/);
  assert.match(result.stdout, /1 file\(s\) scanned/);
  assert.doesNotMatch(result.stdout, /\.env\.production/);
  assert.doesNotMatch(result.stderr, /\.env\.production/);
});

test("a clean Python file passes", () => {
  const result = runAudit({
    candidatePath: "maintenance/python/src/clean_fixture.py",
    candidateContent: "def clean_fixture():\n    return True\n",
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /1 file\(s\) scanned/);
});

test("--ref scans the targeted commit instead of the mutated worktree", () => {
  const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
  const result = runAudit({
    mode: "ref",
    mutateWorkingTree: true,
    candidatePath: "maintenance/python/src/ref_fixture.py",
    candidateContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /ref_fixture\.py/);
  assert.match(result.stderr, /AWS access key/);
});

test("generated path exclusions remain effective for Python files", () => {
  const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
  const result = runAudit({
    mode: "ref",
    candidatePath: ".next-codex-secret/sentinel.py",
    candidateContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
    foreignPath: "artifacts/apps-web-node_modules-incomplete-0830/sentinel.py",
    foreignContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /0 file\(s\) scanned/);
});

test("secret in a foreign tree file does not affect candidate scan", () => {
  const syntheticAccessKey = ["AKIA", "1234567890123456"].join("");
  const result = runAudit({
    candidateContent: "documentation only\n",
    foreignContent: `AWS_ACCESS_KEY_ID=${syntheticAccessKey}\n`,
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /PUSH_CANDIDATE/);
  assert.match(result.stdout, /1 file\(s\) scanned/);
});

test("asset integrity SHA-256 is allowed", () => {
  const assetDigest = "a".repeat(64);
  const result = runAudit({
    candidateContent: `asset: { "sha256": "${assetDigest}" }\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /PUSH_CANDIDATE/);
});

test("a Git SHA cited as a French documentary reference is recognized", () => {
  const sha = "c78bcd12a07dd8ca2e625dc1a08c9d1951f09d51";
  const result = runAudit({
    candidateContent: `Référence factuelle \`${sha}\` : owners et contrôles documentaires.\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /no probable secret found/);
});

test("a Git reference exemption does not suppress a sensitive digest on the same line", () => {
  const gitSha = "f528abe403800460874b0976a730f9688671a3a5";
  const passwordDigest = "c".repeat(40);
  const result = runAudit({
    candidateContent:
      `Référence factuelle \`${gitSha}\` ; passwordHash=${passwordDigest}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Hash digest/);
  assert.doesNotMatch(result.stderr, new RegExp(passwordDigest));
});

test("a Git blob SHA exemption does not suppress a sensitive digest in the same JSON line", () => {
  const gitSha = "f528abe403800460874b0976a730f9688671a3a5";
  const passwordDigest = "c".repeat(40);
  const result = runAudit({
    candidateContent:
      `{"apps/web/src/file.ts":"${gitSha}","passwordHash":"${passwordDigest}"}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Hash digest/);
  assert.doesNotMatch(result.stderr, new RegExp(passwordDigest));
});

test("an ambiguous documentary checksum is visible as a non-blocking warning", () => {
  const digest = "d".repeat(40);
  const result = runAudit({
    candidateContent: `Empreinte documentaire indicative: ${digest}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /PASS_WITH_WARNINGS/);
  assert.match(result.stderr, /Hash documentaire sans contexte d'authentification/);
});

test("a hash next to a password or token remains blocked", () => {
  const sensitiveDigest = "b".repeat(64);
  const result = runAudit({
    candidateContent: `passwordHash=${sensitiveDigest}\nTOKEN_DIGEST=${sensitiveDigest}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Hash digest/);
});

test("passwordSha is a sensitive field and cannot be treated as a Git SHA marker", () => {
  const sensitiveDigest = "e".repeat(40);
  const result = runAudit({
    candidateContent: `passwordSha: ${sensitiveDigest}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Hash digest/);
  assert.doesNotMatch(result.stderr, new RegExp(sensitiveDigest));
});

test("a generated radar Git SHA beside an auth path is not a secret", () => {
  const radarRef = "f528abe403800460874b0976a730f9688671a3a5";
  const result = runAudit({
    candidatePath: "documentation/architecture/monolith-split-plan.md",
    candidateContent: `| \`apps/web/src/lib/auth/sync.ts\` | \`${radarRef}\` | 504 | 15548 | runtime | PRESENT — REVIEW | NONE | PROACTIVE_SPLIT |\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /no probable secret found/);
});

test("a hash in an authentication context remains blocked", () => {
  const sensitiveDigest = "c".repeat(40);
  const result = runAudit({
    candidatePath: "apps/web/src/lib/auth/digest.ts",
    candidateContent: `const authDigest = \"${sensitiveDigest}\";\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Hash digest/);
});

test("a real token pattern remains blocked", () => {
  const syntheticToken = [
    "eyJaaaaaaaaaa",
    "eyJbbbbbbbbbb",
    "eyJcccccccccc",
  ].join(".");
  const result = runAudit({
    candidateContent: `ACCESS_TOKEN=${syntheticToken}\n`,
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /JWT token/);
});

test("detects GitHub credentials and private key headers without exposing values", () => {
  const classic = ["ghp", "_", "A".repeat(36)].join("");
  const fineGrained = ["github", "_pat_", "B".repeat(60)].join("");
  const privateKey = ["-----BEGIN ", "OPENSSH ", "PRIVATE KEY-----"].join("");
  for (const [value, category] of [[classic, "GitHub token"], [fineGrained, "GitHub fine-grained token"], [privateKey, "Private key"]]) {
    const findings = scanContent(".env", `VALUE=${value}`);
    const finding = findings.find((entry) => entry.category === category);
    assert.ok(finding, category);
    assert.equal(finding.excerpt.includes(value), false);
  }
  assert.equal(scanContent(".env", "VALUE=github_pat_short").length, 0);
});

test("checks npm lockfiles for credentials while ignoring normal integrity hashes", () => {
  const token = ["ghs", "_", "C".repeat(36)].join("");
  const integrity = ["sha512-", "A".repeat(88)].join("");
  const clean = scanContent("package-lock.json", `{"integrity":"${integrity}"}`);
  assert.equal(clean.length, 0);
  const findings = scanContent("package-lock.json", `{"resolved":"https://registry.example.invalid/${token}"}`);
  assert.equal(findings.some((entry) => entry.category === "GitHub token"), true);
  const result = runAudit({
    candidatePath: "package-lock.json",
    candidateContent: `{"token":"${token}"}\n`,
    foreignContent: "clean\n",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.includes(token), false);
});

test("structured public email allowlist allows exact address and blocks same-domain, partial, malformed, and adjacent secrets", () => {
  const repo = mkdtempSync(join(tmpdir(), "cmm-secret-allowlist-"));
  const email = (local, domain = "paris.fr") => `${local}@${domain}`;
  const publicEmail = email("proprete");
  const malformedEmail = email("accueil");
  try {
    runGit(repo, ["init"]);
    runGit(repo, ["config", "user.email", "test@example.com"]);
    runGit(repo, ["config", "user.name", "Test"]);
    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: "documentation/contacts.md",
            category: "Email address",
            exact: publicEmail,
            sourceUrl: "https://www.paris.fr/pages/proprete",
            verifiedAt: "2026-11-24",
            justification: "Adresse generique publique officielle de la Ville de Paris.",
          },
          {
            path: "documentation/malformed.md",
            category: "Email address",
            exact: malformedEmail,
            justification: "Missing sourceUrl and verifiedAt",
          },
        ],
      }),
    );
    runGit(repo, ["add", "scripts/checks/secret-audit.allowlist.json"]);
    runGit(repo, ["commit", "-m", "add email allowlist fixture"]);

    const run = (args) =>
      spawnSync(process.execPath, [resolve("scripts/checks/secret-audit.mjs"), ...args], {
        cwd: repo,
        encoding: "utf8",
      });

    // 1. Exact allowlisted public email passes
    writeFixture(repo, "documentation/contacts.md", `Contact: ${publicEmail}\n`);
    runGit(repo, ["add", "."]);
    const staged = run(["--staged-only"]);
    assert.equal(staged.status, 0, staged.stderr || staged.stdout);
    runGit(repo, ["commit", "-m", "exact public email"]);
    const res1 = run(["--ref=HEAD"]);
    assert.equal(res1.status, 0, res1.stderr || res1.stdout);
    const candidate = run(["--candidate-ref=HEAD", "--candidate-range=HEAD^..HEAD"]);
    assert.equal(candidate.status, 0, candidate.stderr || candidate.stdout);

    // 2. Unauthorized email on the same domain is blocked
    writeFixture(repo, "documentation/contacts.md", `Contact: ${email("perso.agent")}\n`);
    runGit(repo, ["add", "documentation/contacts.md"]);
    runGit(repo, ["commit", "-m", "unauthorized same domain"]);
    assert.notEqual(run(["--ref=HEAD"]).status, 0);

    // 3. Partial match does not bypass
    writeFixture(repo, "documentation/contacts.md", `Contact: ${email("other-proprete")}\n`);
    runGit(repo, ["add", "documentation/contacts.md"]);
    runGit(repo, ["commit", "-m", "partial match"]);
    assert.notEqual(run(["--ref=HEAD"]).status, 0);

    // 4. Malformed allowlist entry does not allow
    writeFixture(repo, "documentation/contacts.md", `Contact: ${publicEmail}\n`);
    writeFixture(repo, "documentation/malformed.md", `Contact: ${malformedEmail}\n`);
    runGit(repo, ["add", "documentation/contacts.md", "documentation/malformed.md"]);
    runGit(repo, ["commit", "-m", "malformed entry"]);
    assert.notEqual(run(["--ref=HEAD"]).status, 0);

    // 5. Secret beside allowlisted email is still blocked
    runGit(repo, ["rm", "-f", "documentation/malformed.md"]);
    writeFixture(
      repo,
      "documentation/contacts.md",
      `Contact: ${publicEmail}\nAWS=${["AKIA", "1234567890ABCDEF"].join("")}\n`,
    );
    runGit(repo, ["add", "documentation/contacts.md"]);
    runGit(repo, ["commit", "-m", "secret beside allowlisted email"]);
    assert.notEqual(run(["--ref=HEAD"]).status, 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("gmail addresses are not globally exempted", () => {
  const result = runAudit({
    candidateContent: `Contact: ${"private.person"}@${"gmail.com"}\n`,
    foreignContent: "no secret here\n",
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Email address/);
});

test("legacy contains allowlist entries require exact match and reject substrings", () => {
  const repo = mkdtempSync(join(tmpdir(), "cleanmymap-secret-exact-"));
  const signedUrl = ["https://supabase.test/storage/v1/object/sign/reports/cache.csv?to", "ken=abc123"].join("");
  const fixtureEmail = ["fixture", "private-domain.test"].join("@");
  try {
    runGit(repo, ["init", "-q"]);
    runGit(repo, ["config", "user.email", "codex@example.com"]);
    runGit(repo, ["config", "user.name", "Codex"]);
    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: "apps/web/src/test.ts",
            category: "Sensitive URL",
            contains: signedUrl,
            reason: "Exact signed URL fixture.",
          },
          {
            path: "apps/web/src/test.ts",
            category: "Email address",
            kind: "synthetic_fixture",
            exact: fixtureEmail,
            justification: "Exact email fixture.",
          },
        ],
      }),
    );
    writeFixture(
      repo,
      "apps/web/src/test.ts",
      [
        `const a = "${signedUrl}";`,
        `const b = "${fixtureEmail}";`,
      ].join("\n"),
    );
    runGit(repo, ["add", "."]);
    runGit(repo, ["commit", "-m", "exact allowlist"]);
    const run = (args) =>
      spawnSync(process.execPath, [resolve("scripts/checks/secret-audit.mjs"), ...args], {
        cwd: repo,
        encoding: "utf8",
      });
    assert.equal(run(["--ref=HEAD"]).status, 0);

    // Substring match must NOT bypass
    writeFixture(
      repo,
      "apps/web/src/test.ts",
      `const bad = "${signedUrl}456";\n`,
    );
    runGit(repo, ["add", "apps/web/src/test.ts"]);
    runGit(repo, ["commit", "-m", "substring url"]);
    assert.equal(run(["--ref=HEAD"]).status, 1);

    writeFixture(
      repo,
      "apps/web/src/test.ts",
      `const badEmail = "prefix-${fixtureEmail}";\n`,
    );
    runGit(repo, ["add", "apps/web/src/test.ts"]);
    runGit(repo, ["commit", "-m", "substring email"]);
    assert.equal(run(["--ref=HEAD"]).status, 1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("allowlist resolution follows staged index and committed refs even when worktree diverges or deletes allowlist", () => {
  const repo = mkdtempSync(join(tmpdir(), "cleanmymap-secret-divergence-"));
  const fixtureEmail = ["fixture", "private-domain.test"].join("@");
  try {
    runGit(repo, ["init", "-q"]);
    runGit(repo, ["config", "user.email", "codex@example.com"]);
    runGit(repo, ["config", "user.name", "Codex"]);
    writeFixture(repo, "candidate.md", "baseline\n");
    runGit(repo, ["add", "candidate.md"]);
    runGit(repo, ["commit", "-m", "baseline"]);
    const base = runGit(repo, ["rev-parse", "HEAD"]);

    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: "candidate.md",
            category: "Email address",
            kind: "synthetic_fixture",
            exact: fixtureEmail,
            justification: "Committed fixture.",
          },
        ],
      }),
    );
    writeFixture(repo, "candidate.md", `Contact: ${fixtureEmail}\n`);
    runGit(repo, ["add", "scripts/checks/secret-audit.allowlist.json", "candidate.md"]);

    const run = (args) =>
      spawnSync(process.execPath, [resolve("scripts/checks/secret-audit.mjs"), ...args], {
        cwd: repo,
        encoding: "utf8",
      });

    // Staged index has allowlist even if worktree deletes it
    rmSync(join(repo, "scripts/checks/secret-audit.allowlist.json"));
    assert.equal(run(["--staged-only"]).status, 0);

    // Commit with allowlist, keep allowlist deleted in worktree
    runGit(repo, ["commit", "-m", "committed allowlist"]);
    const commitSha = runGit(repo, ["rev-parse", "HEAD"]);
    assert.equal(run([`--ref=${commitSha}`]).status, 0);
    assert.equal(run([`--candidate-ref=${commitSha}`, `--candidate-range=${base}..${commitSha}`]).status, 0);

    // Worktree empties allowlist without staging; committed ref and staged index still pass
    writeFixture(repo, "scripts/checks/secret-audit.allowlist.json", JSON.stringify({ allow: [] }));
    assert.equal(run([`--ref=${commitSha}`]).status, 0);
    // Worktree scan itself uses worktree allowlist and blocks
    assert.equal(run([]).status, 1);

    // Worktree adds permissive entry without staging; staged, ref, and candidate still block
    const unapprovedEmail = ["other", "private-domain.test"].join("@");
    writeFixture(repo, "candidate.md", `Contact: ${unapprovedEmail}\n`);
    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: "candidate.md",
            category: "Email address",
            kind: "synthetic_fixture",
            exact: unapprovedEmail,
            justification: "Worktree-only allowlist must not leak into staged/ref/candidate.",
          },
        ],
      }),
    );
    assert.equal(run([]).status, 0);
    runGit(repo, ["add", "candidate.md"]);
    assert.equal(run(["--staged-only"]).status, 1);
    runGit(repo, ["commit", "-m", "unallowlisted email"]);
    const unallowlistedSha = runGit(repo, ["rev-parse", "HEAD"]);
    assert.equal(run([`--ref=${unallowlistedSha}`]).status, 1);
    assert.equal(run([`--candidate-ref=${unallowlistedSha}`, `--candidate-range=${commitSha}..${unallowlistedSha}`]).status, 1);

    // Explicit missing allowlist in snapshot fails instead of falling back to worktree
    writeFixture(repo, "scripts/checks/custom-allowlist.json", JSON.stringify({ allow: [] }));
    const explicitMissing = run([`--ref=${unallowlistedSha}`, "--allowlist=scripts/checks/custom-allowlist.json"]);
    assert.equal(explicitMissing.status, 2);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("PUBLIC_EMAIL_DOMAINS allows reserved/synthetic test domains and blocks real domains unless exact-allowlisted", () => {
  const reservedAndSynthetic = [
    ["a", "example.com"].join("@"),
    ["b", "example.org"].join("@"),
    ["c", "example.net"].join("@"),
    ["d", "example.test"].join("@"),
    ["e", "example.invalid"].join("@"),
    ["f", "example.local"].join("@"),
    ["g", "test.local"].join("@"),
    ["h", "cleanmymap.local"].join("@"),
  ].join("\n");
  const cleanResult = runAudit({
    candidateContent: `${reservedAndSynthetic}\n`,
    foreignContent: "no secret here\n",
  });
  assert.equal(cleanResult.status, 0, cleanResult.stderr);

  for (const realDomain of [
    "cleanmymap.fr",
    "mail.cleanmymap.fr",
    "basbelleville.fr",
    "pikpik.org",
    "cartonplein.org",
    "lacloche.org",
    "latextilerie.fr",
    "github.com",
  ]) {
    const res = runAudit({
      candidateContent: `Contact: ${"user"}@${realDomain}\n`,
      foreignContent: "no secret here\n",
    });
    assert.equal(res.status, 1, `Expected ${realDomain} to be blocked without allowlist`);
    assert.match(res.stderr, /Email address/);
  }
});

test("rejects generic/pathless entries, missing source/justification, same-line neighbor emails, and same-line technical secrets", () => {
  const repo = mkdtempSync(join(tmpdir(), "cmm-secret-hardening-"));
  const allowedEmail = ["proprete", "paris.fr"].join("@");
  const neighborEmail = ["perso", "paris.fr"].join("@");
  const genericEmail = ["generic", "paris.fr"].join("@");
  const pathlessEmail = ["global", "paris.fr"].join("@");
  const missingSourceEmail = ["nosource", "paris.fr"].join("@");
  const awsKey = ["AKIA", "1234567890ABCDEF"].join("");
  const jwt = ["eyJaaaaaaaaaa", "eyJbbbbbbbbbb", "eyJcccccccccc"].join(".");
  const resendKey = ["re_", "1234567890123456789012"].join("");

  try {
    runGit(repo, ["init", "-q"]);
    runGit(repo, ["config", "user.email", "codex@example.com"]);
    runGit(repo, ["config", "user.name", "Codex"]);
    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: "documentation/neighbors.md",
            category: "Email address",
            exact: allowedEmail,
            sourceUrl: "https://www.paris.fr/pages/proprete",
            verifiedAt: "2026-11-26",
            justification: "Adresse generique publique officielle.",
          },
          {
            path: "documentation/generic.md",
            category: "Email address",
            reason: "Generic entry without exact or contains must be ignored.",
          },
          {
            category: "Email address",
            contains: pathlessEmail,
            reason: "Pathless entry must be ignored.",
          },
          {
            path: "documentation/nosource.md",
            category: "Email address",
            exact: missingSourceEmail,
            verifiedAt: "2026-11-26",
            justification: "Missing sourceUrl must be ignored.",
          },
        ],
      }),
    );
    runGit(repo, ["add", "scripts/checks/secret-audit.allowlist.json"]);
    runGit(repo, ["commit", "-m", "allowlist hardening fixture"]);

    const run = (args) =>
      spawnSync(process.execPath, [resolve("scripts/checks/secret-audit.mjs"), ...args], {
        cwd: repo,
        encoding: "utf8",
      });

    // 1. Generic entry without exact/contains is rejected
    writeFixture(repo, "documentation/generic.md", `Contact: ${genericEmail}\n`);
    runGit(repo, ["add", "documentation/generic.md"]);
    assert.equal(run(["--staged-only"]).status, 1);

    // 2. Pathless entry is rejected
    writeFixture(repo, "documentation/generic.md", `Contact: ${pathlessEmail}\n`);
    runGit(repo, ["add", "documentation/generic.md"]);
    assert.equal(run(["--staged-only"]).status, 1);

    // 3. Missing sourceUrl is rejected
    runGit(repo, ["reset", "-q", "HEAD", "documentation/generic.md"]);
    writeFixture(repo, "documentation/nosource.md", `Contact: ${missingSourceEmail}\n`);
    runGit(repo, ["add", "documentation/nosource.md"]);
    assert.equal(run(["--staged-only"]).status, 1);

    // 4. Neighboring email on the same line as an allowlisted email is blocked
    runGit(repo, ["reset", "-q", "HEAD", "documentation/nosource.md"]);
    writeFixture(repo, "documentation/neighbors.md", `Contacts: ${allowedEmail}, ${neighborEmail}\n`);
    runGit(repo, ["add", "documentation/neighbors.md"]);
    const neighborRes = run(["--staged-only"]);
    assert.equal(neighborRes.status, 1);
    assert.match(neighborRes.stderr, /Email address/);

    // 5. Technical secrets on the same line as an allowlisted or public email remain blocked
    for (const secretLine of [
      `Contact: ${allowedEmail} AWS=${awsKey}`,
      `Contact: ${allowedEmail} JWT=${jwt}`,
      `Contact: ${"dev"}@${"example.com"} RESEND=${resendKey}`,
    ]) {
      writeFixture(repo, "documentation/neighbors.md", `${secretLine}\n`);
      runGit(repo, ["add", "documentation/neighbors.md"]);
      const secRes = run(["--staged-only"]);
      assert.equal(secRes.status, 1, `Expected technical secret to be blocked: ${secretLine}`);
    }
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("rejects legacy contains-only email entries, category-less entries, and invalid kind usage", () => {
  const repo = mkdtempSync(join(tmpdir(), "cmm-secret-schema-strict-"));
  const legacyEmail = ["legacy", "paris.fr"].join("@");
  const noCatEmail = ["nocat", "paris.fr"].join("@");
  const realFakeEmail = ["real", "gmail.com"].join("@");
  const vendorEmail = ["author", "upstream.org"].join("@");

  try {
    runGit(repo, ["init", "-q"]);
    runGit(repo, ["config", "user.email", "codex@example.com"]);
    runGit(repo, ["config", "user.name", "Codex"]);
    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: "documentation/legacy.md",
            category: "Email address",
            contains: legacyEmail,
            reason: "Legacy contains-only must be rejected.",
          },
          {
            path: "documentation/nocat.md",
            exact: noCatEmail,
            sourceUrl: "https://www.paris.fr/",
            verifiedAt: "2026-11-26",
            justification: "Category-less entry must be rejected.",
          },
          {
            path: "documentation/realfake.md",
            category: "Email address",
            kind: "synthetic_fixture",
            exact: realFakeEmail,
            justification: "Real domain cannot use synthetic_fixture.",
          },
          {
            path: "documentation/not-vendor.md",
            category: "Email address",
            kind: "upstream_vendor_metadata",
            exact: vendorEmail,
            sourceUrl: "https://github.com/example/repo",
            verifiedAt: "2026-11-26",
            justification: "Non-vendor path cannot use upstream_vendor_metadata.",
          },
          {
            path: "apps/mobile/vendor/pkg/index.js",
            category: "Email address",
            kind: "upstream_vendor_metadata",
            exact: vendorEmail,
            sourceUrl: "https://github.com/example/repo",
            verifiedAt: "2026-11-26",
            justification: "Valid vendor metadata.",
          },
        ],
      }),
    );
    runGit(repo, ["add", "scripts/checks/secret-audit.allowlist.json"]);
    runGit(repo, ["commit", "-m", "strict schema fixture"]);

    const run = (args) =>
      spawnSync(process.execPath, [resolve("scripts/checks/secret-audit.mjs"), ...args], {
        cwd: repo,
        encoding: "utf8",
      });

    for (const [file, content] of [
      ["documentation/legacy.md", `Contact: ${legacyEmail}\n`],
      ["documentation/nocat.md", `Contact: ${noCatEmail}\n`],
      ["documentation/realfake.md", `Contact: ${realFakeEmail}\n`],
      ["documentation/not-vendor.md", `Contact: ${vendorEmail}\n`],
    ]) {
      writeFixture(repo, file, content);
      runGit(repo, ["add", file]);
      assert.equal(run(["--staged-only"]).status, 1, `Expected rejection for ${file}`);
      runGit(repo, ["reset", "-q", "HEAD", file]);
    }

    writeFixture(repo, "apps/mobile/vendor/pkg/index.js", `// ${vendorEmail}\n`);
    runGit(repo, ["add", "apps/mobile/vendor/pkg/index.js"]);
    assert.equal(run(["--staged-only"]).status, 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("masks all sensitive values on the same line without disclosing adjacent emails, JWTs, or API keys", () => {
  const emailA = ["first.secret", "private-org.fr"].join("@");
  const emailB = ["second.secret", "private-org.fr"].join("@");
  const awsKey = ["AKIA", "9988776655443322"].join("");
  const jwt = ["eyJ1111111111", "eyJ2222222222", "eyJ3333333333"].join(".");
  const resendKey = ["re_", "99887766554433221100AA"].join("");

  const result = runAudit({
    candidatePath: "documentation/multi-secrets.md",
    candidateContent: [
      `Emails: ${emailA}, ${emailB}`,
      `Tokens: AWS=${awsKey} JWT=${jwt} RESEND=${resendKey}`,
      `Mixed: ${emailA} JWT=${jwt} AWS=${awsKey}`,
    ].join("\n") + "\n",
    foreignContent: "no secret here\n",
  });

  assert.equal(result.status, 1);
  const combinedLogs = `${result.stdout}\n${result.stderr}`;
  for (const secretValue of [emailA, emailB, awsKey, jwt, resendKey]) {
    assert.equal(
      combinedLogs.includes(secretValue),
      false,
      `Sensitive value leaked unmasked in logs: ${secretValue}`,
    );
  }
});

test("allows legitimate 40-char Git SHA/blob references in specs without masking real secret hashes", () => {
  const safeBaseFiles = JSON.stringify({
    "apps/web/src/components/profil/impact-profile-authenticated-view.tsx":
      "4a298a78a23da0d1486d049d0c636a66d8e1bf3e",
    "apps/web/src/lib/auth/api-authorization-contract.chat.ts":
      "d3b923be5b532d49c92fd46061efa30cbc755c6b",
  }, null, 2);
  const safeReadme =
    "**Statut : PLAN / CANDIDATE.** Référence factuelle lue : `1888c67337762e067f371e3fd431e12b662745d1` (25 novembre 2026). Aucun changement authentification.";

  const passResult = runAudit({
    candidatePath: "documentation/specs/active-candidate/README_CODEX.md",
    candidateContent: `${safeReadme}\n${safeBaseFiles}\n`,
    foreignContent: "clean\n",
  });
  assert.equal(passResult.status, 0);

  const secretHashResult = runAudit({
    candidatePath: "documentation/specs/secret-hash.md",
    candidateContent:
      ["auth_token_hash = ", "4a298a78a23da0d1486d", "049d0c636a66d8e1bf3e\n"].join(""),
    foreignContent: "clean\n",
  });
  assert.equal(secretHashResult.status, 1);
  assert.match(secretHashResult.stderr, /Hash digest/);
});

test("blocks private easter-egg documentation paths across staged, ref, and candidate scopes without allowlist bypass", () => {
  const repo = mkdtempSync(join(tmpdir(), "cmm-secret-private-doc-"));
  const privateMd = "documentation/features/gamification/easter-eggs-private/catalog.md";
  const privateBin = "documentation/features/gamification/easter-eggs-private/diagram.bin";
  const publicMd = "documentation/features/gamification/easter-eggs.md";

  try {
    runGit(repo, ["init", "-q"]);
    runGit(repo, ["config", "user.email", "codex@example.com"]);
    runGit(repo, ["config", "user.name", "Codex"]);
    writeFixture(repo, ".gitignore", "/documentation/features/gamification/easter-eggs-private/\n");
    writeFixture(
      repo,
      "scripts/checks/secret-audit.allowlist.json",
      JSON.stringify({
        allow: [
          {
            path: privateMd,
            category: "Forbidden private documentation path",
            contains: privateMd,
            reason: "Allowlist must never bypass forbidden private documentation.",
          },
        ],
      }),
    );
    writeFixture(repo, publicMd, "# Public truncated documentation\n");
    runGit(repo, ["add", ".gitignore", "scripts/checks/secret-audit.allowlist.json", publicMd]);
    runGit(repo, ["commit", "-m", "baseline"]);
    const base = runGit(repo, ["rev-parse", "HEAD"]);

    const run = (args) =>
      spawnSync(process.execPath, [resolve("scripts/checks/secret-audit.mjs"), ...args], {
        cwd: repo,
        encoding: "utf8",
      });

    // Ignored local file must NOT block worktree scan
    writeFixture(repo, privateMd, "local secret clues\n");
    writeFixture(repo, privateBin, "local binary note\n");
    assert.equal(run([]).status, 0);

    // Force-adding markdown file is blocked in staged, ref, and PUSH_CANDIDATE scopes even with allowlist entry
    runGit(repo, ["add", "-f", privateMd]);
    const stagedMd = run(["--staged-only"]);
    assert.equal(stagedMd.status, 1);
    assert.match(stagedMd.stderr, /Forbidden private documentation path/);

    runGit(repo, ["commit", "-m", "force-added private markdown"]);
    const mdSha = runGit(repo, ["rev-parse", "HEAD"]);
    assert.equal(run([`--ref=${mdSha}`]).status, 1);
    assert.equal(run([`--candidate-ref=${mdSha}`, `--candidate-range=${base}..${mdSha}`]).status, 1);

    // Force-adding non-scanned extension (.bin) is also blocked
    runGit(repo, ["add", "-f", privateBin]);
    const stagedBin = run(["--staged-only"]);
    assert.equal(stagedBin.status, 1);
    assert.match(stagedBin.stderr, /diagram\.bin/);
    runGit(repo, ["commit", "-m", "force-added private binary"]);
    const binSha = runGit(repo, ["rev-parse", "HEAD"]);
    assert.equal(run([`--ref=${binSha}`]).status, 1);
    assert.equal(run([`--candidate-ref=${binSha}`, `--candidate-range=${mdSha}..${binSha}`]).status, 1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
