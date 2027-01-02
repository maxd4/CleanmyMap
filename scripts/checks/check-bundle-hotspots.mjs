#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SCRIPT_PATH = path.resolve(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../..");
const WEB_SOURCE = "apps/web/src";
const DEFAULT_JSON_THRESHOLD_KB = 64;

function normalized(file) {
  return String(file).replaceAll("\\", "/");
}

function compare(left, right) {
  return left.localeCompare(right, "en");
}

function listSourceFiles(root) {
  const absoluteRoot = path.join(root, WEB_SOURCE);
  if (!fs.existsSync(absoluteRoot)) return [];
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name))) {
      if (entry.isDirectory() && !["node_modules", ".next", "dist", "build", "coverage"].includes(entry.name)) {
        visit(path.join(directory, entry.name));
      } else if (entry.isFile() && /\.tsx?$/iu.test(entry.name)) {
        files.push(normalized(path.relative(root, path.join(directory, entry.name))));
      }
    }
  };
  visit(absoluteRoot);
  return files;
}

function hasUseClientDirective(source) {
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === "use client") return true;
  }
  return false;
}

function importedModules(source) {
  const modules = [];
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const namespaceImport = ts.isImportDeclaration(node)
        && Boolean(node.importClause?.name || (node.importClause?.namedBindings && ts.isNamespaceImport(node.importClause.namedBindings)));
      modules.push({ specifier: node.moduleSpecifier.text, namespaceImport, node });
    }
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const isDynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
      if ((isDynamic || isRequire) && ts.isStringLiteralLike(node.arguments[0])) {
        modules.push({ specifier: node.arguments[0].text, namespaceImport: false, node });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return modules;
}

function resolveJsonImport(root, sourceFile, specifier) {
  if (!specifier.toLowerCase().endsWith(".json")) return null;
  if (specifier.startsWith("@/")) return path.resolve(root, WEB_SOURCE, specifier.slice(2));
  if (specifier.startsWith("~/")) return path.resolve(root, WEB_SOURCE, specifier.slice(2));
  if (specifier.startsWith(".")) return path.resolve(root, path.dirname(sourceFile), specifier);
  return path.resolve(root, specifier);
}

function addFinding(findings, sourceFile, rule, severity, specifier, message) {
  findings.push({ file: sourceFile, rule, severity, specifier, message });
}

export function analyzeBundleHotspots(root = REPOSITORY_ROOT, { jsonThresholdKb = DEFAULT_JSON_THRESHOLD_KB } = {}) {
  const findings = [];
  const clientFiles = [];
  let scannedFiles = 0;
  for (const file of listSourceFiles(path.resolve(root))) {
    const absolute = path.join(root, ...file.split("/"));
    const content = fs.readFileSync(absolute, "utf8");
    if (!content.includes("\"use client\"") && !content.includes("'use client'")) continue;
    const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    if (!hasUseClientDirective(source)) continue;
    scannedFiles += 1;
    clientFiles.push(file);
    for (const imported of importedModules(source)) {
      const { specifier } = imported;
      if (specifier.startsWith("node:")) addFinding(findings, file, "NODE_BUILTIN_IN_CLIENT", "high", specifier, "Un module Node natif ne doit pas entrer dans un module client.");
      if (specifier === "server-only") addFinding(findings, file, "SERVER_ONLY_IN_CLIENT", "high", specifier, "Retirer la dépendance explicitement réservée au serveur.");
      if (/(?:^|\/)lib\/supabase\/server(?:\.[^/]*)?$/iu.test(specifier)) {
        addFinding(findings, file, "SUPABASE_SERVER_IN_CLIENT", "high", specifier, "Ne pas importer le client Supabase serveur depuis un module client.");
      }
      if (specifier === "zod" && imported.namespaceImport) {
        addFinding(findings, file, "ZOD_NAMESPACE_IMPORT", "medium", specifier, "Vérifier que l’import namespace complet de Zod est nécessaire et tree-shaké.");
      }
      const jsonPath = resolveJsonImport(root, file, specifier);
      if (jsonPath && fs.existsSync(jsonPath)) {
        const bytes = fs.statSync(jsonPath).size;
        const thresholdBytes = jsonThresholdKb * 1024;
        if (bytes > thresholdBytes) {
          addFinding(findings, file, "LARGE_JSON_IN_CLIENT", "medium", specifier,
            `JSON de ${(bytes / 1024).toFixed(1)} KiB au-dessus du seuil ${jsonThresholdKb} KiB.`);
        }
      }
    }
  }
  findings.sort((left, right) => compare(left.file, right.file) || compare(left.rule, right.rule) || compare(left.specifier, right.specifier));
  return {
    schemaVersion: 1,
    status: findings.length === 0 ? "pass" : "informational_findings",
    jsonThresholdKb,
    scannedFiles,
    clientFiles: clientFiles.sort(compare),
    findingCount: findings.length,
    findings,
  };
}

function parseArguments(argv) {
  const options = { strict: false, json: false, jsonThresholdKb: DEFAULT_JSON_THRESHOLD_KB };
  for (const argument of argv) {
    if (argument === "--strict") options.strict = true;
    else if (argument === "--json") options.json = true;
    else if (argument.startsWith("--json=")) options.json = argument.slice("--json=".length) || true;
    else if (argument.startsWith("--json-threshold-kb=")) {
      options.jsonThresholdKb = Number(argument.slice("--json-threshold-kb=".length));
      if (!Number.isFinite(options.jsonThresholdKb) || options.jsonThresholdKb < 0) throw new Error("--json-threshold-kb must be a non-negative number");
    } else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

function run(argv = process.argv.slice(2)) {
  try {
    const options = parseArguments(argv);
    const report = analyzeBundleHotspots(REPOSITORY_ROOT, { jsonThresholdKb: options.jsonThresholdKb });
    process.stderr.write(`BUNDLE_HOTSPOTS ${report.status.toUpperCase()} | clientFiles=${report.scannedFiles} | findings=${report.findingCount} | jsonThreshold=${report.jsonThresholdKb}KiB\n`);
    for (const finding of report.findings.slice(0, 20)) {
      process.stderr.write(`${finding.rule} ${finding.file} <- ${finding.specifier}\n`);
    }
    if (report.findingCount > 20) process.stderr.write(`... ${report.findingCount - 20} finding(s) omitted; use --json for the complete report.\n`);
    if (options.json === true) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else if (typeof options.json === "string") {
      const destination = path.resolve(REPOSITORY_ROOT, options.json);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }
    return options.strict && report.findingCount > 0 ? 1 : 0;
  } catch (error) {
    process.stderr.write(`BUNDLE_HOTSPOTS_FAILED: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH
  && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run();
}
