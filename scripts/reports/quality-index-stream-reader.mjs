import fs from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { openRegularFileNoFollowSync } from "../ci/safe-paths.mjs";

const DEFAULT_STREAM_THRESHOLD_BYTES = 128 * 1024 * 1024;
const READ_CHUNK_BYTES = 4 * 1024 * 1024;

function createJsonStreamCursor(filePath, chunkBytes = READ_CHUNK_BYTES, descriptor) {
  const fd = descriptor ?? openRegularFileNoFollowSync(filePath, { label: "quality index" }).descriptor;
  const buffer = Buffer.allocUnsafe(chunkBytes);
  const decoder = new StringDecoder("utf8");
  let text = "";
  let pos = 0;
  let eof = false;

  const refill = () => {
    if (eof) return false;
    const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
    if (bytesRead === 0) {
      eof = true;
      const tail = decoder.end();
      if (tail) {
        text = text.slice(pos) + tail;
        pos = 0;
        return text.length > 0;
      }
      return false;
    }
    text = text.slice(pos) + decoder.write(buffer.subarray(0, bytesRead));
    pos = 0;
    return text.length > 0 || refill();
  };

  const ensure = () => pos < text.length || refill();
  const peek = () => (ensure() ? text[pos] : null);
  const advance = () => {
    if (!ensure()) return null;
    const ch = text[pos];
    pos += 1;
    return ch;
  };
  const skipWhitespace = () => {
    while (ensure()) {
      const code = text.charCodeAt(pos);
      if (code === 32 || code === 10 || code === 13 || code === 9) {
        pos += 1;
        continue;
      }
      break;
    }
  };
  const expect = (expected) => {
    skipWhitespace();
    const ch = advance();
    if (ch !== expected) throw new Error(`JSON invalide: attendu '${expected}', reçu '${ch ?? "EOF"}'.`);
  };
  const close = () => fs.closeSync(fd);

  return {
    ensure,
    peek,
    advance,
    skipWhitespace,
    expect,
    close,
    get state() {
      return { text, pos };
    },
    setPos(nextPos) {
      pos = nextPos;
    },
    refill,
  };
}

function scanJsonToken(cursor, collect) {
  cursor.skipWhitespace();
  const parts = collect ? [] : null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let started = false;

  while (cursor.ensure()) {
    const { text, pos: startPos } = cursor.state;
    let index = startPos;
    while (index < text.length) {
      const code = text.charCodeAt(index);
      if (inString) {
        if (escaped) escaped = false;
        else if (code === 92) escaped = true;
        else if (code === 34) {
          inString = false;
          if (depth === 0) {
            index += 1;
            if (parts) parts.push(text.slice(startPos, index));
            cursor.setPos(index);
            return parts ? parts.join("") : null;
          }
        }
        index += 1;
        continue;
      }
      if (code === 34) {
        inString = true;
        started = true;
        index += 1;
        continue;
      }
      if (code === 123 || code === 91) {
        depth += 1;
        started = true;
        index += 1;
        continue;
      }
      if (code === 125 || code === 93) {
        if (depth === 0) {
          if (!started) throw new Error("JSON invalide: valeur manquante.");
          if (parts) parts.push(text.slice(startPos, index));
          cursor.setPos(index);
          return parts ? parts.join("") : null;
        }
        depth -= 1;
        index += 1;
        if (depth === 0) {
          if (parts) parts.push(text.slice(startPos, index));
          cursor.setPos(index);
          return parts ? parts.join("") : null;
        }
        continue;
      }
      if (depth === 0 && (code === 44 || code === 32 || code === 10 || code === 13 || code === 9)) {
        if (!started) throw new Error("JSON invalide: valeur manquante.");
        if (parts) parts.push(text.slice(startPos, index));
        cursor.setPos(index);
        return parts ? parts.join("") : null;
      }
      started = true;
      index += 1;
    }
    if (parts) parts.push(text.slice(startPos));
    cursor.setPos(index);
  }
  if (!started || inString || depth !== 0) throw new Error("JSON invalide: fin de fichier inattendue.");
  return parts ? parts.join("") : null;
}

