#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolveCandidateShaFromRef, writeQualityEvidence } from "./quality-evidence.mjs";

const ROOT = resolve(".");
const DEFAULT_ALLOWLIST = "scripts/checks/secret-audit.allowlist.json";
const SECURITY_EVIDENCE_ROOT = "artifacts/ci/security-evidence";
const SCANNED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".mdx",
  ".html",
  ".htm",
  ".yml",
  ".yaml",
  ".py",
  ".sql",
  ".toml",
  ".ini",
  ".sh",
  ".ps1",
]);
const EXACT_SCANNED_FILES = new Set([".env.example", ".env.local.example"]);
const GENERATED_UNTRACKED_PATHS = [
  /(^|\/)\.next-codex-[^/]+(?:\/|$)/,
  /(^|\/)artifacts\/apps-web-node_modules-incomplete-0830(?:\/|$)/,
];
const UNTRACKED_PATHSPEC_EXCLUDES = [
  ":(exclude,glob)**/.next-codex-*/**",
  ":(exclude,glob)artifacts/apps-web-node_modules-incomplete-0830/**",
];
const IGNORED_SEGMENTS = new Set([
  ".git",
  ".next",
  ".playwright-mcp",
  "node_modules",
  "dist",
  "build",
  "coverage",
  "screenshots",
  "playwright-report",
  "test-results",
  "artifacts",
]);
const IGNORED_FILENAMES = new Set([
  "secret-audit.allowlist.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "routes-manifest-deterministic.json",
]);
const RESERVED_EXAMPLE_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
]);
const SYNTHETIC_TEST_EMAIL_DOMAINS = new Set([
  "cleanmymap.local",
  "example.invalid",
  "example.local",
  "example.test",
  "test.local",
]);
const PUBLIC_EMAIL_DOMAINS = new Set([
  ...RESERVED_EXAMPLE_EMAIL_DOMAINS,
  ...SYNTHETIC_TEST_EMAIL_DOMAINS,
]);
const PUBLIC_SUPABASE_URLS = new Set(["https://mgvmuambbxmmkrjjlryo.supabase.co"]);

