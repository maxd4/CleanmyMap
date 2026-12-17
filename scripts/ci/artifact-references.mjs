import fs from "node:fs";
import path from "node:path";
import * as safePathTools from "./safe-paths.mjs";

const assertSafeDirectoryRoot = safePathTools.assertSafeDirectoryRoot ?? safePathTools.default?.assertSafeDirectoryRoot;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;

export const CANONICAL_REFERENCE_SOURCES = Object.freeze([
  "documentation/operations/audits/validation-transverse-interactions-2026-08-29.md",
  "documentation/operations/audits/browser-anomalies/anomalies.json",
]);

const MAX_REFERENCE_FILES = 5_000;
const MAX_REFERENCE_FILE_BYTES = 8 * 1024 * 1024;
const MAX_REFERENCE_SCAN_BYTES = 128 * 1024 * 1024;

function referenceFiles(root) {
  const validationRoot = path.join(root, "artifacts", "validation");
  const roots = [validationRoot, path.join(root, "artifacts", "ci")];
  const found = [];
  let bytes = 0;
  const visit = (absolute, depth) => {
    if (found.length > MAX_REFERENCE_FILES) throw new Error("REFERENCE_SCAN_LIMIT");
    const stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) throw new Error("REFERENCE_SCAN_LINK");
    if (stat.isFile()) {
      if (/(?:manifest|proof|evidence|deploy|release|running|investigation|validation|diagnostic).*\.(?:json|md|txt)$/i.test(path.basename(absolute))) {
        if (stat.size > MAX_REFERENCE_FILE_BYTES) throw new Error("REFERENCE_FILE_TOO_LARGE");
        bytes += stat.size;
        if (bytes > MAX_REFERENCE_SCAN_BYTES) throw new Error("REFERENCE_SCAN_BYTE_LIMIT");
        found.push(absolute);
      }
      return;
    }
    if (!stat.isDirectory() || depth <= 0) return;
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      const child = path.join(absolute, entry.name);
      if (entry.isSymbolicLink()) throw new Error("REFERENCE_SCAN_LINK");
      if (entry.isDirectory() && (entry.name === "prepush-candidate" || entry.name === "playwright-next" || /-next(?:-target)?$/i.test(entry.name))) continue;
      visit(child, depth - 1);
    }
  };
  for (const source of roots) {
    if (!fs.existsSync(source)) continue;
    assertSafeDirectoryRoot(source, { label: "artifact reference root" });
    visit(source, 5);
  }
  for (const relative of CANONICAL_REFERENCE_SOURCES) {
    let absolute;
    try { absolute = resolvePathWithinRoot(root, relative, { label: "canonical artifact reference source" }); }
    catch (error) { if (error?.code === "ENOENT") continue; throw error; }
    let stat;
    try { stat = fs.lstatSync(absolute); } catch (error) { if (error?.code === "ENOENT") continue; throw error; }
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error("CANONICAL_REFERENCE_SOURCE_UNSAFE");
    if (stat.size > MAX_REFERENCE_FILE_BYTES) throw new Error("REFERENCE_FILE_TOO_LARGE");
    bytes += stat.size;
    if (bytes > MAX_REFERENCE_SCAN_BYTES) throw new Error("REFERENCE_SCAN_BYTE_LIMIT");
    found.push(absolute);
    if (found.length > MAX_REFERENCE_FILES) throw new Error("REFERENCE_SCAN_LIMIT");
  }
  return [...new Set(found)];
}

function normalizedReferencePath(value) {
  return value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/{2,}/g, "/").toLocaleLowerCase("en-US");
}

function collectArtifactPathTokens(value, output) {
  if (typeof value === "string") {
    const matches = value.matchAll(/(?:^|[^A-Za-z0-9._~-])((?:\.\/)?artifacts[\\/][^\s"'`<>()[\]{}|,;]+)/gi);
    for (const match of matches) {
      const token = match[1].replace(/^\.\//, "").replace(/[.!?:]+$/g, "");
      output.add(normalizedReferencePath(token));
    }
  } else if (Array.isArray(value)) {
    for (const entry of value) collectArtifactPathTokens(entry, output);
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      collectArtifactPathTokens(key, output);
      collectArtifactPathTokens(entry, output);
    }
  }
}

export function resolveReferencedArtifacts(root) {
  const files = referenceFiles(root);
  const paths = new Set();
  for (const file of files) {
    let text;
    try { text = fs.readFileSync(file, "utf8"); }
    catch { throw new Error("REFERENCE_READ_FAILED"); }
    if (path.extname(file).toLowerCase() === ".json") {
      let document;
      try { document = JSON.parse(text); }
      catch { throw new Error("REFERENCE_JSON_INVALID"); }
      collectArtifactPathTokens(document, paths);
    } else collectArtifactPathTokens(text, paths);
  }
  const referencedAncestors = new Set(paths);
  for (const reference of paths) {
    let separator = reference.lastIndexOf("/");
    while (separator > 0) {
      referencedAncestors.add(reference.slice(0, separator));
      separator = reference.lastIndexOf("/", separator - 1);
    }
  }
  return {
    ambiguous: false,
    paths,
    includes(relativePath) {
      const needle = normalizedReferencePath(relativePath);
      if (referencedAncestors.has(needle)) return true;
      let candidate = needle;
      while (candidate) {
        if (paths.has(candidate)) return true;
        const separator = candidate.lastIndexOf("/");
        if (separator < 0) break;
        candidate = candidate.slice(0, separator);
      }
      return false;
    },
  };
}
