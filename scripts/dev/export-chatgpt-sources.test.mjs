import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import { gitExecutable } from "../ci/git-executable.mjs";
import { createQualityIndexZip, qualityIndexZipEntryNames } from "../reports/quality-index-zip.mjs";
import {
  decodeStrictUtf8,
  exportChatgptSources,
  parseChatgptSourcesTable,
} from "./export-chatgpt-sources.mjs";

function git(root, args, { encoding = "utf8" } = {}) {
  return execFileSync(gitExecutable(), args, {
    cwd: root,
    encoding,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function inflateZipEntries(zipBuffer) {
  const end = zipBuffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "EOCD header must exist");
  const count = zipBuffer.readUInt16LE(end + 10);
  const centralOffset = zipBuffer.readUInt32LE(end + 16);
  const result = new Map();
  let cursor = centralOffset;
  for (let i = 0; i < count; i += 1) {
    assert.equal(zipBuffer.readUInt32LE(cursor), 0x02014b50);
    const crc = zipBuffer.readUInt32LE(cursor + 16);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");

    assert.equal(zipBuffer.readUInt32LE(localOffset), 0x04034b50);
    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = zipBuffer.subarray(dataStart, dataStart + compressedSize);
    const data = zlib.inflateRawSync(compressed);
    assert.equal(data.length, uncompressedSize);
    if (typeof zlib.crc32 === "function") {
      assert.equal(zlib.crc32(data) >>> 0, crc);
    }
    result.set(name, data);
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return result;
}

function buildValidMarkdown(overrides = new Map(), { legacy = false } = {}) {
  const rows = [];
  for (let i = 1; i <= 25; i += 1) {
    const workflowPath = legacy ? "CHATGPT.md" : "AI_WORKFLOW.md";
    const defaultPath = i === 1 ? "AGENTS.md" : i === 2 ? workflowPath : `docs/doc-${i}.md`;
    const defaultDest = i === 1 ? "AGENTS.md" : i === 2 ? workflowPath : `DOC_${i}.md`;
    const row = overrides.get(i) ?? { sourcePath: defaultPath, linkTarget: defaultPath, destName: defaultDest };
    rows.push(`| ${i} | [\`${row.sourcePath}\`](./${row.linkTarget}) | Utilite ${i} | \`${row.destName}\` |`);
  }
  return [
    legacy ? "# Contribution ChatGPT" : "# Workflow des agents IA",
    "",
    legacy ? "## Sources du projet ChatGPT (25 emplacements)" : "## Sources du projet IA (25 emplacements)",
    "",
    "| N° | Chemin canonique sur main | Utilité | Nom conseillé dans les sources du projet |",
    "|---:|---|---|---|",
    ...rows,
    "",
    "## Validation et compte rendu",
  ].join("\n");
}

function createFixtureRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-chatgpt-export-"));
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-chatgpt-bare-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(bare, { recursive: true, force: true });
  });
  git(bare, ["init", "--bare", "--quiet"]);
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Test"]);
  git(root, ["config", "user.email", "test@example.invalid"]);
  git(root, ["branch", "-M", "main"]);
  git(root, ["remote", "add", "origin", bare]);

  const markdown = buildValidMarkdown(new Map(), { legacy: true });
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# AGENTS\nRègles.\n");
  fs.writeFileSync(path.join(root, "CHATGPT.md"), markdown);
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  for (let i = 3; i <= 25; i += 1) {
    fs.writeFileSync(path.join(root, `docs/doc-${i}.md`), `# Document ${i}\nContenu UTF-8 éàù.\n`);
  }
  // Private docs that must never be exported
  fs.writeFileSync(path.join(root, "regle-passation.md"), "PRIVATE_1\n");
  fs.writeFileSync(path.join(root, "gpt-codex-hybride.md"), "PRIVATE_3\n");

  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "historical 25 sources"]);
  const legacySha = git(root, ["rev-parse", "HEAD"]).trim();
  fs.rmSync(path.join(root, "CHATGPT.md"));
  fs.writeFileSync(path.join(root, "AI_WORKFLOW.md"), buildValidMarkdown());
  git(root, ["add", "-A"]);
  git(root, ["commit", "--quiet", "-m", "rename workflow sources"]);
  git(root, ["push", "--quiet", "-u", "origin", "main"]);
  const baseSha = git(root, ["rev-parse", "HEAD"]).trim();
  return { root, bare, baseSha, legacySha };
}

