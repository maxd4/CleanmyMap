import path from "node:path";

const DOCUMENTATION_EXTENSIONS = Object.freeze([".md", ".mdx"]);
const LIFECYCLE_STATUSES = Object.freeze(["CURRENT", "PLAN", "AUDIT", "HISTORY", "SNAPSHOT", "ADR", "GENERATED"]);
const GENERATED_MARKER_PATTERN = /^(?:generated|auto-generated|ne pas modifier)/i;

export function normalizePath(value) {
  return String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}

export function isDocumentationFile(file) {
  return DOCUMENTATION_EXTENSIONS.includes(path.posix.extname(file).toLowerCase());
}

function hasGeneratedMarker(lines) {
  return lines.slice(0, 12).some((line) => {
    const trimmed = line.trimStart();
    const commentIndex = trimmed.indexOf("<!--");
    if (commentIndex >= 0 && GENERATED_MARKER_PATTERN.test(trimmed.slice(commentIndex + 4).trimStart())) return true;
    const withoutQuote = trimmed.startsWith(">") ? trimmed.slice(1).trimStart() : trimmed;
    return GENERATED_MARKER_PATTERN.test(withoutQuote);
  });
}

function declaredStatuses(value) {
  const statuses = [];
  let remaining = String(value ?? "").trim().replace(/^[`*]+|[`*]+$/g, "").trim();
  const statusPattern = /^(CURRENT|PLAN|AUDIT|HISTORY|SNAPSHOT|ADR|GENERATED)(?![\w-])/i;
  while (remaining) {
    const match = remaining.match(statusPattern);
    if (!match) break;
    statuses.push(match[1].toUpperCase());
    remaining = remaining.slice(match[0].length).replace(/^[`*]+/, "").trimStart();
    const separator = remaining.match(/^(?:\/|,|;|\band\b|\bet\b)\s*/i);
    if (!separator) break;
    remaining = remaining.slice(separator[0].length).replace(/^[`*]+/, "").trimStart();
  }
  return statuses;
}

function explicitLifecycleDeclarations(lines) {
  const statuses = new Set();
  let fence = null;
  let inFrontmatter = lines[0]?.trim() === "---";
  for (let index = 0; index < Math.min(lines.length, 32); index += 1) {
    const line = lines[index];
    const fenceState = updateFence(fence, line);
    if (fenceState.isFence) {
      fence = fenceState.fence;
      continue;
    }
    if (fence) continue;
    if (inFrontmatter) {
      if (index > 0 && line.trim() === "---") {
        inFrontmatter = false;
        continue;
      }
      const field = line.match(/^\s*(?:status|lifecycle|statut(?:_documentaire)?|état(?:_documentaire)?)\s*:\s*(.+?)\s*$/i);
      for (const status of field ? declaredStatuses(field[1]) : []) statuses.add(status);
      continue;
    }
    const declaration = line.match(/(?:^|[>\s*])(?:statut(?:\s+documentaire)?|état(?:\s+documentaire)?|status|lifecycle)\s*[:=—–-]\s*(.+?)\s*$/i);
    if (!declaration) continue;
    for (const status of declaredStatuses(declaration[1])) statuses.add(status);
  }
  return statuses;
}

export function documentLifecycle(file, lines) {
  const normalized = normalizePath(file);
  const statuses = explicitLifecycleDeclarations(lines);
  if (statuses.size === 0 && /(?:^|\/)architecture\/adr(?:\/|$)/i.test(normalized)) statuses.add("ADR");
  if (statuses.size === 0 && /(?:^|\/)sessions\/history(?:\/|$)/i.test(normalized)) statuses.add("HISTORY");
  if (statuses.size === 0 && hasGeneratedMarker(lines)) statuses.add("GENERATED");
  return {
    statuses: LIFECYCLE_STATUSES.filter((status) => statuses.has(status)),
    source: statuses.size > 0
      ? /(?:^|\/)architecture\/adr(?:\/|$)|(?:^|\/)sessions\/history(?:\/|$)/i.test(normalized) && explicitLifecycleDeclarations(lines).size === 0 ? "CANONICAL_PATH" : "EXPLICIT_MARKER"
      : "NOT_STATED",
  };
}

export function documentDomain(file) {
  const parts = normalizePath(file).split("/");
  if (parts[0] === "documentation" && parts[1]) return `documentation:${parts[1]}`;
  if (parts[0] === "apps" && parts[1]) return `apps:${parts[1]}`;
  return parts[0] || "root";
}

