#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolveCandidateShaFromRef, writeQualityEvidence } from "./quality-evidence.mjs";
import {
  EXACT_SCANNED_FILES,
  GENERATED_UNTRACKED_PATHS,
  IGNORED_FILENAMES,
  IGNORED_SEGMENTS,
  SCANNED_EXTENSIONS,
  UNTRACKED_PATHSPEC_EXCLUDES,
  isForbiddenPrivateDocPath,
  isSyntheticOrPlaceholderEmail,
  scanContent,
} from "./secret-audit-scanner.mjs";
export { scanContent } from "./secret-audit-scanner.mjs";

const ROOT = resolve(".");
const DEFAULT_ALLOWLIST = "scripts/checks/secret-audit.allowlist.json";
const SECURITY_EVIDENCE_ROOT = "artifacts/ci/security-evidence";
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

const FORBIDDEN_PRIVATE_PATH_CATEGORY = "Forbidden private documentation path";

function createForbiddenPathFinding(relativePath) {
  return {
    file: relativePath,
    line: 1,
    category: FORBIDDEN_PRIVATE_PATH_CATEGORY,
    severity: "critical",
    raw: relativePath,
    excerpt: `${relativePath} (private documentation must never enter Git history)`,
  };
}

function isAllowed(finding, allowlist) {
  if (finding.category === FORBIDDEN_PRIVATE_PATH_CATEGORY) {
    return false;
  }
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

function scanFile(relativePath) {
  const absolutePath = resolve(ROOT, relativePath);
  if (!existsSync(absolutePath)) {
    return [];
  }
  return scanContent(relativePath, readFileSync(absolutePath, "utf8"));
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
      const rawFiles = listStagedFiles();
      const forbidden = rawFiles.filter(isForbiddenPrivateDocPath).map(createForbiddenPathFinding);
      files = rawFiles.filter(shouldScan);
      findings = [...forbidden, ...scanGitFiles(files, ":").filter((finding) => !isAllowed(finding, allowlist))].map(classifyFinding);
    } else if (options.scope === "ref") {
      const allowlist = loadAllowlist(options.allowlistPath, options.ref, { explicit: explicitAllowlist });
      const rawFiles = listRefFiles(options.ref);
      const forbidden = rawFiles.filter(isForbiddenPrivateDocPath).map(createForbiddenPathFinding);
      files = rawFiles.filter(shouldScan);
      findings = [...forbidden, ...scanGitFiles(files, options.ref).filter((finding) => !isAllowed(finding, allowlist))].map(classifyFinding);
    } else if (options.scope === "candidate") {
      const candidates = options.candidateRefs.map((ref, index) => ({
        ref,
        range: options.candidateRanges[index],
      }));
      const filesByCandidate = candidates.map(({ ref, range }) => {
        const rawFiles = listCandidateFiles([{ range }]);
        return {
          ref,
          forbidden: rawFiles.filter(isForbiddenPrivateDocPath).map(createForbiddenPathFinding),
          files: rawFiles.filter(shouldScan),
        };
      });
      files = [...new Set(filesByCandidate.flatMap(({ files: candidateFiles }) => candidateFiles))];
      findings = filesByCandidate.flatMap(({ ref, forbidden, files: candidateFiles }) => {
        const allowlist = loadAllowlist(options.allowlistPath, ref, { explicit: explicitAllowlist });
        return [...forbidden, ...scanGitFiles(candidateFiles, ref).filter((finding) => !isAllowed(finding, allowlist))].map(classifyFinding);
      });
    } else {
      const allowlist = loadAllowlist(options.allowlistPath, null, { explicit: explicitAllowlist });
      const rawFiles = listRepoFiles();
      const forbidden = rawFiles.filter(isForbiddenPrivateDocPath).map(createForbiddenPathFinding);
      files = rawFiles.filter(shouldScan);
      findings = [...forbidden, ...files.flatMap(scanFile).filter((finding) => !isAllowed(finding, allowlist))].map(classifyFinding);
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
