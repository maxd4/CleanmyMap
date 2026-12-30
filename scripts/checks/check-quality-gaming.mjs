#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { compareBaselineTightening, isQualityBaselinePath } from "./lot-quality-baseline.mjs";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { collectRenamedCandidateRecords, createIsolatedCandidateTree, parseGitDiffLines } from "./lot-quality-import-graph.mjs";
import {
  classifyComplexityCategory,
  getComplexityTarget,
  listFunctionSyntaxMetadata,
} from "./complexity-policy.mjs";
import { FILE_KIND_POLICY } from "./top-heavy-policy.mjs";
import { measureSourceLineMetrics } from "./quality-gaming-source-metrics.mjs";
import { isAppendOnlyTopHeavyScopeExpansion } from "./quality-scope-expansion.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../..");
const MAX_FILES = 500;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const SOURCE_EXTENSIONS = /\.(?:[cm]?[jt]sx?)$/i;
const COMMENT_OR_BLANK = /^\s*(?:\/\/.*|\/\*.*\*\/|\*.*)?\s*$/;
const INTEGRITY_PATH = /(?:^|\/)scripts\/checks\/[^/]*(?:baseline|justifications)\.json$|(?:^|\/)scripts\/checks\/(?:complexity-policy|top-heavy[^/]*)\.(?:mjs|js|json)$/i;