const FENCE_PATTERN = /^[ \t]{0,3}(`{3,}|~{3,})/;
const ATX_HEADING_PATTERN = /^[ \t]{0,3}(#{1,6})(?:[ \t]+|$)(.*)$/;
const SETEXT_HEADING_PATTERN = /^[ \t]{0,3}(=+|-+)[ \t]*$/;
const ANCHOR_ID_PATTERN = /\b(?:id|name)=["']([^"']+)["']/gi;

export function normalizeText(content) {
  return Buffer.isBuffer(content) ? content.toString("utf8").replaceAll("\r\n", "\n") : String(content).replaceAll("\r\n", "\n");
}

function removeInlineHtmlTags(title) {
  let result = "";
  let cursor = 0;
  while (cursor < title.length) {
    const open = title.indexOf("<", cursor);
    if (open === -1) return result + title.slice(cursor);
    const close = title.indexOf(">", open + 1);
    if (close === -1) return result + title.slice(cursor);
    result += title.slice(cursor, open);
    cursor = close + 1;
  }
  return result;
}

function stripHeadingMarkup(title) {
  const withoutClosingHashes = title.replace(/[ \t]+#+[ \t]*$/, "");
  return removeInlineHtmlTags(withoutClosingHashes).replace(/[`*_~]/g, "").trim();
}

export function slugifyHeading(title) {
  return stripHeadingMarkup(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, "")
    .trim()
    .replace(/[\s-]+/g, "-");
}

function addHeading(headings, line, depth, title) {
  const cleanTitle = stripHeadingMarkup(title);
  headings.push({ line, depth, title: cleanTitle, slug: slugifyHeading(cleanTitle) });
}

function readFence(line) {
  const match = line.match(FENCE_PATTERN);
  return match ? { marker: match[1][0], length: match[1].length, suffix: line.slice(match[0].length) } : null;
}

function updateFence(fence, line) {
  const candidate = readFence(line);
  if (!candidate) return { fence, isFence: false };
  if (!fence) return { fence: candidate, isFence: true };
  if (
    candidate.marker === fence.marker
    && candidate.length >= fence.length
    && /^[ \t]*$/.test(candidate.suffix)
  ) return { fence: null, isFence: true };
  return { fence, isFence: true };
}

export function inlineCodeRanges(line) {
  const ranges = [];
  for (let index = 0; index < line.length;) {
    if (line[index] !== "`") {
      index += 1;
      continue;
    }
    const start = index;
    while (index < line.length && line[index] === "`") index += 1;
    const length = index - start;
    let close = index;
    let matched = false;
    while (close < line.length) {
      const candidate = line.indexOf("`", close);
      if (candidate < 0) break;
      let end = candidate;
      while (end < line.length && line[end] === "`") end += 1;
      if (end - candidate === length) {
        ranges.push([start, end]);
        index = end;
        matched = true;
        break;
      }
      close = end;
    }
    if (!matched) index = start + length;
  }
  return ranges;
}

export function isInsideInlineCode(ranges, index) {
  return ranges.some(([start, end]) => index >= start && index < end);
}

export function* markdownContentLines(lines) {
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const state = updateFence(fence, line);
    if (state.isFence) {
      fence = state.fence;
      continue;
    }
    if (!fence) yield { index, line };
  }
}

export function parseMarkdownStructure(text) {
  const lines = text.split("\n");
  const headings = [];
  const explicitAnchors = new Set();
  let consumedThrough = -1;
  for (const { index, line } of markdownContentLines(lines)) {
    if (index <= consumedThrough) continue;
    const inlineRanges = inlineCodeRanges(line);
    for (const match of line.matchAll(ANCHOR_ID_PATTERN)) {
      if (!isInsideInlineCode(inlineRanges, match.index ?? -1)) explicitAnchors.add(match[1]);
    }
    const atx = line.match(ATX_HEADING_PATTERN);
    if (atx) {
      addHeading(headings, index + 1, atx[1].length, atx[2]);
      continue;
    }
    if (!line.trim() || !lines[index + 1] || !SETEXT_HEADING_PATTERN.test(lines[index + 1])) continue;
    addHeading(headings, index + 1, lines[index + 1].trim().startsWith("=") ? 1 : 2, line.trim());
    consumedThrough = index + 1;
  }

  const sections = headings.map((heading, index) => {
    const endLine = (headings[index + 1]?.line ?? lines.length + 1) - 1;
    return {
      title: heading.title,
      depth: heading.depth,
      startLine: heading.line,
      endLine,
      lines: endLine - heading.line + 1,
    };
  });
  const largestSection = sections.reduce((largest, section) => (
    !largest || section.lines > largest.lines || section.lines === largest.lines && section.startLine < largest.startLine ? section : largest
  ), null);
  const headingSlugs = new Set();
  for (const heading of headings) {
    const base = heading.slug;
    if (!base) continue;
    let slug = base;
    let suffix = 1;
    while (headingSlugs.has(slug)) slug = `${base}-${suffix++}`;
    headingSlugs.add(slug);
  }
  return { lines, headings, sections, largestSection, headingSlugs, explicitAnchors };
}
