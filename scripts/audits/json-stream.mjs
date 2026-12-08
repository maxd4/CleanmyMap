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

function resolveStandardJsonValue(value, key = "") {
  if (value !== null && typeof value === "object" && typeof value.toJSON === "function") {
    return value.toJSON(key);
  }
  return value;
}

function normalizeScalarForSerialize(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) return { name: value.name, message: value.message, code: value.code };
  if (typeof value !== "object") return String(value);
  return value;
}

function serializeReplacer(_key, value) {
  const normalized = normalizeScalarForSerialize(value);
  if (normalized instanceof Set) return [...normalized];
  if (normalized instanceof Map) {
    return Object.fromEntries([...normalized.entries()].map(([entryKey, entryValue]) => [String(entryKey), entryValue]));
  }
  return normalized;
}

function writeArrayElements(items, emitText, options) {
  emitText("[");
  for (let index = 0; index < items.length; index += 1) {
    if (index > 0) emitText(",");
    if (options.normalize) {
      writeSerializedNode(items[index], emitText, options, 1);
    } else {
      const element = resolveStandardJsonValue(items[index], String(index));
      if (isJsonUnserializableProperty(element)) emitText("null");
      else writeStandardNode(element, emitText, options, 1);
    }
  }
  emitText("]");
}

function writeObjectEntries(entries, emitText, options) {
  emitText("{");
  let first = true;
  for (const [key, rawValue] of entries) {
    if (options.normalize) {
      if (!first) emitText(",");
      first = false;
      emitText(`${options.stringify(String(key))}:`);
      writeSerializedNode(rawValue, emitText, options, 1);
      continue;
    }
    const resolved = resolveStandardJsonValue(rawValue, key);
    if (isJsonUnserializableProperty(resolved)) continue;
    if (!first) emitText(",");
    first = false;
    emitText(`${options.stringify(key)}:`);
    writeStandardNode(resolved, emitText, options, 1);
  }
  emitText("}");
}

function writeStandardNode(value, emitText, options, depth) {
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
    writeArrayElements(value, emitText, options);
    return;
  }
  writeObjectEntries(Object.entries(value), emitText, options);
}

function writeSerializedNode(rawValue, emitText, options, depth) {
  const value = normalizeScalarForSerialize(rawValue);
  const isObject = value !== null && typeof value === "object";
  if (!isObject) {
    emitText(options.stringify(value));
    return;
  }
  if (options.active.has(value)) {
    emitText("\"[Circular]\"");
    return;
  }
  const splitEagerly = (Array.isArray(value) && value.length > options.eagerArraySplitLength)
    || (value instanceof Set && value.size > options.eagerArraySplitLength)
    || (!(value instanceof Set) && !(value instanceof Map) && !Array.isArray(value) && depth === 0);
  if (!splitEagerly) {
    try {
      emitText(options.stringify(value, serializeReplacer));
      return;
    } catch (error) {
      if (!(error instanceof RangeError) && !(error instanceof TypeError)) throw error;
    }
  }
  options.active.add(value);
  try {
    if (value instanceof Set) writeArrayElements([...value], emitText, options);
    else if (value instanceof Map) writeObjectEntries([...value.entries()], emitText, options);
    else if (Array.isArray(value)) writeArrayElements(value, emitText, options);
    else writeObjectEntries(Object.entries(value), emitText, options);
  } finally {
    options.active.delete(value);
  }
}

export function writeJsonInChunks(value, writeBuffer, {
  stringify = JSON.stringify,
  eagerArraySplitLength = EAGER_ARRAY_SPLIT_LENGTH,
  flushThreshold = CHUNK_FLUSH_CHARS,
} = {}) {
  const resolved = resolveStandardJsonValue(value, "");
  if (isJsonUnserializableProperty(resolved)) return;
  const { emitText, flush } = createChunkedUtf8Writer(writeBuffer, flushThreshold);
  writeStandardNode(resolved, emitText, { stringify, eagerArraySplitLength, normalize: false }, 0);
  emitText("\n");
  flush();
}

export function writeSerializedJsonInChunks(value, writeBuffer, {
  stringify = JSON.stringify,
  eagerArraySplitLength = EAGER_ARRAY_SPLIT_LENGTH,
  flushThreshold = CHUNK_FLUSH_CHARS,
} = {}) {
  const { emitText, flush } = createChunkedUtf8Writer(writeBuffer, flushThreshold);
  writeSerializedNode(value, emitText, { stringify, eagerArraySplitLength, normalize: true, active: new WeakSet() }, 0);
  emitText("\n");
  flush();
}