const SECRET_PATTERNS = [
  {
    category: "GitHub token",
    severity: "critical",
    regex: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,
  },
  {
    category: "GitHub fine-grained token",
    severity: "critical",
    regex: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  },
  {
    category: "Private key",
    severity: "critical",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g,
  },
  {
    category: "JWT token",
    severity: "high",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    category: "AWS access key",
    severity: "critical",
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    category: "Clerk publishable key",
    severity: "medium",
    regex: /\bpk_(?:test|live)_[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    category: "Clerk secret key",
    severity: "critical",
    regex: /\bsk_(?:test|live)_[A-Za-z0-9_-]{20,}\b/g,
    context: /clerk/i,
  },
  {
    category: "Stripe secret key",
    severity: "critical",
    regex: /\bsk_(?:test|live)_[A-Za-z0-9]{20,}\b/g,
    context: /stripe/i,
  },
  {
    category: "Stripe publishable key",
    severity: "medium",
    regex: /\bpk_(?:test|live)_[A-Za-z0-9]{20,}\b/g,
    context: /stripe/i,
  },
  {
    category: "Stripe webhook secret",
    severity: "critical",
    regex: /\bwhsec_[A-Za-z0-9]{20,}\b/g,
  },
  {
    category: "Resend API key",
    severity: "critical",
    regex: /\bre_[A-Za-z0-9]{20,}\b/g,
  },
  {
    category: "Sentry DSN",
    severity: "high",
    regex: /\bhttps:\/\/[a-f0-9]{16,}@[a-z0-9.-]*sentry\.io\/[0-9]+\b/gi,
  },
  {
    category: "PostHog key",
    severity: "medium",
    regex: /\bphc_[A-Za-z0-9_]{20,}\b/g,
  },
  {
    category: "Pinecone API key",
    severity: "critical",
    regex: /\bpcsk_[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    category: "Upstash Redis REST token",
    severity: "critical",
    regex: /\b[A-Za-z0-9_-]{32,}\b/g,
    context: /UPSTASH_REDIS_REST_TOKEN|upstash.*token/i,
  },
  {
    category: "Upstash Redis REST URL",
    severity: "high",
    regex: /\bhttps:\/\/[a-z0-9-]+\.upstash\.io\b/gi,
  },
  {
    category: "Supabase URL",
    severity: "medium",
    regex: /\bhttps:\/\/[a-z0-9]{20}\.supabase\.co\b/gi,
    validator: isSuspiciousSupabaseUrl,
  },
  {
    category: "Supabase anon/service-role key",
    severity: "critical",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    context: /SUPABASE|service[_-]?role|anon/i,
  },
  {
    category: "Email address",
    severity: "medium",
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    validator: isSuspiciousEmail,
  },
  {
    category: "Sensitive URL",
    severity: "high",
    regex: /\bhttps?:\/\/[^\s"'<>`)]*(?:token|secret|key|apikey|api_key|password|pwd|signature|sig|auth|access_token|refresh_token)=[^\s"'<>`)]+/gi,
  },
  {
    category: "Hash digest",
    severity: "low",
    regex: /\b(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64})\b/gi,
    context: hasHashDigestSecretContext,
  },
  {
    category: "Long base64-like string",
    severity: "medium",
    regex: /\b(?:[A-Za-z0-9+/]{80,}={0,2}|[A-Za-z0-9_-]{80,})\b/g,
    validator: isSuspiciousBase64,
  },
];

const HASH_DIGEST_SENSITIVE_WORDS = /password|token|secret|credential/i;
const HASH_DIGEST_AUTH_CONTEXT = /(?:^|[^a-z0-9_\/])auth(?:entication|orization)?(?:$|[^a-z0-9_\/])|(?:^|[^a-z0-9_\/])auth[A-Z][a-z0-9_]*/i;
const GIT_BLOB_SHA_JSON_ENTRY = /"(?:apps|documentation|scripts|e2e|packages|maintenance)\/[^"]+"\s*:\s*"([a-f0-9]{40})"/gi;
const GIT_COMMIT_SHA_DOC_ENTRY = /\b(?:référence(?:\s+factuelle(?:\s+lue)?)?|git\s+sha|sha|commit(?:\s+(?:sha|id))?|revision|révision|base(?:\s+sha)?)\b\s*:?\s*`?([a-f0-9]{40})`?/gi;

function isGitReferenceOccurrence(line, raw, hashIndex) {
  for (const pattern of [GIT_BLOB_SHA_JSON_ENTRY, GIT_COMMIT_SHA_DOC_ENTRY]) {
    pattern.lastIndex = 0;
    for (const match of line.matchAll(pattern)) {
      const referencedSha = match[1];
      const shaIndex = match.index + match[0].lastIndexOf(referencedSha);
      if (shaIndex === hashIndex && referencedSha === raw) return true;
    }
  }
  return false;
}

function hasHashDigestSecretContext(line, raw, occurrenceIndex = line.indexOf(raw ?? "")) {
  const hashIndex = Math.max(0, occurrenceIndex);
  const nearby = line.slice(Math.max(0, hashIndex - 64), hashIndex + (raw?.length ?? 0) + 64);
  if (HASH_DIGEST_SENSITIVE_WORDS.test(nearby)) return true;
  if (isGitReferenceOccurrence(line, raw, hashIndex)) return false;
  return HASH_DIGEST_AUTH_CONTEXT.test(nearby) || /\b(?:digest|checksum|empreinte)\b/i.test(nearby);
}

function matchesContext(context, line, raw, occurrenceIndex) {
  return typeof context === "function" ? context(line, raw, occurrenceIndex) : context.test(line);
}

function parseArgs(argv) {
  const options = {
    allowlistPath: DEFAULT_ALLOWLIST,
    scope: "worktree",
    ref: null,
    candidateRefs: [],
    candidateRanges: [],
    showHelp: false,
  };

  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      options.showHelp = true;
    } else if (arg.startsWith("--allowlist=")) {
      options.allowlistPath = arg.slice("--allowlist=".length);
    } else if (arg === "--no-allowlist") {
      options.allowlistPath = null;
    } else if (arg === "--staged-only") {
      if (options.ref || options.candidateRefs.length > 0 || options.candidateRanges.length > 0) {
        throw new Error("--staged-only cannot be combined with another scan scope");
      }
      options.scope = "staged";
    } else if (arg.startsWith("--ref=")) {
      const ref = arg.slice("--ref=".length).trim();
      if (!ref) {
        throw new Error("--ref requires a Git ref");
      }
      if (options.scope === "staged" || options.scope === "candidate") {
        throw new Error("--ref cannot be combined with another scan scope");
      }
      options.ref = ref;
      options.scope = "ref";
    } else if (arg.startsWith("--candidate-ref=")) {
      if (options.scope !== "worktree" && options.scope !== "candidate") {
        throw new Error("--candidate-ref cannot be combined with another scan scope");
      }
      const ref = arg.slice("--candidate-ref=".length).trim();
      if (!ref) {
        throw new Error("--candidate-ref requires a Git ref");
      }
      options.candidateRefs.push(ref);
      options.scope = "candidate";
    } else if (arg.startsWith("--candidate-range=")) {
      if (options.scope !== "worktree" && options.scope !== "candidate") {
        throw new Error("--candidate-range cannot be combined with another scan scope");
      }
      const range = arg.slice("--candidate-range=".length).trim();
      if (!range) {
        throw new Error("--candidate-range requires a Git range");
      }
      options.candidateRanges.push(range);
      options.scope = "candidate";
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.scope === "candidate" && options.candidateRefs.length !== options.candidateRanges.length) {
    throw new Error("--candidate-ref and --candidate-range must be provided in matching pairs");
  }

  return options;
}