test("export reads the legacy workflow only for a pre-rename SHA", (t) => {
  const { root, legacySha } = createFixtureRepo(t);
  const exported = exportChatgptSources({ repositoryRoot: root, remoteRef: legacySha, fetchRemote: false });
  assert.equal(exported.sourceSha, legacySha);
  assert.equal(exported.workflowSourcePath, "CHATGPT.md");
  assert.equal(exported.exportedCount, 25);
});

test("real repository export produces reproducible 25-file ZIP matching exact Git blobs on HEAD", (t) => {
  const repositoryRoot = process.cwd();
  const tempOut = path.relative(repositoryRoot, fs.mkdtempSync(path.join(repositoryRoot, "artifacts", "chatgpt-test-")));
  t.after(() => fs.rmSync(path.join(repositoryRoot, tempOut), { recursive: true, force: true }));

  const first = exportChatgptSources({ repositoryRoot, remoteRef: "HEAD", fetchRemote: false, outputDir: tempOut });
  const second = exportChatgptSources({ repositoryRoot, remoteRef: "HEAD", fetchRemote: false, outputDir: tempOut });

  assert.equal(first.exportedCount, 25);
  assert.equal(first.zipSha256, second.zipSha256);
  const zipBytes1 = fs.readFileSync(first.zipPath);
  const zipBytes2 = fs.readFileSync(second.zipPath);
  assert.ok(zipBytes1.equals(zipBytes2), "ZIP bytes must be deterministic for the same SHA");
  assert.equal(createHash("sha256").update(zipBytes1).digest("hex"), first.zipSha256);
  assert.match(path.basename(first.zipPath), /^CleanMyMap-ChatGPT-Sources-[0-9a-f]{9}\.zip$/);

  const entryNames = qualityIndexZipEntryNames(zipBytes1);
  assert.equal(entryNames.length, 25);
  assert.ok(entryNames.every((name) => !name.includes("/") && !name.includes("\\")));
  for (const privateDoc of ["regle-passation.md", "gpt-codex-hybride.md"]) {
    assert.ok(!entryNames.some((name) => name.toLowerCase().includes(privateDoc.toLowerCase())));
  }

  for (const [sourcePath, destName] of [
    ["documentation/operations/COMMIT_REVIEW_PROTOCOL.md", "COMMIT_REVIEW_PROTOCOL.md"],
    ["documentation/operations/PROMPT_AUTHORING_PROTOCOL.md", "PROMPT_AUTHORING_PROTOCOL.md"],
    ["documentation/operations/agent-memory-governance.md", "AGENT_MEMORY_GOVERNANCE.md"],
  ]) {
    assert.ok(first.entries.some((entry) => entry.sourcePath === sourcePath && entry.destName === destName), `missing canonical source ${sourcePath}`);
    assert.ok(entryNames.includes(destName), `missing ZIP entry ${destName}`);
  }

  const inflated = inflateZipEntries(zipBytes1);
  assert.equal(inflated.size, 25);
  for (const entry of first.entries) {
    const expectedBlob = git(repositoryRoot, ["cat-file", "blob", `${first.sourceSha}:${entry.sourcePath}`], { encoding: null });
    assert.ok(inflated.get(entry.destName).equals(expectedBlob), `blob mismatch for ${entry.sourcePath}`);
  }
});

