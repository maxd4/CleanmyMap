import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = process.cwd();
const TARGET = join(ROOT, "documentation", "sessions", "history", "latest-session.md");
const LOCAL_TARGET = join(ROOT, ".local", "session-close", "latest-session.md");
const SECTIONS = ["Done", "In Progress", "Next", "Risks"];
const DEFAULT_MAX_LINES = 140;
const MAX_ITEMS_PER_SECTION = 8;
const MAX_SHARED_NON_WHITESPACE_CHARS = 1_600;
const MAX_LOCAL_BYTES = 4_096;
const SESSION_STALE_AFTER_DAYS = 14;

export { LOCAL_TARGET, MAX_ITEMS_PER_SECTION, MAX_SHARED_NON_WHITESPACE_CHARS, SESSION_STALE_AFTER_DAYS, SECTIONS, TARGET };

function parseArgs(argv) {
  const out = {
    done: [],
    progress: [],
    next: [],
    risk: [],
    reset: false,
    print: false,
    shared: false,
    maxLines: DEFAULT_MAX_LINES,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--done" && argv[i + 1]) {
      out.done.push(argv[++i]);
      continue;
    }
    if (token === "--progress" && argv[i + 1]) {
      out.progress.push(argv[++i]);
      continue;
    }
    if (token === "--next" && argv[i + 1]) {
      out.next.push(argv[++i]);
      continue;
    }
    if (token === "--risk" && argv[i + 1]) {
      out.risk.push(argv[++i]);
      continue;
    }
    if (token === "--max-lines" && argv[i + 1]) {
      const value = Number(argv[++i]);
      if (Number.isFinite(value) && value > 50) {
        out.maxLines = Math.trunc(value);
      }
      continue;
    }
    if (token === "--reset") {
      out.reset = true;
      continue;
    }
    if (token === "--shared") {
      out.shared = true;
      continue;
    }
    if (token === "--print") {
      out.print = true;
      continue;
    }
  }

  return out;
}

function emptyState() {
  return {
    "Done": [],
    "In Progress": [],
    "Next": [],
    "Risks": [],
  };
}

export function parseExisting(content) {
  const state = emptyState();
  let current = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const heading = line.match(/^##\s+(Done|In Progress|Next|Risks)\s*$/);
    if (heading) {
      current = heading[1];
      continue;
    }
    if (!current) {
      continue;
    }
    const item = line.trimStart();
    if (item.startsWith("- ")) {
      state[current].push(item.slice(2).trim());
    }
  }

  return state;
}

export function validateSessionMemory(content) {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") {
    lines.pop();
  }

  const errors = [];
  const state = emptyState();
  let index = 0;

  if (lines[index] !== "# Latest Session") {
    errors.push("first line must be '# Latest Session'");
  }
  index += 1;

  if (lines[index] !== "") {
    errors.push("title must be followed by one blank line");
  }
  index += 1;

  const updatedMatch = lines[index]?.match(/^Updated: (\d{4}-\d{2}-\d{2})$/);
  if (!updatedMatch || Number.isNaN(Date.parse(`${updatedMatch[1]}T00:00:00Z`))) {
    errors.push("updated date must use 'Updated: YYYY-MM-DD'");
  }
  index += 1;

  if (lines[index] !== "") {
    errors.push("updated date must be followed by one blank line");
  }
  index += 1;

  for (const section of SECTIONS) {
    if (lines[index] !== `## ${section}`) {
      errors.push(`expected section '## ${section}'`);
    }
    index += 1;

    const items = [];
    while (index < lines.length && lines[index] !== "") {
      const item = lines[index].match(/^\- (.+)$/);
      if (!item) {
        errors.push(`${section} contains a non-bullet line`);
      } else {
        items.push(item[1]);
      }
      index += 1;
    }

    if (items.length === 0) {
      errors.push(`${section} must contain at least one bullet`);
    }
    if (items.length > MAX_ITEMS_PER_SECTION) {
      errors.push(`${section} contains more than ${MAX_ITEMS_PER_SECTION} bullets`);
    }
    if (items.includes("None.") && items.length !== 1) {
      errors.push(`${section} cannot mix '- None.' with other bullets`);
    }
    state[section] = items;

    if (section !== SECTIONS.at(-1)) {
      if (lines[index] !== "") {
        errors.push(`${section} must be followed by one blank line`);
      }
      index += 1;
    }
  }

  if (index < lines.length) {
    errors.push("unexpected content after Risks");
  }

  return {
    valid: errors.length === 0,
    errors,
    date: updatedMatch?.[1] ?? null,
    state,
  };
}