function printHelp() {
  console.log(`Usage: npm run security:secrets -- [options]

Options:
  --allowlist=PATH   Exclude documented false positives from a JSON allowlist.
  --no-allowlist     Run without any allowlist.
  --staged-only      Scan only staged candidate files from the Git index.
  --ref=REF          Scan the committed tree at REF, ignoring the worktree.
  --candidate-ref=REF --candidate-range=RANGE
                     Scan only files changed by RANGE in the committed candidate REF.
  --help             Show this help.

Allowlist entries:
  { "path": "documentation/security/example.md", "category": "Email address", "contains": "contact[at]example.com", "reason": "Documented placeholder" }
`);
}

function parseGitNullDelimited(output) {
  return output
    .split("\0")
    .map((line) => line.trim())
    .filter(Boolean);
}

function listGitFiles(args) {
  const output = execFileSync(gitExecutable(), args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return parseGitNullDelimited(output);
}

function listRepoFiles() {
  const tracked = listGitFiles(["ls-files", "--cached", "-z"]);
  const untracked = listGitFiles([
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ".",
    ...UNTRACKED_PATHSPEC_EXCLUDES,
  ]);
  return [...new Set([...tracked, ...untracked])];
}

function listStagedFiles() {
  return listGitFiles([
    "diff",
    "--cached",
    "--name-only",
    "--diff-filter=ACMRTUXB",
    "-z",
    "--",
  ]);
}

function listRefFiles(ref) {
  return listGitFiles(["ls-tree", "-r", "--name-only", "-z", ref, "--"]);
}

function listCandidateFiles(candidates) {
  const files = candidates.flatMap(({ range }) =>
    listGitFiles(["diff", "--name-only", "--diff-filter=ACMRTUXB", "-z", range, "--"]),
  );
  return [...new Set(files)];
}

function shouldScan(relativePath) {
  const normalized = relativePath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  const filename = parts.at(-1) ?? "";

  if (GENERATED_UNTRACKED_PATHS.some((pattern) => pattern.test(normalized))) {
    return false;
  }
  if (parts.some((part) => IGNORED_SEGMENTS.has(part))) {
    return false;
  }
  if (IGNORED_FILENAMES.has(parts.at(-1))) {
    return false;
  }
  if (normalized.includes("/generated/") || normalized.includes("__generated__")) {
    return false;
  }
  if (
    EXACT_SCANNED_FILES.has(normalized) ||
    filename === ".env" ||
    filename.startsWith(".env.")
  ) {
    return true;
  }

  return SCANNED_EXTENSIONS.has(extname(normalized).toLowerCase());
}

function loadAllowlist(relativePath, gitRef = null, { explicit = false } = {}) {
  if (!relativePath) {
    return [];
  }
  const normalizedPath = relativePath.replace(/\\/g, "/");
  let rawContent = null;
  if (gitRef) {
    const objectSpec = gitRef === ":" ? `:${normalizedPath}` : `${gitRef}:${normalizedPath}`;
    try {
      rawContent = execFileSync(gitExecutable(), ["show", objectSpec], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      if (explicit) {
        throw new Error(`Allowlist not found in Git ref ${gitRef}: ${relativePath}`);
      }
      return [];
    }
  } else {
    const absolutePath = resolve(ROOT, relativePath);
    if (!existsSync(absolutePath)) {
      if (explicit) {
        throw new Error(`Allowlist not found: ${relativePath}`);
      }
      return [];
    }
    rawContent = readFileSync(absolutePath, "utf8");
  }
  const parsed = JSON.parse(rawContent);
  if (!Array.isArray(parsed.allow)) {
    throw new Error(`Allowlist must contain an "allow" array: ${relativePath}`);
  }
  return parsed.allow;
}

function isPublicEmailAddress(value) {
  const normalized = value.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex === -1) {
    return false;
  }
  let domain = normalized.slice(atIndex + 1);
  const trailingCharacters = new Set([")", ">", ".", ",", ";", ":", "'", '"', "`", "]"]);
  while (trailingCharacters.has(domain.at(-1) ?? "")) domain = domain.slice(0, -1);
  return PUBLIC_EMAIL_DOMAINS.has(domain);
}

function isSuspiciousEmail(value) {
  return !isPublicEmailAddress(value);
}

function isSuspiciousSupabaseUrl(value) {
  return !PUBLIC_SUPABASE_URLS.has(value.toLowerCase());
}

function isSyntheticOrPlaceholderEmail(value) {
  const normalized = value.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex === -1) {
    return false;
  }
  const domain = normalized.slice(atIndex + 1);
  return (
    PUBLIC_EMAIL_DOMAINS.has(domain) ||
    domain === "email.com" ||
    domain.endsWith(".test") ||
    domain.endsWith(".invalid") ||
    domain.endsWith(".local") ||
    domain.endsWith(".example")
  );
}

