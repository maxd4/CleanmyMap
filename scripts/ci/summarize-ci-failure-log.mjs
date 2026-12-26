#!/usr/bin/env node

import { closeSync, openSync, readSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { redactDiagnosticSecrets } from "./diagnostic-redaction.mjs";

const ANSI_CSI = /\u001B\[[0-?]*[ -/]*[@-~]/g;
const ANSI_OSC = /\u001B\][^\u0007]*(?:\u0007|\u001B\\)/g;
const ANSI_SINGLE = /\u001B[@-_]/g;
const WARNING_LINE = /\bwarn(?:ing)?\b|supabase dev fallback|unique ["']key["'] prop/i;
const FAILURE_LINE = /\bFAIL\b|FATAL ERROR|\bOOM\b|\bERR_[A-Z0-9_]+\b|AssertionError|Test timed out|Test Files|exit code|##\[error\]/i;
const DEFAULT_MAX_INPUT_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 16 * 1024;

function isDecorativeProgress(text) {
  const trimmed = text.trim();
  return trimmed.length > 0 && /^[·•∙⋅.]+$/u.test(trimmed);
}

function stripAnsi(value) {
  return String(value ?? "").replace(ANSI_OSC, "").replace(ANSI_CSI, "").replace(ANSI_SINGLE, "");
}

function clipUtf8(value, bytes) {
  const suffix = " … [line clipped]";
  const available = Math.max(0, bytes - Buffer.byteLength(suffix, "utf8"));
  return `${new TextDecoder().decode(Buffer.from(value, "utf8").subarray(0, available))}${suffix}`;
}

export function summarizeCiFailureLog(rawLog, {
  contextLines = 2,
  maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
  inputTruncated = false,
} = {}) {
  if (!Number.isSafeInteger(contextLines) || contextLines < 0 || contextLines > 20) throw new RangeError("contextLines must be an integer from 0 to 20.");
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 256 || maxOutputBytes > 64 * 1024) throw new RangeError("maxOutputBytes must be from 256 to 65536.");

  const sourceLines = stripAnsi(rawLog).split(/\r?\n/).map((text, index) => ({
    number: index + 1,
    text: redactDiagnosticSecrets(text).replace(/\r$/, ""),
  }));
  const meaningful = sourceLines.filter(({ text }) => !isDecorativeProgress(text));
  const warningGroups = new Map();
  for (const line of meaningful) {
    const key = line.text.trim();
    if (!key || !WARNING_LINE.test(key)) continue;
    const group = warningGroups.get(key) ?? { first: line, count: 0, lineNumbers: [] };
    group.count += 1;
    group.lineNumbers.push(line.number);
    warningGroups.set(key, group);
  }

  const duplicateWarningLines = new Set();
  for (const { lineNumbers, count } of warningGroups.values()) {
    if (count < 2) continue;
    for (const lineNumber of lineNumbers.slice(1)) duplicateWarningLines.add(lineNumber);
  }
  const selected = new Map();
  const add = (line, priority) => {
    if (!line || isDecorativeProgress(line.text) || duplicateWarningLines.has(line.number)) return;
    const previous = selected.get(line.number);
    if (!previous || priority < previous.priority) selected.set(line.number, { line, priority });
  };
  for (const line of meaningful) {
    if (!FAILURE_LINE.test(line.text)) continue;
    add(line, 0);
    for (let offset = 1; offset <= contextLines; offset += 1) {
      add(sourceLines[line.number - 1 - offset], 2);
      add(sourceLines[line.number - 1 + offset], 2);
    }
  }
  for (const group of warningGroups.values()) add(group.first, 1);

  const warningCountsByLine = new Map([...warningGroups.values()].map(({ first, count }) => [first.number, count]));
  const candidates = [...selected.values()].sort((left, right) => left.priority - right.priority || left.line.number - right.line.number);
  const bodyBudget = Math.max(64, maxOutputBytes - 196);
  const body = [];
  const representedLines = new Set();
  let bodyBytes = 0;
  for (const candidate of candidates) {
    const count = warningCountsByLine.get(candidate.line.number) ?? 1;
    const suffix = count > 1 ? ` (x${count})` : "";
    let rendered = `${String(candidate.line.number).padStart(6, "0")}: ${candidate.line.text}${suffix}`;
    const renderedBytes = Buffer.byteLength(rendered, "utf8") + 1;
    if (bodyBytes + renderedBytes > bodyBudget) {
      const remaining = bodyBudget - bodyBytes - 1;
      if (remaining > 32 && candidate.priority === 0) {
        rendered = clipUtf8(rendered, remaining);
        body.push(rendered);
        bodyBytes += Buffer.byteLength(rendered, "utf8") + 1;
        representedLines.add(candidate.line.number);
      }
      continue;
    }
    body.push(rendered);
    bodyBytes += renderedBytes;
    representedLines.add(candidate.line.number);
  }

  let representedSourceLines = representedLines.size;
  let compactedWarningLines = 0;
  for (const [lineNumber, count] of warningCountsByLine) {
    if (!representedLines.has(lineNumber)) continue;
    representedSourceLines += count - 1;
    compactedWarningLines += count - 1;
  }
  const omittedLines = Math.max(0, meaningful.length - representedSourceLines);
  const header = `CI_FAILURE_SUMMARY input_lines=${sourceLines.length} selected=${representedLines.size} omitted=${omittedLines} compacted_warning_lines=${compactedWarningLines} decorative_lines_removed=${sourceLines.length - meaningful.length} input_truncated=${inputTruncated}`;
  const text = [header, ...body.sort((left, right) => Number(left.slice(0, 6)) - Number(right.slice(0, 6)))].join("\n");
  if (Buffer.byteLength(text, "utf8") > maxOutputBytes) throw new Error("Summary exceeded its configured output bound.");
  return { text, selected: representedLines.size, omittedLines, compactedWarningLines, decorativeLinesRemoved: sourceLines.length - meaningful.length };
}

function parseArgs(args) {
  const options = { contextLines: 2, maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES, maxInputBytes: DEFAULT_MAX_INPUT_BYTES, filePath: null };
  for (const arg of args) {
    if (arg === "--help") return { help: true };
    if (arg.startsWith("--context-lines=")) options.contextLines = Number(arg.slice("--context-lines=".length));
    else if (arg.startsWith("--max-output-bytes=")) options.maxOutputBytes = Number(arg.slice("--max-output-bytes=".length));
    else if (arg.startsWith("--max-input-bytes=")) options.maxInputBytes = Number(arg.slice("--max-input-bytes=".length));
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else if (options.filePath === null) options.filePath = arg;
    else throw new Error("Only one local input file may be provided.");
  }
  if (!Number.isSafeInteger(options.contextLines) || options.contextLines < 0 || options.contextLines > 20) throw new Error("--context-lines must be from 0 to 20.");
  if (!Number.isSafeInteger(options.maxOutputBytes) || options.maxOutputBytes < 256 || options.maxOutputBytes > 64 * 1024) throw new Error("--max-output-bytes must be from 256 to 65536.");
  if (!Number.isSafeInteger(options.maxInputBytes) || options.maxInputBytes < 1 || options.maxInputBytes > 16 * 1024 * 1024) throw new Error("--max-input-bytes must be from 1 to 16777216.");
  return options;
}

function readBounded(fd, maximumBytes) {
  const chunks = [];
  let total = 0;
  const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, maximumBytes + 1));
  while (total <= maximumBytes) {
    const request = Math.min(buffer.length, maximumBytes + 1 - total);
    const read = readSync(fd, buffer, 0, request, null);
    if (read === 0) break;
    chunks.push(Buffer.from(buffer.subarray(0, read)));
    total += read;
  }
  const inputTruncated = total > maximumBytes;
  const bytes = Buffer.concat(chunks).subarray(0, maximumBytes);
  return { text: bytes.toString("utf8"), inputTruncated };
}

export function main(args = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(args); }
  catch (error) {
    process.stderr.write(`Usage: summarize-ci-failure-log.mjs [file] [--context-lines=2] [--max-output-bytes=16384] [--max-input-bytes=8388608]\n${error.message}\n`);
    return 2;
  }
  if (options.help) {
    process.stdout.write("Usage: summarize-ci-failure-log.mjs [file] [--context-lines=2] [--max-output-bytes=16384] [--max-input-bytes=8388608]\nReads a local file or stdin. Read-only; no network access.\n");
    return 0;
  }
  let fd = 0;
  let shouldClose = false;
  try {
    if (options.filePath) {
      fd = openSync(options.filePath, "r");
      shouldClose = true;
    }
    const input = readBounded(fd, options.maxInputBytes);
    process.stdout.write(`${summarizeCiFailureLog(input.text, { ...options, inputTruncated: input.inputTruncated }).text}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`CI_LOG_SUMMARY_ERROR=${error.message}\n`);
    return 1;
  } finally {
    if (shouldClose) closeSync(fd);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
