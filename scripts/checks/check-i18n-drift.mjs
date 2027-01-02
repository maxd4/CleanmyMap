import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WEB_SOURCE = "apps/web/src";
const LOCALE_FILES = { fr: "apps/web/src/locales/fr.json", en: "apps/web/src/locales/en.json" };
const FRENCH_GRAMMAR_RULES = [
  { id: "FRENCH_REGION_GENDER", pattern: /\bde\s+son\s+région\b/giu, expected: "de sa région" },
  { id: "FRENCH_REGION_GENDER", pattern: /\bd[’']un\s+même\s+région\b/giu, expected: "d’une même région" },
];

function countTranslationLeaves(value) {
  if (typeof value === "string") return 1;
  if (Array.isArray(value)) return value.reduce((total, entry) => total + countTranslationLeaves(entry), 0);
  if (!value || typeof value !== "object") return 0;
  return Object.values(value).reduce((total, entry) => total + countTranslationLeaves(entry), 0);
}

function compareTranslationTrees(fr, en, key = "", findings = []) {
  const frIsRecord = Boolean(fr) && typeof fr === "object" && !Array.isArray(fr);
  const enIsRecord = Boolean(en) && typeof en === "object" && !Array.isArray(en);
  if (frIsRecord && enIsRecord) {
    const keys = [...new Set([...Object.keys(fr), ...Object.keys(en)])].sort((a, b) => a.localeCompare(b, "en"));
    for (const child of keys) {
      const childPath = key ? `${key}.${child}` : child;
      const inFr = Object.hasOwn(fr, child);
      const inEn = Object.hasOwn(en, child);
      if (!inFr || !inEn) {
        findings.push({ rule: inFr ? "MISSING_IN_EN" : "MISSING_IN_FR", key: childPath });
      } else compareTranslationTrees(fr[child], en[child], childPath, findings);
    }
    return findings;
  }
  if (frIsRecord !== enIsRecord || Array.isArray(fr) !== Array.isArray(en) || typeof fr !== typeof en) {
    findings.push({ rule: "TRANSLATION_TYPE_MISMATCH", key });
  }
  return findings;
}

function flattenStrings(value, key = "", output = []) {
  if (typeof value === "string") output.push({ key, text: value });
  else if (Array.isArray(value)) value.forEach((entry, index) => flattenStrings(entry, `${key}[${index}]`, output));
  else if (value && typeof value === "object") {
    for (const child of Object.keys(value).sort((a, b) => a.localeCompare(b, "en"))) {
      flattenStrings(value[child], key ? `${key}.${child}` : child, output);
    }
  }
  return output;
}

function listSourceFiles(root) {
  const absoluteRoot = path.join(root, WEB_SOURCE);
  const pendingDirectories = fs.existsSync(absoluteRoot) ? [absoluteRoot] : [];
  if (pendingDirectories.length === 0) return [];
  const files = [];
  while (pendingDirectories.length > 0) {
    const directory = pendingDirectories.pop();
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
      if (entry.isDirectory() && !["node_modules", ".next", "dist", "build", "coverage"].includes(entry.name)) {
        pendingDirectories.push(path.join(directory, entry.name));
      } else if (entry.isFile() && /\.tsx?$/iu.test(entry.name)) {
        files.push(path.relative(root, path.join(directory, entry.name)).replaceAll("\\", "/"));
      }
    }
  }
  return files.sort((left, right) => left.localeCompare(right, "en"));
}

function isTestFile(file) {
  return /(?:^|\/)(?:__tests__|tests)(?:\/|$)|\.(?:test|spec)\.[^.]+$/iu.test(file);
}

function collectSourceStrings(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const strings = [];
  const pendingNodes = [source];
  while (pendingNodes.length > 0) {
    const node = pendingNodes.pop();
    if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) strings.push(node.text);
    else if (ts.isJsxText(node)) strings.push(node.getText(source));
    const children = [];
    ts.forEachChild(node, (child) => { children.push(child); });
    for (let index = children.length - 1; index >= 0; index -= 1) pendingNodes.push(children[index]);
  }
  return strings;
}

function findFrenchGrammarFindings(strings, file, findings) {
  for (const item of strings) {
    for (const rule of FRENCH_GRAMMAR_RULES) {
      for (const match of item.text.matchAll(rule.pattern)) {
        findings.push({ file, rule: rule.id, key: item.key ?? null, phrase: match[0], excerpt: item.text.slice(0, 180), expected: rule.expected });
      }
    }
  }
}