export function sessionMemoryStatus(content, now = new Date()) {
  const validation = validateSessionMemory(content);
  if (!validation.valid) {
    return { ...validation, stale: false, ageDays: null };
  }

  const updatedAt = Date.parse(`${validation.date}T00:00:00Z`);
  const ageDays = Math.max(0, Math.floor((now.getTime() - updatedAt) / 86_400_000));
  return {
    ...validation,
    stale: ageDays > SESSION_STALE_AFTER_DAYS,
    ageDays,
  };
}

export function assertValidSessionMemory(content) {
  const status = sessionMemoryStatus(content);
  if (!status.valid) {
    throw new Error(`Invalid session memory format: ${status.errors.join("; ")}`);
  }
  return status;
}

function normalizeItems(items) {
  const deduped = [];
  const seen = new Set();

  for (const value of items) {
    const trimmed = String(value ?? "").trim();
    if (!trimmed) {
      continue;
    }
    if (seen.has(trimmed.toLowerCase())) {
      continue;
    }
    seen.add(trimmed.toLowerCase());
    deduped.push(trimmed);
  }

  return deduped.slice(0, MAX_ITEMS_PER_SECTION);
}

export function buildMarkdown(state, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const lines = ["# Latest Session", "", `Updated: ${today}`, ""];

  for (const section of SECTIONS) {
    lines.push(`## ${section}`);
    const items = normalizeItems(state[section]);
    if (items.length === 0) {
      lines.push("- None.");
    } else {
      for (const item of items) {
        lines.push(`- ${item}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}

function nonWhitespaceLength(content) {
  return [...content].filter((character) => !/\s/u.test(character)).length;
}

function boundedItems(items) {
  return normalizeItems(items).map((item) => [...item].slice(0, 320).join(""));
}

export function buildBoundedSharedMarkdown(state, now = new Date()) {
  const bounded = Object.fromEntries(SECTIONS.map((section) => [section, boundedItems(state[section])]));
  let content = buildMarkdown(bounded, now);
  while (nonWhitespaceLength(content) > MAX_SHARED_NON_WHITESPACE_CHARS) {
    const removableSection = [...SECTIONS].reverse().find((section) => bounded[section].length > 1);
    if (removableSection) {
      bounded[removableSection].pop();
    } else {
      const section = [...SECTIONS].reverse().find((name) => bounded[name].length > 0);
      if (!section) break;
      bounded[section][0] = [...bounded[section][0]].slice(0, Math.max(1, [...bounded[section][0]].length - 64)).join("");
    }
    content = buildMarkdown(bounded, now);
  }
  return content;
}

function readPrior(target) {
  return existsSync(target) ? parseExisting(readFileSync(target, "utf8")) : emptyState();
}

function mergeInput(state, args) {
  state.Done.unshift(...args.done);
  state["In Progress"].unshift(...args.progress);
  state.Next.unshift(...args.next);
  state.Risks.unshift(...args.risk);
  return state;
}

function writeLocalNote(content) {
  let bounded = content;
  while (Buffer.byteLength(bounded, "utf8") > MAX_LOCAL_BYTES) {
    const lines = bounded.split("\n");
    const itemIndex = lines.findLastIndex((line) => line.startsWith("- "));
    if (itemIndex >= 0) lines.splice(itemIndex, 1);
    else bounded = [...bounded].slice(0, Math.max(1, [...bounded].length - 256)).join("");
    if (itemIndex >= 0) bounded = lines.join("\n");
  }
  mkdirSync(join(ROOT, ".local", "session-close"), { recursive: true });
  writeFileSync(LOCAL_TARGET, bounded, "utf8");
}

function trimLines(content, maxLines) {
  const lines = content.split(/\r?\n/);
  if (lines.length <= maxLines) {
    return content;
  }
  return lines.slice(0, maxLines).join("\n").trimEnd() + "\n";
}

export function main(argv = process.argv) {
  const args = parseArgs(argv);
  const target = args.shared ? TARGET : LOCAL_TARGET;
  const state = mergeInput(args.reset ? emptyState() : readPrior(target), args);
  const built = args.shared ? buildBoundedSharedMarkdown(state) : buildMarkdown(Object.fromEntries(SECTIONS.map((section) => [section, boundedItems(state[section])] )));
  const finalContent = trimLines(built, args.maxLines);

  try {
    if (args.shared) writeFileSync(target, finalContent, "utf8");
    else writeLocalNote(finalContent);
  } catch (error) {
    if (!args.shared) {
      console.warn(`Local session note was not written: ${error.message}`);
      console.log("LOCAL_NOTE=NOT_WRITTEN");
      return;
    }
    throw error;
  }

  if (args.print) {
    process.stdout.write(finalContent);
  } else {
    console.log(`Updated: ${target}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