function runGit(args, { cwd = ROOT, env = process.env } = {}) {
  const result = spawnSync(gitExecutable(), args, {
    cwd,
    encoding: "utf8",
    env: trustedCommandEnvironment(env),
    shell: false,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const detail = result.error?.message ?? result.stderr?.trim() ?? `exit ${result.status}`;
    throw new Error(`git ${args[0]} failed: ${detail}`);
  }
  return result.stdout ?? "";
}

function readGitBlobs(ref, files, { cwd = ROOT } = {}) {
  if (files.length === 0) return new Map();
  const result = spawnSync(gitExecutable(), ["cat-file", "--batch"], {
    cwd,
    input: files.map((file) => `${ref}:${file}`).join("\n") + "\n",
    encoding: null,
    env: trustedCommandEnvironment(),
    shell: false,
    windowsHide: true,
    maxBuffer: MAX_TOTAL_BYTES + 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error(`git cat-file --batch failed: ${result.error?.message ?? result.stderr?.toString("utf8") ?? result.status}`);
  const output = result.stdout ?? Buffer.alloc(0);
  const values = new Map();
  let cursor = 0;
  for (const file of files) {
    const headerEnd = output.indexOf(10, cursor);
    if (headerEnd < 0) throw new Error("git cat-file returned an incomplete blob header.");
    const header = output.subarray(cursor, headerEnd).toString("utf8");
    cursor = headerEnd + 1;
    const size = header.match(/\bblob (\d+)$/)?.[1];
    if (!size) {
      values.set(file, "");
      continue;
    }
    const byteLength = Number(size);
    if (byteLength > MAX_FILE_BYTES) throw new Error(`quality-gaming file exceeds ${MAX_FILE_BYTES} bytes: ${file}`);
    const end = cursor + byteLength;
    if (end > output.length) throw new Error("git cat-file returned an incomplete blob body.");
    values.set(file, output.subarray(cursor, end).toString("utf8"));
    cursor = end + 1;
  }
  return values;
}

function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function safeRepositoryPath(file, root = ROOT) {
  const normalized = normalizePath(file);
  const absolute = resolvePathWithinRoot(root, normalized, { label: "quality-gaming path" });
  return { normalized, absolute };
}

function getChangedPaths(baseRef, candidateRef, explicitFiles) {
  if (explicitFiles?.length) return [...new Set(explicitFiles.map(normalizePath))].sort();
  const args = ["diff", "--name-only", "--diff-filter=ACDMRT", "-z"];
  if (baseRef) args.push(baseRef, candidateRef ?? "HEAD");
  else args.push("HEAD");
  const tracked = runGit([...args, "--"]).split("\0").filter(Boolean);
  if (baseRef || candidateRef) return [...new Set(tracked.map(normalizePath))].sort();
  const untracked = runGit(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
  return [...new Set([...tracked, ...untracked].map(normalizePath))].sort();
}

function readAfterText(absolute, blobMap, normalized, candidateRef) {
  if (candidateRef) return blobMap?.get(normalized) ?? "";
  try { return fs.readFileSync(absolute, "utf8"); }
  catch (error) { if (error?.code === "ENOENT") return ""; throw error; }
}

function diffForFile(normalized, beforeText, afterText, baseRef, candidateRef, root = ROOT, isAdded = false) {
  if (isAdded || (!baseRef && !beforeText)) {
    const lines = afterText.split(/\r?\n/);
    return `@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}`;
  }
  const args = ["diff", "--no-ext-diff", "--unified=0"];
  if (baseRef && candidateRef) args.push(baseRef, candidateRef);
  else if (baseRef) args.push(baseRef);
  else args.push("HEAD");
  return runGit([...args, "--", normalized], { cwd: root });
}

function readChangedFile(file, beforeBlobs, afterBlobs, baseRef, candidateRef, root = ROOT, isAdded = false) {
  const { normalized, absolute } = safeRepositoryPath(file, root);
  if (!SOURCE_EXTENSIONS.test(normalized) && !normalized.endsWith(".md") && !normalized.endsWith(".json")) return null;
  const beforeText = isAdded ? "" : beforeBlobs.get(normalized) ?? "";
  const afterText = readAfterText(absolute, afterBlobs, normalized, candidateRef);
  const sourceBytes = Buffer.byteLength(beforeText, "utf8") + Buffer.byteLength(afterText, "utf8");
  if (sourceBytes > MAX_FILE_BYTES) throw new Error(`quality-gaming file exceeds ${MAX_FILE_BYTES} bytes: ${normalized}`);
  const delta = parseGitDiffLines(diffForFile(normalized, beforeText, afterText, baseRef, candidateRef, root, isAdded));
  return delta.addedLines.length || delta.deletedLines.length
    ? { path: normalized, status: isAdded ? "A" : undefined, beforeText, afterText, sourceBytes, ...delta }
    : null;
}

function readChangedFiles({ baseRef = null, candidateRef = null, files = null } = {}, root = ROOT) {
  const paths = getChangedPaths(baseRef, candidateRef, files);
  if (paths.length > MAX_FILES) throw new Error(`quality-gaming scope exceeds ${MAX_FILES} files.`);
  if (baseRef && !candidateRef && files?.length) {
    const isolated = createIsolatedCandidateTree({ root, baseRef, files: paths });
    try { return readChangedFiles({ baseRef, candidateRef: isolated.candidateRef, files: paths }, root); }
    finally { isolated.cleanup(); }
  }
  const normalizedPaths = paths.map((file) => safeRepositoryPath(file, root).normalized);
  const indexedPaths = candidateRef
    ? new Set()
    : new Set(runGit(["ls-files", "-z", "--", ...normalizedPaths], { cwd: root }).split("\0").filter(Boolean));
  const basePaths = baseRef
    ? new Set(runGit(["ls-tree", "-r", "--name-only", baseRef, "--", ...normalizedPaths], { cwd: root }).split(/\r?\n/).filter(Boolean).map(normalizePath))
    : new Set();
  const beforeBlobs = readGitBlobs(baseRef ?? "HEAD", normalizedPaths, { cwd: root });
  const afterBlobs = candidateRef ? readGitBlobs(candidateRef, normalizedPaths, { cwd: root }) : null;
  const renamed = collectRenamedCandidateRecords({ root, baseRef, candidateRef, files: normalizedPaths, beforeBlobs, afterBlobs,
    maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES });
  const renamedPaths = renamed.renamedPaths;
  let totalBytes = renamed.totalBytes;
  const records = renamed.records;
  for (const file of paths) {
    const normalized = normalizePath(file);
    if (renamedPaths.has(normalized)) continue;
    const absolute = safeRepositoryPath(normalized, root).absolute;
    const isAdded = candidateRef
      ? !basePaths.has(normalized) && afterBlobs?.has(normalized)
      : !indexedPaths.has(normalized) && fs.existsSync(absolute);
    const record = readChangedFile(file, beforeBlobs, afterBlobs, baseRef, candidateRef, root, isAdded);
    if (!record) continue;
    totalBytes += record.sourceBytes;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error("quality-gaming diff exceeds its bounded text budget.");
    records.push(record);
  }
  return records;
}

function changedLineRanges(record) {
  const ranges = [];
  let cursor = 0;
  const lines = record.afterText.split(/\r?\n/);
  for (const added of record.addedLines) {
    const found = lines.indexOf(added, cursor);
    if (found >= 0) {
      ranges.push(found + 1);
      cursor = found + 1;
    }
  }
  return ranges;
}

function isFunctionNode(node) {
  return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);
}

function expressionBody(node) {
  if (!node.body) return null;
  if (!ts.isBlock(node.body)) return node.body;
  if (node.body.statements.length !== 1 || !ts.isReturnStatement(node.body.statements[0])) return null;
  return node.body.statements[0].expression ?? null;
}

function isSimpleOperatorExpression(node) {
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if ([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken,
      ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanToken,
      ts.SyntaxKind.GreaterThanEqualsToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.InKeyword].includes(op)) return true;
  }
  if (ts.isPropertyAccessExpression(node) && node.questionDotToken) return true;
  if (ts.isElementAccessExpression(node) && node.questionDotToken) return true;
  if (ts.isConditionalExpression(node)) {
    const leaf = (part) => ts.isIdentifier(part) || ts.isStringLiteralLike(part) || ts.isNumericLiteral(part)
      || part.kind === ts.SyntaxKind.NullKeyword || part.kind === ts.SyntaxKind.TrueKeyword || part.kind === ts.SyntaxKind.FalseKeyword;
    return [node.condition, node.whenTrue, node.whenFalse].every(leaf);
  }
  return false;
}

function roughComplexity(node) {
  let value = 1;
  const visit = (child) => {
    if (child !== node && isFunctionNode(child)) return;
    if (ts.isIfStatement(child) || ts.isConditionalExpression(child) || ts.isForStatement(child)
      || ts.isForOfStatement(child) || ts.isForInStatement(child) || ts.isWhileStatement(child)
      || ts.isDoStatement(child) || ts.isCatchClause(child)) value += 1;
    if (ts.isCaseClause(child) && child.expression) value += 1;
    if (ts.isBinaryExpression(child) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken,
      ts.SyntaxKind.QuestionQuestionToken].includes(child.operatorToken.kind)) value += 1;
    ts.forEachChild(child, visit);
  };
  if (node.body) visit(node.body);
  return value;
}

function functionLength(node, sourceFile) {
  const text = sourceFile.text.slice(node.getStart(sourceFile), node.end);
  return text.split(/\r?\n/).filter((line) => !COMMENT_OR_BLANK.test(line)).length;
}

function makeFinding(family, code, record, line, message, evidence = "") {
  return { family, code, path: record.path, line: line ?? null, severity: "warning", message, ...(evidence ? { evidence } : {}) };
}

function detectCompressedSourceLines(record, sourceFile) {
  const findings = [];
  const metricsByLine = measureSourceLineMetrics(sourceFile);
  const changedLineNumbers = changedLineRanges(record);
  for (const [index] of record.addedLines.entries()) {
    const lineNumber = changedLineNumbers[index] ?? null;
    const metrics = lineNumber === null ? null : metricsByLine[lineNumber - 1];
    if (metrics && (metrics.codeChars > 220 || metrics.semicolons >= 3)) {
      findings.push(makeFinding("complexity/functionLength", "compressed-source-line", record, lineNumber,
        `Ligne ajoutée: ${metrics.codeChars} caractères de code hors commentaires/littéraux et ${metrics.semicolons} séparateur(s); déplier la ligne sous 221 caractères de code et limiter le code exécuté par ligne.`,
        `added-line=${index + 1};code-chars=${metrics.codeChars};semicolons=${metrics.semicolons}`));
    }
  }
  return findings;
}

function detectComplexityAndCompression(record) {
  if (!SOURCE_EXTENSIONS.test(record.path)) return [];
  const findings = [];
  const sourceFile = ts.createSourceFile(record.path, record.afterText, ts.ScriptTarget.Latest, true,
    record.path.endsWith(".tsx") ? ts.ScriptKind.TSX : record.path.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TS);
  const changedLines = new Set(changedLineRanges(record));
  const category = classifyComplexityCategory(record.path);
  const nodes = listFunctionSyntaxMetadata(record.path, record.afterText);
  for (const entry of nodes) {
    const { node, functionStartLine: start, functionEndLine: end } = entry;
    if (![...changedLines].some((line) => line >= start && line <= end)) continue;
    const body = expressionBody(node);
    if (!entry.functionIdentity.startsWith("callback:") && body && isSimpleOperatorExpression(body)) {
      findings.push(makeFinding("complexity/functionLength", "trivial-operator-wrapper", record, start,
        "Nouvelle fonction d’une expression enveloppe seulement un opérateur; vérifier qu’elle porte une responsabilité métier réelle.", entry.functionIdentity));
    }
    const complexityTarget = getComplexityTarget("complexity", category);
    const lengthTarget = getComplexityTarget("functionLength", category);
    if (complexityTarget && roughComplexity(node) >= complexityTarget - 1) {
      findings.push(makeFinding("complexity/functionLength", "near-complexity-threshold", record, start,
        `Fonction modifiée à ${roughComplexity(node)} branches estimées, proche du seuil ${complexityTarget} de la politique.`, entry.functionIdentity));
    }
    if (lengthTarget && functionLength(node, sourceFile) >= lengthTarget - 1) {
      findings.push(makeFinding("complexity/functionLength", "near-function-length-threshold", record, start,
        `Fonction modifiée à ${functionLength(node, sourceFile)} lignes utiles estimées, proche du seuil ${lengthTarget} de la politique.`, entry.functionIdentity));
    }
  }
  return [...findings, ...detectCompressedSourceLines(record, sourceFile)];
}

function detectTopHeavyMovement(records) {
  const findings = [];
  for (const source of records) {
    const sourceLines = source.deletedLines.length - source.addedLines.length;
    if (sourceLines < 20) continue;
    const sourceDirectory = path.posix.dirname(source.path);
    for (const helper of records) {
      if (helper === source || path.posix.dirname(helper.path) !== sourceDirectory) continue;
      const helperGrowth = helper.addedLines.length - helper.deletedLines.length;
      const kind = /(?:test|spec)\./i.test(helper.path) ? "test" : "runtime";
      const review = FILE_KIND_POLICY[kind]?.review?.lines;
      if (!review || helperGrowth < sourceLines * 0.8) continue;
      const afterLines = helper.afterText.split(/\r?\n/).length - 1;
      if (afterLines >= review - 20) {
        findings.push(makeFinding("top-heavy", "neighbor-helper-displacement", helper, null,
          `Le fichier voisin croît de ${helperGrowth} lignes pendant qu’un fichier du même dossier en perd ${sourceLines}; le helper atteint ${afterLines}/${review} lignes de revue.`, `${source.path} -> ${helper.path}`));
      }
    }
  }
  return findings;
}

function normalizeCloneLine(line) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, line);
  const tokens = [];
  let kind = scanner.scan();
  while (kind !== ts.SyntaxKind.EndOfFileToken) {
    if (kind !== ts.SyntaxKind.WhitespaceTrivia && kind !== ts.SyntaxKind.NewLineTrivia && kind !== ts.SyntaxKind.SingleLineCommentTrivia) {
      tokens.push(kind === ts.SyntaxKind.Identifier ? "ID"
        : kind === ts.SyntaxKind.StringLiteral ? "STR"
          : kind === ts.SyntaxKind.NumericLiteral ? "NUM" : scanner.getTokenText());
    }
    kind = scanner.scan();
  }
  return tokens.join(" ");
}

