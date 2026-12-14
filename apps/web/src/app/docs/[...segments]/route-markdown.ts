import { escapeHtml } from "@/lib/security/html-escape";

function renderInlineMarkdown(value: string): string {
  const escaped = escapeHtml(value);
  const withCode = escaped.replace(/`([^`]+)`/g, "<code>$1</code>");
  const withLinks = replaceInlineMarkdownLinks(withCode);

  return withLinks
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

type InlineMarkdownLinkResult =
  | { kind: "tail"; text: string }
  | { kind: "skip"; text: string; nextCursor: number }
  | { kind: "link"; text: string; nextCursor: number };

type InlineMarkdownLinkDestination = {
  href: string;
  title?: string;
  end: number;
};

function readInlineMarkdownLinkDestination(
  value: string,
  start: number,
): InlineMarkdownLinkDestination | null {
  let hrefEnd = start;
  while (hrefEnd < value.length && !/\s/.test(value[hrefEnd] ?? "") && value[hrefEnd] !== ")") {
    hrefEnd += 1;
  }
  if (hrefEnd === start) return null;

  if (value[hrefEnd] === ")") {
    return { href: value.slice(start, hrefEnd), end: hrefEnd };
  }

  let end = hrefEnd;
  while (end < value.length && /\s/.test(value[end] ?? "")) end += 1;
  if (value[end] !== '"') return null;

  const titleEnd = value.indexOf('"', end + 1);
  if (titleEnd <= end + 1 || value[titleEnd + 1] !== ")") return null;
  return {
    href: value.slice(start, hrefEnd),
    title: value.slice(end + 1, titleEnd),
    end: titleEnd + 1,
  };
}

function readNextInlineMarkdownLink(
  value: string,
  cursor: number,
): InlineMarkdownLinkResult {
  const openBracket = value.indexOf("[", cursor);
  if (openBracket < 0) return { kind: "tail", text: value.slice(cursor) };

  const closeBracket = value.indexOf("]", openBracket + 1);
  if (closeBracket < 0) return { kind: "tail", text: value.slice(cursor) };
  if (closeBracket <= openBracket + 1 || value[closeBracket + 1] !== "(") {
    return {
      kind: "skip",
      text: value.slice(cursor, closeBracket + 1),
      nextCursor: closeBracket + 1,
    };
  }

  const destination = readInlineMarkdownLinkDestination(value, closeBracket + 2);
  if (!destination) {
    return {
      kind: "skip",
      text: value.slice(cursor, openBracket + 1),
      nextCursor: openBracket + 1,
    };
  }

  const label = value.slice(openBracket + 1, closeBracket);
  const safeTitle = destination.title ? ` title="${escapeHtml(destination.title)}"` : "";
  return {
    kind: "link",
    text: `${value.slice(cursor, openBracket)}<a href="${escapeHtml(destination.href)}" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint"${safeTitle}>${label}</a>`,
    nextCursor: destination.end + 1,
  };
}

function replaceInlineMarkdownLinks(value: string): string {
  let output = "";
  let cursor = 0;

  while (cursor < value.length) {
    const link = readNextInlineMarkdownLink(value, cursor);
    output += link.text;
    if (link.kind === "tail") {
      break;
    }
    cursor = link.nextCursor;
  }

  return output;
}

