#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const MAX_WARNING_FILES = 20;
const UI_ROOTS = ["apps/web/src/components", "apps/web/src/app"];
const JARGON = [
  ["snapshot", /\bsnapshot\b/g],
  ["provenance", /\bprovenance\b/g],
  ["proxy", /\bproxy\b/g],
  ["projection", /\bprojections?\b/g],
  ["contrat", /\bcontrats?\b/g],
  ["non qualifié", /\bnon\s+qualifie(?:e|es|s)?\b/g],
  ["clean_place", /\bclean[ _-]?place\b/g],
  ["version de modèle", /\bversion\s+de\s+modele\b/g],
  ["ne constitue pas", /\bne\s+constitue\s+pas\b/g],
  ["ne mesure pas", /\bne\s+mesure\s+pas\b/g],
  ["hypothèse", /\bhypothese\b/g],
  ["audit", /\baudits?\b/g],
];
const TEXT_ATTRIBUTES = new Set([
  "alt", "aria-braillelabel", "aria-brailleroledescription", "aria-description", "aria-label",
  "aria-placeholder", "aria-roledescription", "aria-valuetext",
  "body", "caption", "children", "content", "description", "details", "emptylabel",
  "emptytext", "error", "errormessage", "help", "helptext", "helper", "helpertext",
  "hint", "label", "message", "placeholder", "subtitle", "summary", "text", "title",
  "tooltip", "value",
]);

function normalizedCopy(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
}

function isTestPath(filePath) {
  const normalized = filePath.replaceAll("\\", "/").toLowerCase();
  return /(?:^|\/)(__tests__|tests)(?:\/|$)/.test(normalized) || /\.(?:test|spec)\.tsx?$/.test(normalized);
}

export function isExcludedUiPath(filePath) {
  const normalized = filePath.replaceAll("\\", "/").toLowerCase();
  if (!normalized.endsWith(".tsx") || isTestPath(normalized)) return true;
  if (/(?:^|\/)src\/components\/(?:accueil|admin|chat|messagerie)(?:\/|$)/.test(normalized)) return true;
  const appMarker = normalized.indexOf("/src/app/");
  if (appMarker < 0) return false;
  const appRelative = normalized.slice(appMarker + "/src/app/".length);
  const routeSegments = appRelative.split("/").slice(0, -1)
    .filter((segment) => segment && !/^\(.*\)$/.test(segment) && !segment.startsWith("@") && !/^\[\.\.\./.test(segment));
  const route = `/${routeSegments.join("/")}`;
  if (route === "/" && path.posix.basename(normalized) === "page.tsx") return true;
  if (/^\/(?:admin|chat|messagerie|methodologie|open-data)(?:\/|$)/.test(route)) return true;
  return /^\/(?:legal|mentions-legales|politique-de-confidentialite|confidentialite|conditions-generales(?:-utilisation)?|conditions-d-utilisation|cgu|cgv|privacy|cookies)(?:\/|$)/.test(route);
}

function collectStaticExpressionText(expression, output) {
  if (ts.isStringLiteralLike(expression)) { output.push(expression.text); return; }
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)
    || ts.isTypeAssertionExpression(expression) || ts.isNonNullExpression(expression)) {
    collectStaticExpressionText(expression.expression, output);
    return;
  }
  if (ts.isSatisfiesExpression(expression)) { collectStaticExpressionText(expression.expression, output); return; }
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    collectStaticExpressionText(expression.left, output);
    collectStaticExpressionText(expression.right, output);
    return;
  }
  if (ts.isConditionalExpression(expression)) {
    collectStaticExpressionText(expression.whenTrue, output);
    collectStaticExpressionText(expression.whenFalse, output);
    return;
  }
  if (ts.isTemplateExpression(expression)) {
    output.push(expression.head.text);
    for (const span of expression.templateSpans) {
      collectStaticExpressionText(span.expression, output);
      output.push(span.literal.text);
    }
    return;
  }
  if (ts.isArrayLiteralExpression(expression)) {
    for (const element of expression.elements) collectStaticExpressionText(element, output);
  }
}

function isTextAttribute(name) {
  const normalized = name.toLowerCase();
  return TEXT_ATTRIBUTES.has(normalized);
}