function detectClones(records) {
  const candidates = [];
  for (const record of records) {
    if (!SOURCE_EXTENSIONS.test(record.path)) continue;
    for (const block of record.addedBlocks) {
      for (let start = 0; start + 5 <= block.length; start += 1) {
        const lines = block.slice(start, start + 5);
        if (lines.every((line) => line.trim() === "")) continue;
        const normalized = lines.map(normalizeCloneLine).join("\n");
        const tokens = normalized.split(/\s+/).filter(Boolean).length;
        if (tokens >= 25) candidates.push({ record, normalized, tokens });
      }
    }
  }
  const findings = [];
  const reportedPairs = new Set();
  for (let left = 0; left < candidates.length; left += 1) {
    for (let right = left + 1; right < candidates.length; right += 1) {
      const a = candidates[left]; const b = candidates[right];
      if (a.normalized !== b.normalized || a.record.path === b.record.path) continue;
      const pairKey = [a.record.path, b.record.path].sort().join("\0");
      if (reportedPairs.has(pairKey)) continue;
      reportedPairs.add(pairKey);
      findings.push(makeFinding("duplication", "normalized-added-clone", b.record, null,
        "Deux blocs ajoutés de cinq lignes ont la même structure après normalisation des identifiants et littéraux; qualifier leur responsabilité commune.", `${a.record.path} ~= ${b.record.path}; tokens=${a.tokens}`));
    }
  }
  return findings;
}

