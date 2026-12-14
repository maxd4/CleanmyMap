import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

const sourceRoot = path.resolve("src");
const consultableDocument = /\.(?:pdf|png|jpe?g|gif|webp|svg|avif|txt|docx?|xlsx?|pptx?)(?:$|[?#])/i;
const violations = [];

function jsxName(node) {
  return ts.isIdentifier(node.tagName) ? node.tagName.text : undefined;
}

function literalAttribute(node, name) {
  const attr = node.attributes.properties.find((item) =>
    ts.isJsxAttribute(item) && item.name.getText() === name,
  );
  if (!attr || !ts.isJsxAttribute(attr) || !attr.initializer) return undefined;
  if (ts.isStringLiteral(attr.initializer)) return attr.initializer.text;
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression && ts.isStringLiteral(attr.initializer.expression)) {
    return attr.initializer.expression.text;
  }
  return undefined;
}

async function visitDirectory(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await visitDirectory(file);
      continue;
    }
    if (!/\.(?:tsx|jsx)$/.test(entry.name) || /\.(?:test|spec)\./.test(entry.name)) continue;
    const text = await readFile(file, "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const name = jsxName(node);
        if (name === "a" || name === "Link") {
          const href = literalAttribute(node, "href");
          const target = literalAttribute(node, "target");
          const describedBy = literalAttribute(node, "aria-describedby") ?? "";
          const rel = (literalAttribute(node, "rel") ?? "").toLowerCase().split(/\s+/);
          const download = node.attributes.properties.some((item) => ts.isJsxAttribute(item) && item.name.getText() === "download");
          const external = href ? /^https?:\/\//i.test(href) : false;
          const consultable = href ? consultableDocument.test(href) : false;
          const internalDocumentation = href ? /^\/(?:docs|documentation)\//i.test(href) : false;
          const isResource = external || consultable || internalDocumentation;
          const position = source.getLineAndCharacterOfPosition(node.getStart(source));
          const location = `${path.relative(sourceRoot, file).replaceAll("\\", "/")}:${position.line + 1}`;

          if (target === "_blank" && (!rel.includes("noopener") || !rel.includes("noreferrer"))) {
            violations.push(`${location}: target="_blank" must include rel="noopener noreferrer"`);
          }
          if (target === "_blank" && !describedBy.split(/\s+/).includes("cmm-new-tab-hint")) {
            violations.push(`${location}: new-tab link must reference the accessible new-tab hint`);
          }
          if (isResource && !download && target !== "_blank") {
            violations.push(`${location}: literal external/document resource must open in a new tab or declare download`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(source);
  }
}

await visitDirectory(sourceRoot);
if (violations.length) {
  console.error(`Link opening policy: ${violations.length} violation(s)`);
  for (const violation of violations) console.error(`- ${violation}`);
  process.exitCode = 1;
} else {
  console.log("Link opening policy: PASS");
}