export function findVisibleCopyJargon(filePath, sourceText) {
  if (isExcludedUiPath(filePath)) return [];
  const source = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visible = [];
  const addVisible = (node, text) => {
    if (!text) return;
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    visible.push({ line, text: text.replace(/\s+/g, " ").trim() });
  };
  const visit = (node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "CmmDisclosure") {
      visit(node.openingElement);
      return;
    }
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "details") {
      visit(node.openingElement);
      for (const child of node.children) {
        if (ts.isJsxElement(child) && child.openingElement.tagName.getText(source) === "summary") visit(child);
      }
      return;
    }
    if (ts.isJsxSelfClosingElement(node) && ["CmmDisclosure", "details"].includes(node.tagName.getText(source))) {
      visit(node.attributes);
      return;
    }
    if (ts.isJsxText(node)) addVisible(node, node.text);
    if (ts.isJsxAttribute(node) && isTextAttribute(node.name.getText(source)) && node.initializer) {
      if (ts.isStringLiteralLike(node.initializer)) addVisible(node.initializer, node.initializer.text);
      else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
        const parts = [];
        collectStaticExpressionText(node.initializer.expression, parts);
        addVisible(node.initializer, parts.join(" "));
      }
    }
    if (ts.isJsxExpression(node) && node.expression
      && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      const parts = [];
      collectStaticExpressionText(node.expression, parts);
      addVisible(node, parts.join(" "));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const findings = [];
  for (const item of visible) {
    const copy = normalizedCopy(item.text);
    for (const [term, pattern] of JARGON) {
      const matcher = new RegExp(pattern.source, "g");
      for (const match of copy.matchAll(matcher)) findings.push({ file: filePath.replaceAll("\\", "/"), line: item.line, term, excerpt: item.text.slice(0, 160), offset: match.index });
    }
  }
  return findings.sort((left, right) => left.file.localeCompare(right.file, "en") || left.line - right.line || left.term.localeCompare(right.term, "en"));
}

function listTsxFiles(root, relativeDirectory) {
  const directory = path.join(root, ...relativeDirectory.split("/"));
  if (!fs.existsSync(directory)) return [];
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory()) files.push(...listTsxFiles(root, relative));
    else if (entry.isFile() && entry.name.endsWith(".tsx") && !isExcludedUiPath(relative)) files.push(relative);
  }
  return files;
}

export function scanUiCopyJargon(root = process.cwd()) {
  const files = UI_ROOTS.flatMap((directory) => listTsxFiles(root, directory)).sort((left, right) => left.localeCompare(right, "en"));
  const findings = files.flatMap((file) => findVisibleCopyJargon(file, fs.readFileSync(path.join(root, ...file.split("/")), "utf8")));
  return { scannedFiles: files.length, occurrenceCount: findings.length, findings };
}

function printReport(report, json) {
  if (json) { console.log(JSON.stringify(report, null, 2)); return; }
  if (report.findings.length === 0) {
    console.log(`UI copy jargon check passed (${report.scannedFiles} TSX files; no listed terms found).`);
    return;
  }
  const byFile = new Map();
  for (const finding of report.findings) {
    if (!byFile.has(finding.file)) byFile.set(finding.file, new Map());
    const terms = byFile.get(finding.file);
    terms.set(finding.term, (terms.get(finding.term) ?? 0) + 1);
  }
  const entries = [...byFile.entries()];
  console.warn(`UI_COPY_JARGON_WARNING: ${report.occurrenceCount} occurrence(s) in ${entries.length} file(s); advisory scan, detected occurrences are non-blocking.`);
  for (const [file, terms] of entries.slice(0, MAX_WARNING_FILES)) console.warn(`- ${file}: ${[...terms.keys()].join(", ")}`);
  if (entries.length > MAX_WARNING_FILES) console.warn(`- ${entries.length - MAX_WARNING_FILES} additional file(s) omitted; use --json for the complete report.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const json = process.argv.includes("--json");
  try { printReport(scanUiCopyJargon(), json); }
  catch (error) {
    console.error(`UI_COPY_JARGON_CHECK_FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