test("parseChatgptSourcesTable rejects collisions, missing/extra rows, unsafe paths, link mismatch, and private docs", () => {
  assert.equal(parseChatgptSourcesTable(buildValidMarkdown()).length, 25);
  assert.throws(() => parseChatgptSourcesTable("# No section"), /SECTION_MISSING/);

  // 24 rows
  const tooFew = buildValidMarkdown().replace(/\| 25 \|[^\n]+\n/, "");
  assert.throws(() => parseChatgptSourcesTable(tooFew), /INVALID_COUNT/);

  // Duplicate destination name (case-insensitive collision)
  assert.throws(
    () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: "docs/doc-4.md", linkTarget: "docs/doc-4.md", destName: "doc_3.md" }]]))),
    /DUPLICATE_DEST_NAME/
  );

  // Duplicate source path
  assert.throws(
    () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: "docs/doc-3.md", linkTarget: "docs/doc-3.md", destName: "DOC_4.md" }]]))),
    /DUPLICATE_PATH/
  );

  // Link mismatch
  assert.throws(
    () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: "docs/doc-4.md", linkTarget: "docs/other.md", destName: "DOC_4.md" }]]))),
    /LINK_MISMATCH/
  );

  // Unsafe paths
  assert.throws(
    () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: "../secret.md", linkTarget: "../secret.md", destName: "DOC_4.md" }]]))),
    /UNSAFE_SOURCE_PATH/
  );
  // Unsafe destination names (Windows reserved devices, drive-relative, ADS streams, trailing dot/space, control chars)
  for (const unsafeDest of [
    "sub/DOC_4.md",
    "C:escape.md",
    "CON.md",
    "AUX.md",
    "PRN.md",
    "NUL.md",
    "COM1.md",
    "LPT1.md",
    "DOC.md:stream",
    "DOC_4.md.",
    "DOC_4.md ",
    "DOC\u0007_4.md",
  ]) {
    assert.throws(
      () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: "docs/doc-4.md", linkTarget: "docs/doc-4.md", destName: unsafeDest }]]))),
      /UNSAFE_DEST_NAME/,
      `expected UNSAFE_DEST_NAME for ${JSON.stringify(unsafeDest)}`
    );
  }

  // Duplicate row indices
  const duplicateIndexMd = buildValidMarkdown(new Map([[4, { sourcePath: "docs/doc-4.md", linkTarget: "docs/doc-4.md", destName: "DOC_4.md" }]]))
    .replace("| 4 |", "| 3 |");
  assert.throws(() => parseChatgptSourcesTable(duplicateIndexMd), /DUPLICATE_INDEX/);

  // Unicode NFC/NFD normalization collision
  assert.throws(
    () => parseChatgptSourcesTable(buildValidMarkdown(new Map([
      [3, { sourcePath: "docs/doc-3.md", linkTarget: "docs/doc-3.md", destName: "CAF\u00c9.md" }],
      [4, { sourcePath: "docs/doc-4.md", linkTarget: "docs/doc-4.md", destName: "CAFE\u0301.md" }],
    ]))),
    /DUPLICATE_DEST_NAME/
  );

  // Private documents excluded
  for (const priv of ["regle-passation.md", "gpt-codex-hybride.md"]) {
    assert.throws(
      () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: priv, linkTarget: priv, destName: "DOC_4.md" }]]))),
      /PRIVATE_DOCUMENT_FORBIDDEN/
    );
    assert.throws(
      () => parseChatgptSourcesTable(buildValidMarkdown(new Map([[4, { sourcePath: "docs/doc-4.md", linkTarget: "docs/doc-4.md", destName: priv }]]))),
      /PRIVATE_DOCUMENT_FORBIDDEN/
    );
  }
});

test("decodeStrictUtf8 rejects empty, NUL-containing, and invalid UTF-8 buffers", () => {
  assert.throws(() => decodeStrictUtf8(Buffer.alloc(0), "empty.md"), /EMPTY_FILE/);
  assert.throws(() => decodeStrictUtf8(Buffer.from([0x61, 0x00, 0x62]), "nul.md"), /BINARY_OR_NUL/);
  assert.throws(() => decodeStrictUtf8(Buffer.from([0xff, 0xfe, 0xfd]), "bad.md"), /INVALID_UTF8/);
});