function renderTable(lines: string[]): string {
  const rows = lines
    .map((line) =>
      line
        .split("|")
        .map((cell) => cell.trim())
        .filter((cell, index, arr) => !(index === 0 && cell === "") && !(index === arr.length - 1 && cell === "")),
    )
    .filter((cells) => cells.length > 0);

  if (rows.length < 2) {
    return lines.map((line) => `<p>${renderInlineMarkdown(line)}</p>`).join("");
  }

  const header = rows[0] ?? [];
  const bodyRows = rows.slice(2);

  return `
    <div class="cmm-doc-table-wrap">
      <table>
        <thead>
          <tr>${header.map((cell) => `<th>${renderInlineMarkdown(cell)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${bodyRows
            .map(
              (row) =>
                `<tr>${header.map((_, index) => `<td>${renderInlineMarkdown(row[index] ?? "")}</td>`).join("")}</tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderCodeBlock(lines: string[], startIndex: number) {
  const language = (lines[startIndex] ?? "").trim().slice(3).trim();
  let index = startIndex + 1;
  const codeLines: string[] = [];

  while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
    codeLines.push(lines[index] ?? "");
    index += 1;
  }

  const html = `
        <pre class="cmm-doc-code">
          ${language ? `<div class="cmm-doc-code-lang">${escapeHtml(language)}</div>` : ""}
          <code>${escapeHtml(codeLines.join("\n"))}</code>
        </pre>
      `;

  return { html, nextIndex: index < lines.length ? index + 1 : index };
}

function collectBlockLines(
  lines: string[],
  startIndex: number,
  shouldContinue: (line: string) => boolean,
) {
  const endIndex = lines.findIndex((line, index) => index >= startIndex && !shouldContinue(line));
  const nextIndex = endIndex === -1 ? lines.length : endIndex;
  return { lines: lines.slice(startIndex, nextIndex), nextIndex };
}

function renderCallout(lines: string[], startIndex: number) {
  const kind = (lines[startIndex] ?? "").trim().replace(/^:::\s*/, "").trim();
  const allowedKind = kind === "important" || kind === "limite" ? kind : "note";
  const block = collectBlockLines(lines, startIndex + 1, (line) => line.trim() !== ":::");

  const html = `
        <aside class="cmm-doc-callout cmm-doc-callout-${allowedKind}">
          <div class="cmm-doc-callout-title">${
            allowedKind === "limite" ? "Limite" : allowedKind === "important" ? "Important" : "Note"
          }</div>
          ${renderMarkdown(block.lines.join("\n"))}
        </aside>
      `;

  return { html, nextIndex: block.nextIndex < lines.length ? block.nextIndex + 1 : block.nextIndex };
}

function renderTableBlock(lines: string[], startIndex: number) {
  const block = collectBlockLines(lines, startIndex, (line) => line.trim().startsWith("|"));
  return { html: renderTable(block.lines), nextIndex: block.nextIndex };
}

function renderListBlock(lines: string[], startIndex: number, ordered: boolean) {
  const items: string[] = [];
  const isListItem = (line: string) => ordered ? /^\d+\.\s/.test(line) : line.startsWith("- ") || line.startsWith("* ");
  const block = collectBlockLines(lines, startIndex, (line) => isListItem(line.trim()));
  for (const current of block.lines.map((line) => line.trim())) {
    items.push(ordered ? current.replace(/^\d+\.\s/, "") : current.slice(2));
  }

  const tag = ordered ? "ol" : "ul";
  return {
    html: `<${tag}>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join("")}</${tag}>`,
    nextIndex: block.nextIndex,
  };
}

function renderQuoteBlock(lines: string[], startIndex: number) {
  const quoteLines: string[] = [];
  let index = startIndex;

  while (index < lines.length && (lines[index] ?? "").trim().startsWith(">")) {
    quoteLines.push((lines[index] ?? "").trim().replace(/^>\s?/, ""));
    index += 1;
  }

  return { html: `<blockquote>${renderMarkdown(quoteLines.join("\n"))}</blockquote>`, nextIndex: index };
}

type MarkdownBlockKind =
  | "blank"
  | "paragraph"
  | "code"
  | "callout"
  | "table"
  | "unordered-list"
  | "ordered-list"
  | "quote"
  | "h1"
  | "h2"
  | "h3"
  | "horizontal-rule";

type MarkdownBlockResult = {
  html: string;
  nextIndex: number;
};

function classifyMarkdownLine(lines: string[], index: number): MarkdownBlockKind {
  const line = lines[index] ?? "";
  const trimmed = line.trim();
  if (!trimmed) return "blank";
  if (trimmed.startsWith("```")) return "code";
  if (trimmed.startsWith(":::")) return "callout";
  if (trimmed.startsWith("|") && (lines[index + 1] ?? "").includes("---")) return "table";
  if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) return "unordered-list";
  if (/^\d+\.\s/.test(trimmed)) return "ordered-list";
  if (trimmed.startsWith(">")) return "quote";
  if (trimmed.startsWith("# ")) return "h1";
  if (trimmed.startsWith("## ")) return "h2";
  if (trimmed.startsWith("### ")) return "h3";
  if (trimmed === "---" || trimmed === "***") return "horizontal-rule";
  return "paragraph";
}

function renderMarkdownBlock(
  lines: string[],
  startIndex: number,
  kind: Exclude<MarkdownBlockKind, "blank" | "paragraph">,
): MarkdownBlockResult {
  switch (kind) {
    case "code":
      return renderCodeBlock(lines, startIndex);
    case "callout":
      return renderCallout(lines, startIndex);
    case "table":
      return renderTableBlock(lines, startIndex);
    case "unordered-list":
      return renderListBlock(lines, startIndex, false);
    case "ordered-list":
      return renderListBlock(lines, startIndex, true);
    case "quote":
      return renderQuoteBlock(lines, startIndex);
    case "h1":
      return {
        html: `<h1>${renderInlineMarkdown((lines[startIndex] ?? "").trim().slice(2))}</h1>`,
        nextIndex: startIndex + 1,
      };
    case "h2":
      return {
        html: `<h2>${renderInlineMarkdown((lines[startIndex] ?? "").trim().slice(3))}</h2>`,
        nextIndex: startIndex + 1,
      };
    case "h3":
      return {
        html: `<h3>${renderInlineMarkdown((lines[startIndex] ?? "").trim().slice(4))}</h3>`,
        nextIndex: startIndex + 1,
      };
    case "horizontal-rule":
      return { html: "<hr />", nextIndex: startIndex + 1 };
  }
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  const paragraphLines: string[] = [];
  let index = 0;

  const flushParagraph = () => {
    if (!paragraphLines.length) {
      return;
    }

    html.push(`<p>${renderInlineMarkdown(paragraphLines.join(" "))}</p>`);
    paragraphLines.length = 0;
  };

  while (index < lines.length) {
    const kind = classifyMarkdownLine(lines, index);
    if (kind === "blank") {
      flushParagraph();
      index += 1;
      continue;
    }

    if (kind === "paragraph") {
      paragraphLines.push((lines[index] ?? "").trim());
      index += 1;
      continue;
    }

    flushParagraph();
    const block = renderMarkdownBlock(lines, index, kind);
    html.push(block.html);
    index = block.nextIndex;
  }

  flushParagraph();
  return html.join("\n");
}
