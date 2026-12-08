import path from "node:path";

import { createQualityProjectionPaths, writeNewFile, writeNewFileWithWriter } from "../audits/quality-audit-storage.mjs";
import { createQualityIndexZip, qualityIndexZipEntryNames } from "./quality-index-zip.mjs";

const CHUNK_FLUSH_CHARS = 1024 * 1024;
const EAGER_ARRAY_SPLIT_LENGTH = 256;

function createChunkedUtf8Writer(writeBuffer, flushThreshold = CHUNK_FLUSH_CHARS) {
  let pending = [];
  let pendingLength = 0;
  const flush = () => {
    if (pending.length === 0) return;
    const text = pending.length === 1 ? pending[0] : pending.join("");
    pending = [];
    pendingLength = 0;
    writeBuffer(Buffer.from(text, "utf8"));
  };
  const emitText = (text) => {
    if (!text) return;
    if (text.length >= flushThreshold) {
      flush();
      writeBuffer(Buffer.from(text, "utf8"));
      return;
    }
    pending.push(text);
    pendingLength += text.length;
    if (pendingLength >= flushThreshold) flush();
  };
  return { emitText, flush };
}

function isJsonUnserializableProperty(value) {
  return value === undefined || typeof value === "function" || typeof value === "symbol";
}

function resolveJsonValue(value, key = "") {
  if (value !== null && typeof value === "object" && typeof value.toJSON === "function") {
    return value.toJSON(key);
  }
  return value;
}

function writeJsonArray(array, emitText, options) {
  emitText("[");
  for (let index = 0; index < array.length; index += 1) {
    if (index > 0) emitText(",");
    const element = resolveJsonValue(array[index], String(index));
    if (isJsonUnserializableProperty(element)) emitText("null");
    else writeJsonNode(element, emitText, options, 1);
  }
  emitText("]");
}

function writeJsonObject(object, emitText, options) {
  emitText("{");
  let first = true;
  for (const [key, rawEntry] of Object.entries(object)) {
    const entry = resolveJsonValue(rawEntry, key);
    if (isJsonUnserializableProperty(entry)) continue;
    if (!first) emitText(",");
    first = false;
    emitText(`${options.stringify(key)}:`);
    writeJsonNode(entry, emitText, options, 1);
  }
  emitText("}");
}

function writeJsonNode(value, emitText, options, depth) {
  const isObject = value !== null && typeof value === "object";
  const splitEagerly = isObject && (
    (Array.isArray(value) && value.length > options.eagerArraySplitLength)
    || (!Array.isArray(value) && depth === 0)
  );
  if (!splitEagerly) {
    try {
      const serialized = options.stringify(value);
      if (serialized !== undefined) emitText(serialized);
      return;
    } catch (error) {
      if (!(error instanceof RangeError) || !isObject) throw error;
    }
  }
  if (Array.isArray(value)) {
    writeJsonArray(value, emitText, options);
    return;
  }
  writeJsonObject(value, emitText, options);
}

export function writeJsonInChunks(value, writeBuffer, { stringify = JSON.stringify, eagerArraySplitLength = EAGER_ARRAY_SPLIT_LENGTH, flushThreshold = CHUNK_FLUSH_CHARS } = {}) {
  const resolved = resolveJsonValue(value, "");
  if (isJsonUnserializableProperty(resolved)) return;
  const { emitText, flush } = createChunkedUtf8Writer(writeBuffer, flushThreshold);
  writeJsonNode(resolved, emitText, { stringify, eagerArraySplitLength }, 0);
  emitText("\n");
  flush();
}

export function writeQualityIndexOutputs({ run, index, markdown, root, auditedSha, runId, includeBundle, fsApi }) {
  const paths = createQualityProjectionPaths({ root, auditedHead: auditedSha, runId });
  fsApi.mkdirSync(paths.shaRoot, { recursive: true });
  // The index can exceed V8's single-string length limit on large monorepo runs;
  // stream deterministic JSON chunks instead of materializing one giant string.
  writeNewFileWithWriter(paths.index, (writeBuffer) => writeJsonInChunks(index, writeBuffer), fsApi);
  writeNewFile(paths.summary, markdown, fsApi);
  if (!includeBundle) return { paths, bundle: null };

  const originalEntries = run.sourceFiles.map((filePath) => ({
    name: path.relative(run.shaRoot, filePath).replaceAll("\\", "/"),
    readData: () => fsApi.readFileSync(filePath),
  }));
  const entries = [
    ...originalEntries,
    { name: path.relative(run.shaRoot, paths.index).replaceAll("\\", "/"), readData: () => fsApi.readFileSync(paths.index) },
    { name: path.relative(run.shaRoot, paths.summary).replaceAll("\\", "/"), readData: () => fsApi.readFileSync(paths.summary) },
  ].sort((left, right) => left.name.localeCompare(right.name));
  const zip = createQualityIndexZip(entries);
  const names = qualityIndexZipEntryNames(zip);
  const expected = entries.map((entry) => entry.name);
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error("ZIP incomplet ou ordre des chemins incohérent.");
  writeNewFile(paths.bundle, zip, fsApi);
  return { paths, bundle: { path: paths.bundle, entries: expected, bytes: zip.length } };
}
