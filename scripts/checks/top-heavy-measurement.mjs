import path from "node:path";
import { classifyRepositoryFile } from "./quality-scope.mjs";

export const HEAVY_FILE_EXTENSIONS = new Set([".ts", ".tsx", ".mjs", ".js", ".ps1", ".py"]);
export const TOP_HEAVY_SCAN_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts", "e2e", "maintenance/python"]);
const ARCHITECTURE_SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);

function isIgnoredPath(file) {
  return /(?:^|\/)(?:\.git|node_modules|\.next|artifacts|\.cache|dist|build|coverage)(?:\/|$)/.test(file)
    || /^apps\/mobile\/vendor\//i.test(file)
    || /(?:^|\/)(?:third[-_]?party)(?:\/|$)/i.test(file);
}

export function isTopHeavyMeasuredPath(file) {
  return TOP_HEAVY_SCAN_ROOTS.some((root) => file.startsWith(`${root}/`))
    && HEAVY_FILE_EXTENSIONS.has(path.posix.extname(file)) && !isIgnoredPath(file);
}

function isMeasuredFile(file) {
  return isTopHeavyMeasuredPath(file);
}

function isArchitectureSourceFile(file) {
  if (!ARCHITECTURE_SOURCE_EXTENSIONS.has(path.posix.extname(file)) || isIgnoredPath(file)) return false;
  return !/(?:^|\/)(?:assets?|migrations?|vendor|third[-_]?party)(?:\/|$)/i.test(file);
}

export function measureContent(content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  const normalizedText = buffer.toString("utf8").replaceAll("\r\n", "\n");
  return {
    lines: normalizedText.split("\n").length,
    bytes: Buffer.byteLength(normalizedText, "utf8"),
  };
}

function measureRepositoryFile(view, file) {
  const content = view.readBinary(file);
  const kind = classifyFileKind(file, content);
  return {
    file,
    ...measureContent(content),
    kind,
    generated: isRegenerableGeneratedFile(file, content),
  };
}

export function collectMeasuredRows(view, scanRoots) {
  return [...new Set(scanRoots.flatMap((root) => view.listFiles(root)))]
    .filter(isMeasuredFile)
    .map((file) => measureRepositoryFile(view, file));
}

export function collectArchitectureRows(view, scanRoots) {
  return [...new Set(scanRoots.flatMap((root) => view.listFiles(root)))]
    .filter(isArchitectureSourceFile)
    .map((file) => measureRepositoryFile(view, file));
}

export function classifyFileKind(file, content = null) {
  const { nature } = classifyRepositoryFile(file, { content });
  if (nature === "generated") return "generated";
  if (nature === "test" || nature === "test-support") return "test";
  if (nature === "static-data" || nature === "configuration" || nature === "fixture" || nature === "type-declaration") {
    return "data/config";
  }
  return "runtime";
}

const GENERATED_SOURCE_MARKER = /(?:@generated\b|generated\s+(?:file|source)|do not edit|ne pas modifier)/i;

export function isRegenerableGeneratedFile(file, content = "") {
  if (classifyFileKind(file) !== "generated") return false;

  const normalized = file.replaceAll("\\", "/");
  if (/(?:^|\/)next-env\.d\.ts$/i.test(normalized)) return true;

  const text = Buffer.isBuffer(content) ? content.toString("utf8") : String(content);
  return GENERATED_SOURCE_MARKER.test(text.slice(0, 4096));
}