function isVendorPath(relativePath) {
  return /(^|\/)vendor\//.test(relativePath.replace(/\\/g, "/"));
}

function isValidStructuredEmailEntry(entry) {
  if (
    entry.category !== "Email address" ||
    typeof entry.path !== "string" ||
    entry.path.trim().length === 0 ||
    typeof entry.exact !== "string" ||
    entry.exact.trim().length === 0 ||
    typeof entry.justification !== "string" ||
    entry.justification.trim().length === 0
  ) {
    return false;
  }

  if (entry.kind === "synthetic_fixture") {
    return isSyntheticOrPlaceholderEmail(entry.exact);
  }

  if (entry.kind === "upstream_vendor_metadata") {
    return (
      isVendorPath(entry.path) &&
      typeof entry.sourceUrl === "string" &&
      /^https?:\/\/\S+$/i.test(entry.sourceUrl.trim()) &&
      typeof entry.verifiedAt === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(entry.verifiedAt.trim())
    );
  }

  if (entry.kind !== undefined) {
    return false;
  }

  return (
    typeof entry.sourceUrl === "string" &&
    /^https?:\/\/\S+$/i.test(entry.sourceUrl.trim()) &&
    typeof entry.verifiedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(entry.verifiedAt.trim())
  );
}

function isAllowed(finding, allowlist) {
  return allowlist.some((entry) => {
    if (typeof entry.path !== "string" || entry.path.trim().length === 0 || entry.path !== finding.file) {
      return false;
    }
    if (typeof entry.category !== "string" || entry.category.trim().length === 0 || entry.category !== finding.category) {
      return false;
    }
    if (finding.category === "Email address") {
      if (!isValidStructuredEmailEntry(entry)) {
        return false;
      }
      if (entry.line && entry.line !== finding.line) {
        return false;
      }
      return finding.raw.trim().toLowerCase() === entry.exact.trim().toLowerCase();
    }
    if (entry.line && entry.line !== finding.line) {
      return false;
    }
    if (entry.contains) {
      if (finding.raw !== entry.contains) {
        return false;
      }
    } else if (!entry.line) {
      return false;
    }
    return typeof entry.reason === "string" && entry.reason.trim().length > 0;
  });
}