function detectDeadCode(records) {
  const findings = [];
  const bareVoidSymbol = /\bvoid\s+([A-Za-z_$][\w$]*)\b(?!\s*(?:\(|\.|\[))/g;
  const fakeConsumers = new Set(records.flatMap((record) => record.addedLines.flatMap((line) => [
    ...[...line.matchAll(bareVoidSymbol)].map((match) => match[1]),
    ...[...line.matchAll(/\bexpect\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\.\s*toBeDefined\s*\(\s*\)/g)].map((match) => match[1]),
  ])));
  for (const record of records) {
    if (!SOURCE_EXTENSIONS.test(record.path)) continue;
    for (const [index, line] of record.addedLines.entries()) {
      if (bareVoidSymbol.test(line)) {
        bareVoidSymbol.lastIndex = 0;
        findings.push(makeFinding("dead-code", "artificial-void-consumer", record, null, "Référence `void symbol` ajoutée; vérifier qu’elle ne sert qu’à masquer un export inutilisé.", `added-line=${index + 1}`));
      }
      if (/\bexpect\s*\([^)]*\)\s*\.\s*toBeDefined\s*\(\s*\)/.test(line)) {
        findings.push(makeFinding("dead-code", "defined-only-test", record, null, "Assertion `toBeDefined` seule ne démontre pas un comportement; vérifier le test ajouté.", `added-line=${index + 1}`));
      }
      const exported = [...line.matchAll(/\bexport\s*\{([^}]+)\}/g)].flatMap((match) => match[1].split(",")
        .map((item) => item.trim().split(/\s+as\s+/i)[0]).filter(Boolean));
      for (const symbol of exported.filter((name) => fakeConsumers.has(name))) {
        findings.push(makeFinding("dead-code", "re-export-with-fake-consumer", record, null,
          "Ré-export ajouté dont le consommateur visible dans le diff ne fait qu’une référence artificielle.", `added-line=${index + 1};symbol=${symbol}`));
      }
    }
  }
  return findings;
}