test("export ignores local staged/unstaged edits, handles concurrent remote advance without mixing revisions, and leaves no partial ZIP on error", (t) => {
  const { root, bare, baseSha } = createFixtureRepo(t);

  // Dirty local worktree + staged changes on AI_WORKFLOW.md and AGENTS.md
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# DIRTY STAGED AGENTS\n");
  git(root, ["add", "AGENTS.md"]);
  fs.writeFileSync(path.join(root, "AI_WORKFLOW.md"), "# DIRTY UNSTAGED WORKFLOW\n");
  fs.writeFileSync(path.join(root, "docs/doc-3.md"), "# DIRTY UNSTAGED DOC 3\n");

  const exported = exportChatgptSources({ repositoryRoot: root, remoteRef: "origin/main", fetchRemote: true });
  assert.equal(exported.sourceSha, baseSha);
  const inflated = inflateZipEntries(fs.readFileSync(exported.zipPath));
  assert.equal(inflated.get("AGENTS.md").toString("utf8"), "# AGENTS\nRègles.\n");
  assert.equal(inflated.get("DOC_3.md").toString("utf8"), "# Document 3\nContenu UTF-8 éàù.\n");

  // Real concurrent remote advance: move origin/main in bare repo right after sourceSha resolution
  const concurrentClone = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-concurrent-"));
  t.after(() => fs.rmSync(concurrentClone, { recursive: true, force: true }));
  git(concurrentClone, ["clone", "--quiet", "-b", "main", bare, "."]);
  git(concurrentClone, ["config", "user.name", "Concurrent"]);
  git(concurrentClone, ["config", "user.email", "c@example.invalid"]);
  fs.writeFileSync(path.join(concurrentClone, "docs/doc-3.md"), "# CONCURRENT DOC 3\n");
  git(concurrentClone, ["add", "docs/doc-3.md"]);
  git(concurrentClone, ["commit", "--quiet", "-m", "concurrent advance"]);
  const secondSha = git(concurrentClone, ["rev-parse", "HEAD"]).trim();
  assert.notEqual(secondSha, baseSha);

  let advancedRemote = false;
  const concurrentRunGit = (repoRoot, args, opts) => {
    const out = execFileSync(gitExecutable(), args, {
      cwd: repoRoot,
      encoding: opts && "encoding" in opts ? opts.encoding : "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    if (args[0] === "rev-parse" && args[1] === "origin/main" && !advancedRemote) {
      advancedRemote = true;
      git(concurrentClone, ["push", "--quiet", "origin", "main"]);
      git(root, ["fetch", "--quiet", "origin", "main"]);
      assert.equal(git(bare, ["rev-parse", "refs/heads/main"]).trim(), secondSha);
      assert.equal(git(root, ["rev-parse", "origin/main"]).trim(), secondSha);
    }
    return out;
  };
  const pinned = exportChatgptSources({ repositoryRoot: root, remoteRef: "origin/main", fetchRemote: false, runGit: concurrentRunGit });
  assert.equal(advancedRemote, true);
  assert.equal(pinned.sourceSha, baseSha);
  assert.equal(inflateZipEntries(fs.readFileSync(pinned.zipPath)).get("DOC_3.md").toString("utf8"), "# Document 3\nContenu UTF-8 éàù.\n");

  // Subsequent export picks up the new origin/main SHA cleanly
  const afterAdvance = exportChatgptSources({ repositoryRoot: root, remoteRef: "origin/main", fetchRemote: true });
  assert.equal(afterAdvance.sourceSha, secondSha);
  assert.equal(inflateZipEntries(fs.readFileSync(afterAdvance.zipPath)).get("DOC_3.md").toString("utf8"), "# CONCURRENT DOC 3\n");

  // Missing blob fails explicitly and leaves no partial output in a fresh directory
  const failOutDir = "artifacts/chatgpt-fail-out";
  const missingDocRepo = createFixtureRepo(t);
  fs.rmSync(path.join(missingDocRepo.root, "docs/doc-22.md"));
  git(missingDocRepo.root, ["add", "docs/doc-22.md"]);
  git(missingDocRepo.root, ["commit", "--quiet", "-m", "delete doc-22"]);
  git(missingDocRepo.root, ["push", "--quiet", "origin", "main"]);
  assert.throws(
    () => exportChatgptSources({ repositoryRoot: missingDocRepo.root, outputDir: failOutDir }),
    /MISSING_BLOB/
  );
  assert.equal(fs.existsSync(path.join(missingDocRepo.root, failOutDir)), false);
});

test("CLI execution succeeds with --no-fetch --ref=HEAD --json and fails cleanly on invalid ref", () => {
  const stdout = execFileSync(process.execPath, [
    path.resolve(process.cwd(), "scripts/dev/export-chatgpt-sources.mjs"),
    "--no-fetch",
    "--ref=HEAD",
    "--json",
  ], { cwd: process.cwd(), encoding: "utf8" });
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.exportedCount, 25);
  assert.ok(fs.existsSync(parsed.zipPath));

  assert.throws(
    () => execFileSync(process.execPath, [
      path.resolve(process.cwd(), "scripts/dev/export-chatgpt-sources.mjs"),
      "--no-fetch",
      "--ref=refs/heads/nonexistent-branch-for-test",
    ], { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
    (error) => error.status === 1
  );

  // Non-regression of existing ZIP producer
  const sampleZip = createQualityIndexZip([{ name: "a.txt", data: Buffer.from("ok") }]);
  assert.deepEqual(qualityIndexZipEntryNames(sampleZip), ["a.txt"]);

  // CLI text output (non-json) and error branches (missing workflow source, invalid SHA)
  const textOut = execFileSync(process.execPath, [
    path.resolve(process.cwd(), "scripts/dev/export-chatgpt-sources.mjs"),
    "--no-fetch",
    "--ref=HEAD",
  ], { cwd: process.cwd(), encoding: "utf8" });
  assert.match(textOut, /SOURCE_SHA: [0-9a-f]{40}/);
  assert.match(textOut, /EXPORTED_FILES: 25/);

  assert.throws(
    () => exportChatgptSources({
      repositoryRoot: process.cwd(),
      fetchRemote: false,
      runGit: () => "not-a-sha\n",
    }),
    /INVALID_SHA/
  );
  assert.throws(
    () => exportChatgptSources({
      repositoryRoot: process.cwd(),
      fetchRemote: false,
      runGit: (_r, args) => {
        if (args[0] === "rev-parse" && args[1] === "--short=9") return "123456789\n";
        if (args[0] === "rev-parse") return `${"a".repeat(40)}\n`;
        throw new Error("missing blob");
      },
    }),
    /MISSING_WORKFLOW_MD/
  );
});

test("export refuses symlinked output/target and never overwrites foreign files via predictable temp symlinks", (t) => {
  const { root } = createFixtureRepo(t);
  const foreignFile = path.join(root, "foreign-secret.txt");
  fs.writeFileSync(foreignFile, "DO_NOT_OVERWRITE\n");

  const outDir = path.join(root, "artifacts/chatgpt-sources");
  fs.mkdirSync(outDir, { recursive: true });
  const shortSha = git(root, ["rev-parse", "--short=9", "HEAD"]).trim();
  const zipFilename = `CleanMyMap-ChatGPT-Sources-${shortSha}.zip`;
  const predictableTmp = path.join(outDir, `${zipFilename}.${process.pid}.tmp`);

  // Pre-existing predictable temp symlink must not be followed or overwrite foreignFile
  let symlinkSupported = true;
  try {
    fs.symlinkSync(foreignFile, predictableTmp);
  } catch {
    symlinkSupported = false;
  }

  const exported = exportChatgptSources({ repositoryRoot: root, remoteRef: "HEAD", fetchRemote: false });
  assert.equal(fs.readFileSync(foreignFile, "utf8"), "DO_NOT_OVERWRITE\n");
  assert.equal(fs.lstatSync(exported.zipPath).isSymbolicLink(), false);

  if (symlinkSupported) {
    fs.rmSync(exported.zipPath, { force: true });
    fs.symlinkSync(foreignFile, exported.zipPath);
    assert.throws(
      () => exportChatgptSources({ repositoryRoot: root, remoteRef: "HEAD", fetchRemote: false }),
      /UNSAFE_TARGET_SYMLINK/
    );
    assert.equal(fs.readFileSync(foreignFile, "utf8"), "DO_NOT_OVERWRITE\n");
  }
});