function maskSecret(value) {
  const compact = value.replace(/\s+/g, "");
  if (compact.length <= 12) {
    return `${compact.slice(0, 3)}...`;
  }
  return `${compact.slice(0, 6)}...${compact.slice(-6)}`;
}

function maskLine(line, values) {
  const uniqueSorted = [...new Set(values)].sort((a, b) => b.length - a.length);
  let masked = line;
  for (const value of uniqueSorted) {
    masked = masked.replaceAll(value, maskSecret(value));
  }
  return masked.trim();
}

function shannonEntropy(value) {
  const counts = new Map();
  for (const char of value) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

function isSuspiciousBase64(value, line) {
  if (/data:image|<svg|integrity=|sha\d-/i.test(line)) {
    return false;
  }
  if (/^[A-Fa-f0-9]+$/.test(value)) {
    return false;
  }
  return shannonEntropy(value) >= 4.4;
}

function scanLine(file, line, lineNumber) {
  const rawFindings = [];
  const isNpmLockfile = file.replaceAll("\\", "/").split("/").at(-1) === "package-lock.json";

  for (const pattern of SECRET_PATTERNS) {
    // Lockfiles contain many integrity hashes and package metadata. Scan them
    // for credentials while keeping those expected values out of the findings.
    if (isNpmLockfile && pattern.severity !== "critical"
      && pattern.category !== "JWT token" && pattern.category !== "Sensitive URL") continue;
    pattern.regex.lastIndex = 0;
    for (const match of line.matchAll(pattern.regex)) {
      const raw = match[0];
      if (pattern.context && !matchesContext(pattern.context, line, raw, match.index)) continue;
      if (pattern.validator && !pattern.validator(raw, line)) {
        continue;
      }
      rawFindings.push({
        file,
        line: lineNumber,
        category: pattern.category,
        severity: pattern.severity,
        raw,
        documentaryAmbiguous: pattern.category === "Hash digest"
          && /\.(?:md|mdx|txt)$/i.test(file)
          && /\b(?:digest|checksum|empreinte)\b/i.test(line.slice(Math.max(0, match.index - 64), match.index + raw.length + 64))
          && !HASH_DIGEST_SENSITIVE_WORDS.test(line.slice(Math.max(0, match.index - 64), match.index + raw.length + 64))
          && !HASH_DIGEST_AUTH_CONTEXT.test(line.slice(Math.max(0, match.index - 64), match.index + raw.length + 64)),
      });
    }
  }

  if (rawFindings.length === 0) {
    return [];
  }

  const excerpt = maskLine(
    line,
    rawFindings.map((finding) => finding.raw),
  );
  return rawFindings.map((finding) => ({
    ...finding,
    excerpt,
  }));
}

function scanFile(relativePath) {
  const absolutePath = resolve(ROOT, relativePath);
  if (!existsSync(absolutePath)) {
    return [];
  }
  return scanContent(relativePath, readFileSync(absolutePath, "utf8"));
}

export function scanContent(relativePath, content) {
  const lines = content.split(/\r?\n/);
  return lines.flatMap((line, index) => scanLine(relativePath, line, index + 1));
}

function classifyFinding(finding) {
  const { documentaryAmbiguous, ...publicFinding } = finding;
  if (documentaryAmbiguous && finding.severity === "low") {
    return { ...publicFinding, disposition: "WARNING", rationale: "Hash documentaire sans contexte d'authentification ni marqueur de credential." };
  }
  return { ...publicFinding, disposition: "BLOCKING" };
}

function readGitFiles(ref, files) {
  if (files.length === 0) {
    return [];
  }

  const specs = files.map((relativePath) =>
    ref === ":" ? `:${relativePath}` : `${ref}:${relativePath}`,
  );
  const output = execFileSync(gitExecutable(), ["cat-file", "--batch"], {
    cwd: ROOT,
    input: `${specs.join("\n")}\n`,
    maxBuffer: 128 * 1024 * 1024,
  });

  const contents = [];
  let offset = 0;
  for (const spec of specs) {
    const headerEnd = output.indexOf(0x0a, offset);
    if (headerEnd === -1) {
      throw new Error(`Unexpected git cat-file response for ${spec}`);
    }
    const header = output.subarray(offset, headerEnd).toString("utf8");
    const [, type, sizeText] = header.split(" ");
    if (type !== "blob") {
      throw new Error(`Git ref does not contain a readable blob: ${spec}`);
    }
    const size = Number(sizeText);
    const dataStart = headerEnd + 1;
    const dataEnd = dataStart + size;
    contents.push(output.subarray(dataStart, dataEnd).toString("utf8"));
    offset = dataEnd + 1;
  }
  return contents;
}

function scanGitFiles(files, ref) {
  const contents = readGitFiles(ref, files);
  return files.flatMap((relativePath, index) => scanContent(relativePath, contents[index]));
}

function printSummary(findings, scannedCount, allowlistPath) {
  const blocking = findings.filter((finding) => finding.disposition !== "WARNING");
  const warnings = findings.filter((finding) => finding.disposition === "WARNING");
  if (findings.length === 0) {
    console.log(`[secret-audit] OK: ${scannedCount} file(s) scanned, no probable secret found.`);
    if (allowlistPath) {
      console.log(`[secret-audit] allowlist: ${allowlistPath}`);
    }
    return;
  }

  if (warnings.length > 0) console.warn(`[secret-audit] PASS_WITH_WARNINGS: ${warnings.length} documented ambiguous finding(s) require review.`);
  if (blocking.length > 0) console.error(`[secret-audit] FAIL: ${blocking.length} probable secret(s) or unjustified private value(s) found in ${scannedCount} scanned file(s):`);
  for (const finding of findings) {
    const print = finding.disposition === "WARNING" ? console.warn : console.error;
    print(` - ${finding.file}:${finding.line} [${finding.disposition ?? "BLOCKING"}/${finding.severity}] ${finding.category}: ${finding.excerpt}${finding.rationale ? ` — ${finding.rationale}` : ""}`);
  }
  if (blocking.length > 0) console.error("[secret-audit] Values are masked. Rotate any real exposed secret before removing it from the repo history.");
}

function writeSecretEvidence({ options, findings, scannedCount }) {
  const candidateRef = options.ref ?? options.candidateRefs[0] ?? "HEAD";
  const blocking = findings.filter((finding) => finding.disposition !== "WARNING");
  const warnings = findings.filter((finding) => finding.disposition === "WARNING");
  writeQualityEvidence({
    repositoryRoot: ROOT,
    evidenceRoot: SECURITY_EVIDENCE_ROOT,
    fileKey: "secret-audit",
    gate: "secrets",
    candidateSha: resolveCandidateShaFromRef(ROOT, candidateRef),
    candidateRef,
    status: blocking.length > 0 ? "FAIL" : warnings.length > 0 ? "PASS_WITH_WARNINGS" : "PASS",
    findings: blocking.length,
    metrics: { scannedFiles: scannedCount, warningCount: warnings.length },
    details: { scope: options.scope, warnings: warnings.map(({ file, line, category, excerpt, rationale }) => ({ file, line, category, excerpt, rationale })) },
  });
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.showHelp) {
    printHelp();
    return;
  }

  const explicitAllowlist = process.argv.slice(2).some((arg) => arg.startsWith("--allowlist="));
  try {
    let files;
    let findings;
    if (options.scope === "staged") {
      const allowlist = loadAllowlist(options.allowlistPath, ":", { explicit: explicitAllowlist });
      files = listStagedFiles().filter(shouldScan);
      findings = scanGitFiles(files, ":").filter((finding) => !isAllowed(finding, allowlist)).map(classifyFinding);
    } else if (options.scope === "ref") {
      const allowlist = loadAllowlist(options.allowlistPath, options.ref, { explicit: explicitAllowlist });
      files = listRefFiles(options.ref).filter(shouldScan);
      findings = scanGitFiles(files, options.ref).filter((finding) => !isAllowed(finding, allowlist)).map(classifyFinding);
    } else if (options.scope === "candidate") {
      const candidates = options.candidateRefs.map((ref, index) => ({
        ref,
        range: options.candidateRanges[index],
      }));
      const filesByCandidate = candidates.map(({ ref, range }) => ({
        ref,
        files: listCandidateFiles([{ range }]).filter(shouldScan),
      }));
      files = [...new Set(filesByCandidate.flatMap(({ files: candidateFiles }) => candidateFiles))];
      findings = filesByCandidate.flatMap(({ ref, files: candidateFiles }) => {
        const allowlist = loadAllowlist(options.allowlistPath, ref, { explicit: explicitAllowlist });
        return scanGitFiles(candidateFiles, ref).filter((finding) => !isAllowed(finding, allowlist)).map(classifyFinding);
      });
    } else {
      const allowlist = loadAllowlist(options.allowlistPath, null, { explicit: explicitAllowlist });
      files = listRepoFiles().filter(shouldScan);
      findings = files.flatMap(scanFile).filter((finding) => !isAllowed(finding, allowlist)).map(classifyFinding);
    }
    writeSecretEvidence({ options, findings, scannedCount: files.length });

    if (options.scope === "candidate") {
      console.log(`[secret-audit] scope: PUSH_CANDIDATE (${options.candidateRefs.length} candidate ref(s))`);
    }

    printSummary(findings, files.length, options.allowlistPath);
    if (findings.some((finding) => finding.disposition !== "WARNING")) {
      process.exit(1);
    }
  } catch (error) {
    try {
      const candidateRef = options.ref ?? options.candidateRefs[0] ?? "HEAD";
      writeQualityEvidence({
        repositoryRoot: ROOT,
        evidenceRoot: SECURITY_EVIDENCE_ROOT,
        fileKey: "secret-audit",
        gate: "secrets",
        candidateSha: resolveCandidateShaFromRef(ROOT, candidateRef),
        candidateRef,
        status: "BLOCKED",
        findings: null,
        metrics: {},
        details: { scope: options.scope, executionError: error?.constructor?.name ?? "Error" },
      });
    } catch {
      // Preserve the scanner error and its blocking exit code if evidence cannot be written.
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[secret-audit] ${message}`);
    process.exit(2);
  }
}