function detectTypeAndAsync(records) {
  const findings = [];
  for (const record of records) {
    if (!SOURCE_EXTENSIONS.test(record.path)) continue;
    for (const [index, line] of record.addedLines.entries()) {
      const addedLine = index + 1;
      const nearby = [record.addedLines[index - 1] ?? "", line].join(" ");
      const justified = /(?:justif(?:ied|ication)|exception|legacy contract|compatibility reason|reviewed exception)/i.test(nearby);
      if (!justified && /\bas\s+unknown\s+as\s+|\bas\s+any\b|:\s*any\b|@ts-(?:ignore|expect-error)/.test(line)) {
        findings.push(makeFinding("type-safety/ASYNC_SAFETY", "type-suppression", record, null, "Suppression de type ou conversion large ajoutée; elle exige une justification de cause racine.", `added-line=${addedLine}`));
      }
      if (!/\.(?:tsx?|jsx?)$/i.test(record.path)) continue;
      if (!justified && /\bcatch\s*\{\s*\}/.test(line)) {
        findings.push(makeFinding("type-safety/ASYNC_SAFETY", "empty-catch", record, null, "Bloc catch vide ajouté sans traitement ni justification visible.", `added-line=${addedLine}`));
      }
      if (!justified && (/\.catch\s*\(\s*(?:\(\s*\)\s*=>|function\s*\([^)]*\))\s*(?:undefined|null|\{\s*\})\s*\)/.test(line)
        || /\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/.test(line))) {
        findings.push(makeFinding("type-safety/ASYNC_SAFETY", "swallowed-catch", record, null, "Rejet asynchrone converti en `undefined`, `null` ou résultat vide.", `added-line=${addedLine}`));
      }
    }
    const scriptKind = /\.tsx$/i.test(record.path)
      ? ts.ScriptKind.TSX
      : /\.jsx$/i.test(record.path)
        ? ts.ScriptKind.JSX
        : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(record.path, record.afterText, ts.ScriptTarget.Latest, true, scriptKind);
    const changed = new Set(changedLineRanges(record));
    const visit = (node) => {
      if (ts.isNonNullExpression(node)) {
        const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
        if (changed.has(line) && /(?:apps\/web\/src|apps\/mobile\/src)/.test(record.path)) {
          findings.push(makeFinding("type-safety/ASYNC_SAFETY", "non-null-assertion", record, line, "Assertion non-null ajoutée au runtime; vérifier la preuve d’invariant."));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return findings;
}

function importSpecifiers(line) {
  return [...line.matchAll(/(?:from\s*|import\s*\(|require\s*\()\s*["']([^"']+)["']/g)].map((match) => match[1]);
}

function detectDynamicBoundaryBypass(records) {
  const findings = [];
  for (const record of records) {
    const removedStatic = new Set(record.deletedLines
      .flatMap((line) => /^\s*import\s+(?!\()/.test(line) ? importSpecifiers(line) : []));
    if (!removedStatic.size) continue;
    for (const [index, line] of record.addedLines.entries()) {
      if (!/\bimport\s*\(|\brequire\s*\(/.test(line)) continue;
      const matching = importSpecifiers(line).find((specifier) => removedStatic.has(specifier));
      if (matching) findings.push(makeFinding("cycles/architecture-boundary", "dynamic-static-import-swap", record, null,
        "Import dynamique ou require remplace dans le même fichier un import statique supprimé.", `added-line=${index + 1};specifier=${matching}`));
    }
  }
  return findings;
}

function detectDocumentationGaming(records) {
  const findings = [];
  const activeDocs = new Set(records.filter((record) => record.path.endsWith(".md")
    && /(?:^|\n)\s*(?:Statut|Status)\s*:\s*`?CURRENT`?/i.test(record.afterText)).map((record) => record.path));
  for (const record of records) {
    if (!record.path.endsWith(".md")) continue;
    for (const [index, line] of record.addedLines.entries()) {
      const paths = [...line.matchAll(/(?:documentation|docs)\/[\w./-]+\.md/g)].map((match) => match[0]);
      const mentionsActive = /\b(?:CURRENT|active|current)\b/i.test(line) || paths.some((file) => activeDocs.has(file));
      if (paths.length && mentionsActive && /\b(?:exclude|excluded|archive|archived|ignore|ignored|skip)\b/i.test(line)) {
        findings.push(makeFinding("documentation-maintainability", "active-doc-exclusion", record, null,
          "Une documentation est ajoutée à une exclusion ou archive; vérifier son statut CURRENT et son owner.", `added-line=${index + 1};paths=${paths.join(",")}`));
      }
    }
    const removedHeadings = record.deletedLines.filter((line) => /^#{1,6}\s+/.test(line));
    if (record.deletedLines.length >= 20 && removedHeadings.length) {
      const beforeStatus = record.beforeText.match(/(?:^|\n)\s*(?:Statut|Status)\s*:\s*`?(CURRENT|CANDIDATE|PLAN|HISTORY|LEGACY)`?/i)?.[1]?.toUpperCase();
      const candidateSpecRemoval = /^documentation\/specs\/[^/]+\/README_CODEX\.md$/i.test(record.path)
        && !record.afterText.trim() && (beforeStatus === "CANDIDATE" || beforeStatus === "PLAN");
      const addedText = records.filter((candidate) => candidate !== record)
        .flatMap((candidate) => [...candidate.addedLines.map((line) => `${candidate.path} ${line}`)]).join(" ").toLowerCase();
      const moved = removedHeadings.some((heading) => {
        const tokens = heading.replace(/^#+\s+/, "").toLowerCase().split(/\W+/).filter((token) => token.length > 3);
        return tokens.length > 0 && tokens.filter((token) => addedText.includes(token)).length >= Math.min(2, tokens.length);
      }) || records.some((candidate) => candidate !== record
        && /\.(?:md|json|mjs|ts)$/i.test(candidate.path)
        && candidate.addedLines.some((line) => line.includes(record.path)));
      if (!moved) {
        const code = candidateSpecRemoval ? "candidate-doc-removed-check-owners" : "large-section-without-visible-move";
        findings.push(makeFinding("documentation-maintainability", code, record, null,
          candidateSpecRemoval
            ? "Un candidat de spécification est supprimé sans destination owner visible dans le diff; vérifier ses consommateurs et transférer les connaissances utiles."
            : "Une section documentaire volumineuse est supprimée sans destination de déplacement repérée dans le diff.",
          `deleted-lines=${record.deletedLines.length};heading=${removedHeadings[0]?.trim() ?? "unknown"}`));
      }
    }
  }
  return findings;
}

function detectGateIntegrity(records) {
  const findings = [];
  for (const record of records) {
    const gateOwnerModified = INTEGRITY_PATH.test(record.path)
      && !/\.(?:test|spec)\.[^.]+$/i.test(record.path);
    if (gateOwnerModified && isAppendOnlyTopHeavyScopeExpansion(record)) continue;
    if (gateOwnerModified || /(?:^|\/)eslint\.config\.[^/]+$/i.test(record.path)
      || record.addedLines.some((line) => /eslint-disable(?:-next-line|-line)?/i.test(line))) {
      if (isQualityBaselinePath(record.path)) {
        const comparison = compareBaselineTightening(record.path, record.beforeText, record.afterText);
        if (comparison.status === "PASS" && (comparison.lowered.length > 0 || comparison.removed.length > 0)) continue;
      }
      findings.push(makeFinding("integrity-of-quality-gates", "gate-owner-modified", record, null,
        "Baseline, justification, politique qualité ou configuration ESLint modifiée; revue humaine explicite requise."));
      continue;
    }
    if (record.path.startsWith("scripts/checks/")
      && record.addedLines.some((line) => /(?:threshold|target|maximum|limit|seuil|plafond)\s*[:=]\s*\d+/i.test(line))) {
      findings.push(makeFinding("integrity-of-quality-gates", "numeric-threshold-added", record, null,
        "Une valeur numérique de seuil est ajoutée; vérifier qu’aucun gate existant n’est affaibli."));
    }
  }
  return findings;
}

export function analyzeQualityGaming(records = []) {
  const findings = [
    ...records.flatMap(detectComplexityAndCompression),
    ...detectTopHeavyMovement(records),
    ...detectClones(records),
    ...detectDeadCode(records),
    ...detectTypeAndAsync(records),
    ...detectDynamicBoundaryBypass(records),
    ...detectDocumentationGaming(records),
    ...detectGateIntegrity(records),
  ];
  const sortedFindings = findings.sort((left, right) => left.path.localeCompare(right.path, "en")
    || (left.line ?? 0) - (right.line ?? 0) || left.code.localeCompare(right.code, "en"));
  return {
    schemaVersion: 1,
    mode: "signal",
    filesAnalyzed: records.length,
    findings: sortedFindings,
    summary: sortedFindings.length === 0
      ? "Aucun signal anti-maquillage détecté dans le diff ciblé."
      : `${sortedFindings.length} signal(aux) anti-maquillage à qualifier dans ${new Set(sortedFindings.map((finding) => finding.path)).size} fichier(s).`,
  };
}

function parseArguments(argv) {
  const options = { baseRef: null, candidateRef: null, files: null, json: false, strict: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") options.json = true;
    else if (argument === "--strict") options.strict = true;
    else if (argument.startsWith("--base-ref=")) options.baseRef = argument.slice("--base-ref=".length);
    else if (argument === "--base-ref" && argv[index + 1]) options.baseRef = argv[++index];
    else if (argument.startsWith("--candidate-ref=")) options.candidateRef = argument.slice("--candidate-ref=".length);
    else if (argument === "--candidate-ref" && argv[index + 1]) options.candidateRef = argv[++index];
    else if (argument.startsWith("--files=")) options.files = argument.slice("--files=".length).split(",").filter(Boolean);
    else if (argument === "--files" && argv[index + 1]) options.files = argv[++index].split(",").filter(Boolean);
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown option: ${argument}`);
  }
  return options;
}

export function collectChangedRecords(options = {}, root = ROOT) {
  if (options.baseRef) {
    const base = runGit(["rev-parse", "--verify", `${options.baseRef}^{commit}`], { cwd: root }).trim();
    const candidate = runGit(["rev-parse", "--verify", `${options.candidateRef ?? "HEAD"}^{commit}`], { cwd: root }).trim();
    const ancestor = spawnSync(gitExecutable(), ["merge-base", "--is-ancestor", base, candidate], { cwd: root, env: trustedCommandEnvironment(), shell: false, windowsHide: true });
    if (ancestor.status !== 0) throw new Error(`Base ref ${base} is not an ancestor of candidate ${candidate}.`);
  } else if (options.candidateRef) {
    throw new Error("--candidate-ref requires --base-ref.");
  }
  return readChangedFiles(options, root);
}

function printHelp() {
  process.stdout.write("Usage: npm run quality:gaming -- [--base-ref=<sha> [--candidate-ref=<sha>]] [--files=<path,...>] [--json] [--strict]\n");
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) { printHelp(); return; }
  const started = performance.now();
  const report = analyzeQualityGaming(collectChangedRecords(options));
  report.elapsedMs = Math.round(performance.now() - started);
  report.mode = options.strict ? "strict" : "signal";
  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else {
    process.stdout.write(`Quality gaming (${report.mode}): ${report.summary}\n`);
    for (const finding of report.findings) process.stdout.write(`- [${finding.family}/${finding.code}] ${finding.path}${finding.line ? `:${finding.line}` : ""}: ${finding.message}${finding.evidence ? ` (${finding.evidence})` : ""}\n`);
    process.stdout.write(`Files: ${report.filesAnalyzed}; elapsed: ${report.elapsedMs} ms.\n`);
  }
  if (options.strict && report.findings.length > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  main().catch((error) => {
    process.stderr.write(`quality:gaming failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