function readJsonValue(cursor) {
  return JSON.parse(scanJsonToken(cursor, true));
}

function skipJsonValue(cursor) {
  scanJsonToken(cursor, false);
}

function readJsonArrayItems(cursor, onItem) {
  cursor.skipWhitespace();
  if (cursor.peek() !== "[") return readJsonValue(cursor);
  cursor.expect("[");
  cursor.skipWhitespace();
  if (cursor.peek() === "]") {
    cursor.advance();
    return undefined;
  }
  while (true) {
    onItem(readJsonValue(cursor));
    cursor.skipWhitespace();
    const separator = cursor.advance();
    if (separator === "]") break;
    if (separator !== ",") throw new Error(`JSON invalide dans tableau: attendu ',' ou ']', reçu '${separator ?? "EOF"}'.`);
  }
  return undefined;
}

function projectZoneFile(file) {
  return {
    path: file.path,
    metrics: { coverage: file.metrics?.coverage ?? null },
    architecture: file.architecture ? { relations: file.architecture.relations ?? null } : null,
  };
}

function readArchitectureForZones(cursor) {
  cursor.skipWhitespace();
  if (cursor.peek() !== "{") return readJsonValue(cursor);
  cursor.expect("{");
  cursor.skipWhitespace();
  const architecture = {};
  if (cursor.peek() === "}") {
    cursor.advance();
    return architecture;
  }
  while (true) {
    const key = readJsonValue(cursor);
    cursor.expect(":");
    if (key === "files") {
      const files = [];
      const nonArray = readJsonArrayItems(cursor, (file) => {
        files.push({
          path: file.path,
          relations: file.relations
            ? {
              dependencies: file.relations.dependencies ?? [],
              dependents: file.relations.dependents ?? [],
            }
            : null,
        });
      });
      architecture.files = nonArray !== undefined ? nonArray : files;
    } else if (key === "schemaVersion" || key === "edges" || key === "state" || key === "gitSha" || key === "provenance" || key === "graphSummary" || key === "domains") {
      architecture[key] = readJsonValue(cursor);
    } else {
      skipJsonValue(cursor);
    }
    cursor.skipWhitespace();
    const separator = cursor.advance();
    if (separator === "}") break;
    if (separator !== ",") throw new Error(`JSON invalide dans architecture: attendu ',' ou '}', reçu '${separator ?? "EOF"}'.`);
  }
  return architecture;
}

const ZONES_TOP_LEVEL_KEYS = new Set([
  "schemaVersion",
  "kind",
  "auditedHead",
  "auditedSha",
  "metadata",
  "provenance",
  "enforcement",
  "candidateSha",
  "testAttribution",
  "zones",
  "contractGroups",
  "summary",
]);

export function readQualityIndexForZones(filePath, { chunkBytes = READ_CHUNK_BYTES, descriptor } = {}) {
  const cursor = createJsonStreamCursor(filePath, chunkBytes, descriptor);
  try {
    cursor.expect("{");
    cursor.skipWhitespace();
    const index = {};
    if (cursor.peek() === "}") {
      cursor.advance();
      return index;
    }
    while (true) {
      const key = readJsonValue(cursor);
      cursor.expect(":");
      if (key === "files") {
        const files = [];
        const nonArray = readJsonArrayItems(cursor, (file) => {
          files.push(projectZoneFile(file));
        });
        index.files = nonArray !== undefined ? nonArray : files;
      } else if (key === "architecture") {
        index.architecture = readArchitectureForZones(cursor);
      } else if (ZONES_TOP_LEVEL_KEYS.has(key)) {
        index[key] = readJsonValue(cursor);
      } else {
        skipJsonValue(cursor);
      }
      cursor.skipWhitespace();
      const separator = cursor.advance();
      if (separator === "}") break;
      if (separator !== ",") throw new Error(`JSON invalide à la racine: attendu ',' ou '}', reçu '${separator ?? "EOF"}'.`);
    }
    return index;
  } finally {
    cursor.close();
  }
}

