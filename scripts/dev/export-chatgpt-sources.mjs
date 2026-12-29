import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { createQualityIndexZip, qualityIndexZipEntryNames } from "../reports/quality-index-zip.mjs";

const EXPECTED_SOURCE_COUNT = 25;
const PRIVATE_EXCLUDED_DOCUMENTS = Object.freeze([
  "regle-passation.md",
  "gpt-codex-hybride.md",
]);
const PRIVATE_EXCLUDED_SET = new Set(PRIVATE_EXCLUDED_DOCUMENTS.map((name) => name.toLowerCase()));
const FULL_HASH_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;

function normalizePosix(value) {
  return String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "").trim();
}

function isSafeRepoRelativePath(relativePath) {
  if (!relativePath || relativePath.includes("\0") || relativePath.includes("\\")) return false;
  if (relativePath.startsWith("/") || /^[A-Za-z]:/.test(relativePath)) return false;
  const segments = relativePath.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

const WINDOWS_RESERVED_BASENAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const UNSAFE_WINDOWS_FILENAME_CHAR_RE = /[<>:"/\\|?*\x00-\x1f\x7f]/;

function isSafeRootFilename(filename) {
  if (typeof filename !== "string" || filename.length === 0) return false;
  if (filename === "." || filename === "..") return false;
  if (UNSAFE_WINDOWS_FILENAME_CHAR_RE.test(filename)) return false;
  if (/^[A-Za-z]:/.test(filename)) return false;
  if (/[. ]$/.test(filename)) return false;
  const stem = filename.split(".")[0];
  if (WINDOWS_RESERVED_BASENAME_RE.test(stem)) return false;
  return true;
}

function assertNotPrivateDocument(candidate) {
  const normalized = normalizePosix(candidate);
  const base = path.posix.basename(normalized).toLowerCase();
  if (PRIVATE_EXCLUDED_SET.has(base) || PRIVATE_EXCLUDED_SET.has(normalized.toLowerCase())) {
    throw new Error(`CHATGPT_EXPORT_PRIVATE_DOCUMENT_FORBIDDEN: ${candidate}`);
  }
}

export function decodeStrictUtf8(buffer, label) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error(`CHATGPT_EXPORT_EMPTY_FILE: ${label}`);
  }
  if (buffer.includes(0)) {
    throw new Error(`CHATGPT_EXPORT_BINARY_OR_NUL: ${label}`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new Error(`CHATGPT_EXPORT_INVALID_UTF8: ${label}`);
  }
}

export function parseChatgptSourcesTable(markdown) {
  const text = String(markdown ?? "");
  const sectionMatch = /^##\s+Sources du projet (?:IA|ChatGPT)\b[^\n]*$/m.exec(text);
  if (!sectionMatch) {
    throw new Error("CHATGPT_EXPORT_SECTION_MISSING: expected a supported project sources section.");
  }
  const afterHeading = text.slice(sectionMatch.index + sectionMatch[0].length);
  const nextHeadingMatch = /\n##\s+/.exec(afterHeading);
  const sectionBody = nextHeadingMatch ? afterHeading.slice(0, nextHeadingMatch.index) : afterHeading;

  const entries = [];
  const seenIndices = new Set();
  const seenPaths = new Set();
  const seenDestNames = new Set();

  for (const rawLine of sectionBody.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length !== 4) continue;
    if (!/^\d+$/.test(cells[0])) continue;

    const indexNumber = Number(cells[0]);
    if (seenIndices.has(indexNumber)) {
      throw new Error(`CHATGPT_EXPORT_DUPLICATE_INDEX: ${indexNumber}`);
    }
    seenIndices.add(indexNumber);
    const pathCell = cells[1];
    const destCell = cells[3];

    const linkMatch = /^\[`([^`]+)`\]\(([^)]+)\)$/.exec(pathCell);
    const rawSourcePath = linkMatch ? linkMatch[1] : pathCell.replace(/^`|`$/g, "");
    const canonicalPath = normalizePosix(rawSourcePath);

    if (linkMatch) {
      const linkTarget = normalizePosix(linkMatch[2]);
      if (linkTarget !== canonicalPath) {
        throw new Error(`CHATGPT_EXPORT_LINK_MISMATCH: row ${indexNumber} label '${canonicalPath}' != link '${linkTarget}'.`);
      }
    }

    const destMatch = /^`([^`]+)`$/.exec(destCell);
    const destName = destMatch ? destMatch[1] : destCell.trim();

    if (!isSafeRepoRelativePath(canonicalPath)) {
      throw new Error(`CHATGPT_EXPORT_UNSAFE_SOURCE_PATH: row ${indexNumber} '${canonicalPath}'.`);
    }
    if (!isSafeRootFilename(destName)) {
      throw new Error(`CHATGPT_EXPORT_UNSAFE_DEST_NAME: row ${indexNumber} '${destName}'.`);
    }
    assertNotPrivateDocument(canonicalPath);
    assertNotPrivateDocument(destName);

    const pathKey = canonicalPath.toLowerCase();
    if (seenPaths.has(pathKey)) {
      throw new Error(`CHATGPT_EXPORT_DUPLICATE_PATH: ${canonicalPath}`);
    }
    seenPaths.add(pathKey);

    const destKey = destName.normalize("NFC").toLowerCase();
    if (seenDestNames.has(destKey)) {
      throw new Error(`CHATGPT_EXPORT_DUPLICATE_DEST_NAME: ${destName}`);
    }
    seenDestNames.add(destKey);

    entries.push({ index: indexNumber, sourcePath: canonicalPath, destName });
  }

  if (entries.length !== EXPECTED_SOURCE_COUNT) {
    throw new Error(`CHATGPT_EXPORT_INVALID_COUNT: expected ${EXPECTED_SOURCE_COUNT} sources, found ${entries.length}.`);
  }

  return entries;
}

function defaultRunGit(repositoryRoot, args, { encoding = "utf8" } = {}) {
  return execFileSync(gitExecutable(), args, {
    cwd: repositoryRoot,
    encoding,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function exportChatgptSources({
  repositoryRoot = process.cwd(),
  remoteRef = "origin/main",
  fetchRemote = true,
  outputDir = "artifacts/chatgpt-sources",
  runGit = defaultRunGit,
} = {}) {
  if (fetchRemote) {
    runGit(repositoryRoot, ["fetch", "origin", "main"]);
  }

  const sourceSha = String(runGit(repositoryRoot, ["rev-parse", remoteRef])).trim();
  if (!FULL_HASH_PATTERN.test(sourceSha)) {
    throw new Error(`CHATGPT_EXPORT_INVALID_SHA: ${sourceSha}`);
  }
  const shortSha = String(runGit(repositoryRoot, ["rev-parse", "--short=9", sourceSha])).trim();

  let workflowBuffer;
  let workflowSourcePath = "AI_WORKFLOW.md";
  try {
    workflowBuffer = runGit(repositoryRoot, ["cat-file", "blob", `${sourceSha}:AI_WORKFLOW.md`], { encoding: null });
  } catch {
    // Historical compatibility: this path is only a fallback for pre-rename SHAs.
    workflowSourcePath = "CHATGPT.md";
    try {
      // Historical compatibility: only read the legacy path from this exact pre-rename SHA.
      workflowBuffer = runGit(repositoryRoot, ["cat-file", "blob", `${sourceSha}:CHATGPT.md`], { encoding: null });
    } catch {
      throw new Error(`CHATGPT_EXPORT_MISSING_WORKFLOW_MD: AI_WORKFLOW.md (or historical CHATGPT.md) not found at ${sourceSha}.`);
    }
  }
  const workflowMarkdown = decodeStrictUtf8(workflowBuffer, `${sourceSha}:${workflowSourcePath}`);
  const entries = parseChatgptSourcesTable(workflowMarkdown);

  const zipEntries = [];
  for (const entry of entries) {
    let blob;
    try {
      blob = runGit(repositoryRoot, ["cat-file", "blob", `${sourceSha}:${entry.sourcePath}`], { encoding: null });
    } catch {
      throw new Error(`CHATGPT_EXPORT_MISSING_BLOB: ${entry.sourcePath} not found at ${sourceSha}.`);
    }
    decodeStrictUtf8(blob, `${sourceSha}:${entry.sourcePath}`);
    zipEntries.push({ name: entry.destName, data: blob });
  }

  const zipBuffer = createQualityIndexZip(zipEntries);
  const actualNames = qualityIndexZipEntryNames(zipBuffer);
  if (
    actualNames.length !== EXPECTED_SOURCE_COUNT
    || JSON.stringify(actualNames) !== JSON.stringify(entries.map((item) => item.destName))
  ) {
    throw new Error(`CHATGPT_EXPORT_ZIP_INVENTORY_MISMATCH: archive entries do not match the ${EXPECTED_SOURCE_COUNT} parsed sources.`);
  }

  const zipSha256 = createHash("sha256").update(zipBuffer).digest("hex");
  const resolvedOutputDir = resolvePathWithinRoot(repositoryRoot, outputDir, { label: "ChatGPT export directory" });
  const zipFilename = `CleanMyMap-ChatGPT-Sources-${shortSha}.zip`;
  const zipPath = path.join(resolvedOutputDir, zipFilename);

  fs.mkdirSync(resolvedOutputDir, { recursive: true });
  if (fs.lstatSync(resolvedOutputDir).isSymbolicLink()) {
    throw new Error(`CHATGPT_EXPORT_UNSAFE_OUTPUT_DIR_SYMLINK: ${resolvedOutputDir}`);
  }
  try {
    if (fs.lstatSync(zipPath).isSymbolicLink()) {
      throw new Error(`CHATGPT_EXPORT_UNSAFE_TARGET_SYMLINK: ${zipPath}`);
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const temporaryDir = fs.mkdtempSync(path.join(resolvedOutputDir, ".tmp-export-"));
  const temporaryPath = path.join(temporaryDir, `${zipFilename}.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporaryPath, zipBuffer, { flag: "wx", mode: 0o600 });
    fs.renameSync(temporaryPath, zipPath);
  } finally {
    fs.rmSync(temporaryDir, { recursive: true, force: true });
  }

  return {
    sourceSha,
    workflowSourcePath,
    shortSha,
    zipPath,
    zipRelativePath: path.relative(repositoryRoot, zipPath).replaceAll("\\", "/"),
    zipSha256,
    exportedCount: entries.length,
    entries,
  };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const jsonOutput = args.has("--json");
  const fetchRemote = !args.has("--no-fetch");
  const refArg = process.argv.find((arg) => arg.startsWith("--ref="))?.slice("--ref=".length);
  const result = exportChatgptSources({
    repositoryRoot: process.cwd(),
    remoteRef: refArg || "origin/main",
    fetchRemote,
  });

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`SOURCE_SHA: ${result.sourceSha}`);
  console.log(`ZIP_PATH: ${result.zipRelativePath}`);
  console.log(`ZIP_SHA256: ${result.zipSha256}`);
  console.log(`EXPORTED_FILES: ${result.exportedCount}`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