export function analyzeI18nDrift(root = REPOSITORY_ROOT) {
  const resolvedRoot = path.resolve(root);
  const findings = [];
  const translations = {};
  let translationParseError = false;
  for (const [locale, file] of Object.entries(LOCALE_FILES)) {
    try { translations[locale] = JSON.parse(fs.readFileSync(path.join(resolvedRoot, file), "utf8")); }
    catch {
      translationParseError = true;
      findings.push({ rule: "LOCALE_JSON_UNAVAILABLE", file });
    }
  }
  const parityFindings = translations.fr && translations.en
    ? compareTranslationTrees(translations.fr, translations.en).map((finding) => ({ ...finding, file: `${LOCALE_FILES.fr} ↔ ${LOCALE_FILES.en}` }))
    : [];
  findings.push(...parityFindings);

  const grammarFindings = [];
  if (translations.fr) {
    findFrenchGrammarFindings(flattenStrings(translations.fr).map((entry) => ({ ...entry, key: entry.key })), LOCALE_FILES.fr, grammarFindings);
  }
  const uiFiles = listSourceFiles(resolvedRoot)
    .filter((file) => !isTestFile(file) && /^apps\/web\/src\/(?:components|app)\//u.test(file));
  for (const file of uiFiles) {
    const text = fs.readFileSync(path.join(resolvedRoot, file), "utf8");
    if (!FRENCH_GRAMMAR_RULES.some((rule) => new RegExp(rule.pattern.source, "iu").test(text))) continue;
    const strings = collectSourceStrings(file, text).map((entry) => ({ text: entry }));
    findFrenchGrammarFindings(strings, file, grammarFindings);
  }
  findings.push(...grammarFindings);
  findings.sort((left, right) => left.rule.localeCompare(right.rule, "en")
    || (left.file ?? "").localeCompare(right.file ?? "", "en")
    || (left.key ?? "").localeCompare(right.key ?? "", "en")
    || (left.excerpt ?? "").localeCompare(right.excerpt ?? "", "en"));
  const report = {
    schemaVersion: 1,
    status: translationParseError ? "not_measured" : (findings.length > 0 ? "informational_findings" : "pass"),
    parity: {
      frStringLeaves: translations.fr ? countTranslationLeaves(translations.fr) : null,
      enStringLeaves: translations.en ? countTranslationLeaves(translations.en) : null,
      findingCount: parityFindings.length,
      findings: parityFindings,
    },
    frenchGrammar: {
      scannedUiFiles: uiFiles.length,
      findingCount: grammarFindings.length,
      findings: grammarFindings,
      testsExcluded: true,
    },
  };
  report.findingCount = findings.length;
  report.findings = findings;
  return report;
}

const run = (argv = process.argv.slice(2)) => {
  try {
    const options = { strict: false, json: false };
    for (let index = 0; index < argv.length; index += 1) {
      const argument = argv[index];
      if (argument === "--strict") options.strict = true;
      else if (argument === "--json") options.json = true;
      else if (argument.startsWith("--json=")) options.json = argument.slice("--json=".length) || true;
      else throw new Error(`Unknown argument: ${argument}`);
    }
    const report = analyzeI18nDrift();
    const serializedReport = `${JSON.stringify(report, null, 2)}\n`;
    process.stderr.write(`I18N_DRIFT ${report.status.toUpperCase()} | FR=${report.parity.frStringLeaves ?? "unknown"} EN=${report.parity.enStringLeaves ?? "unknown"} | parity=${report.parity.findingCount} grammar=${report.frenchGrammar.findingCount}\n`);
    for (const finding of report.findings.slice(0, 20)) {
      process.stderr.write(`${finding.rule} ${finding.file}${finding.key ? ` ${finding.key}` : ""}${finding.excerpt ? `: ${finding.excerpt}` : ""}\n`);
    }
    if (report.findingCount > 20) process.stderr.write(`... ${report.findingCount - 20} finding(s) omitted; use --json for the complete report.\n`);
    if (options.json === true) process.stdout.write(serializedReport);
    else if (typeof options.json === "string") {
      const outputPath = path.resolve(REPOSITORY_ROOT, options.json);
      const outputDirectory = path.dirname(outputPath);
      fs.mkdirSync(outputDirectory, { recursive: true });
      fs.writeFileSync(outputPath, serializedReport, "utf8");
    }
    return options.strict && report.findingCount > 0 ? 1 : 0;
  } catch (error) {
    process.stderr.write(`I18N_DRIFT_FAILED: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = run();