export function readQualityIndexInput(filePath, { streamThresholdBytes = DEFAULT_STREAM_THRESHOLD_BYTES } = {}) {
  const { descriptor, stat } = openRegularFileNoFollowSync(filePath, { label: "quality index" });
  if (stat.size <= streamThresholdBytes) {
    try { return JSON.parse(fs.readFileSync(descriptor, "utf8")); }
    finally { fs.closeSync(descriptor); }
  }
  return readQualityIndexForZones(filePath, { descriptor });
}

const QUERY_TOP_LEVEL_KEYS = new Set([
  "schemaVersion",
  "kind",
  "auditedHead",
  "auditedSha",
  "runId",
  "mode",
  "metadata",
  "provenance",
  "source",
  "globalCounts",
  "audits",
  "auditCategories",
  "functionalDomains",
  "documentationDomains",
  "limitations",
]);

function readArchitectureForQuery(cursor, { needArchitecture = false } = {}) {
  cursor.skipWhitespace();
  if (cursor.peek() !== "{") return readJsonValue(cursor);
  cursor.expect("{");
  cursor.skipWhitespace();
  const architecture = {};
  if (cursor.peek() === "}") {
    cursor.advance();
    return architecture;
  }
  while (true) {
    const key = readJsonValue(cursor);
    cursor.expect(":");
    if (key === "state" || key === "schemaVersion" || key === "gitSha" || key === "provenance" || key === "graphSummary" || key === "boundary") {
      architecture[key] = readJsonValue(cursor);
    } else if (needArchitecture && (key === "edges" || key === "domains" || key === "structure")) {
      architecture[key] = readJsonValue(cursor);
    } else if (needArchitecture && key === "files") {
      const files = [];
      const nonArray = readJsonArrayItems(cursor, (file) => {
        files.push({
          path: file.path,
          domain: file.domain ?? null,
          layer: file.layer ?? null,
          relations: file.relations ?? null,
        });
      });
      architecture.files = nonArray !== undefined ? nonArray : files;
    } else {
      skipJsonValue(cursor);
    }
    cursor.skipWhitespace();
    const separator = cursor.advance();
    if (separator === "}") break;
    if (separator !== ",") throw new Error(`JSON invalide dans architecture: attendu ',' ou '}', reçu '${separator ?? "EOF"}'.`);
  }
  return architecture;
}

export function readQualityIndexForQuery(
  filePath,
  {
    needFiles = true,
    needArchitecture = false,
    needGroups = false,
    needComparison = false,
    needTriage = false,
    filePredicate = null,
    chunkBytes = READ_CHUNK_BYTES,
  } = {},
) {
  const cursor = createJsonStreamCursor(filePath, chunkBytes);
  try {
    cursor.expect("{");
    cursor.skipWhitespace();
    const index = {};
    if (cursor.peek() === "}") {
      cursor.advance();
      return index;
    }
    while (true) {
      const key = readJsonValue(cursor);
      cursor.expect(":");
      if (key === "files") {
        if (needFiles) {
          const files = [];
          const nonArray = readJsonArrayItems(cursor, (file) => {
            if (!filePredicate || filePredicate(file)) files.push(file);
          });
          index.files = nonArray !== undefined ? nonArray : files;
        } else {
          skipJsonValue(cursor);
          index.files = [];
        }
      } else if (key === "architecture") {
        index.architecture = readArchitectureForQuery(cursor, { needArchitecture });
      } else if (key === "candidateGroups" && needGroups) {
        index.candidateGroups = readJsonValue(cursor);
      } else if (key === "comparison" && needComparison) {
        index.comparison = readJsonValue(cursor);
      } else if (key === "triage" && needTriage) {
        index.triage = readJsonValue(cursor);
      } else if (QUERY_TOP_LEVEL_KEYS.has(key)) {
        index[key] = readJsonValue(cursor);
      } else {
        skipJsonValue(cursor);
      }
      cursor.skipWhitespace();
      const separator = cursor.advance();
      if (separator === "}") break;
      if (separator !== ",") throw new Error(`JSON invalide à la racine: attendu ',' ou '}', reçu '${separator ?? "EOF"}'.`);
    }
    return index;
  } finally {
    cursor.close();
  }
}
