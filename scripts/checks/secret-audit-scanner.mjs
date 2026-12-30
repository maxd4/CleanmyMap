export {
  SCANNED_EXTENSIONS,
  EXACT_SCANNED_FILES,
  GENERATED_UNTRACKED_PATHS,
  UNTRACKED_PATHSPEC_EXCLUDES,
  IGNORED_SEGMENTS,
  IGNORED_FILENAMES,
  isForbiddenPrivateDocPath,
  isSyntheticOrPlaceholderEmail,
};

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
const FORBIDDEN_PRIVATE_DOC_PATTERNS = [
  /^documentation\/features\/gamification\/easter-eggs-private(?:\/|$)/i,
];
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

function isForbiddenPrivateDocPath(relativePath) {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  return FORBIDDEN_PRIVATE_DOC_PATTERNS.some((pattern) => pattern.test(normalized));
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

export function scanContent(relativePath, content) {
  const lines = content.split(/\r?\n/);
  return lines.flatMap((line, index) => scanLine(relativePath, line, index + 1));
}
