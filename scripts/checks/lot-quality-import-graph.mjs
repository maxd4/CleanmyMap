import { gitExecutable } from "../ci/git-executable.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/i;
const SEARCH_GLOBS = ["*.js", "*.jsx", "*.mjs", "*.cjs", "*.ts", "*.tsx"];
const SKIP_PARTS = new Set(["node_modules", ".next", "coverage", "artifacts", "vendor", "dist", "build"]);
const NEXT_APP_PAGE_EXPORTS = new Set(["default", "dynamic", "dynamicParams", "fetchCache", "generateMetadata", "generateStaticParams", "generateViewport", "maxDuration", "metadata", "preferredRegion", "revalidate", "runtime", "viewport"]);
const CONFIG_OPTIONS = new Map();

function within(root, file) {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function normalized(file) {
  return path.normalize(file).replaceAll("\\", "/");
}

function isNextAppPage(file) {
  return /(?:^|\/)app\/(?:[^/]+\/)*page\.(?:[cm]?[jt]sx?)$/i.test(normalized(file));
}

function configOptions(root, importer) {
  const normalizedPath = normalized(path.relative(root, importer));
  const project = normalizedPath.startsWith("apps/web/") ? path.join(root, "apps/web/tsconfig.json")
    : normalizedPath.startsWith("apps/mobile/") ? path.join(root, "apps/mobile/tsconfig.json") : null;
  const cacheKey = project ?? `${root}|default`;
  if (CONFIG_OPTIONS.has(cacheKey)) return CONFIG_OPTIONS.get(cacheKey);
  if (!project || !fs.existsSync(project)) {
    const options = { allowJs: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      resolveJsonModule: true, target: ts.ScriptTarget.Latest };
    CONFIG_OPTIONS.set(cacheKey, options);
    return options;
  }
  const config = ts.readConfigFile(project, ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, " "));
  const options = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(project), {}, project).options;
  CONFIG_OPTIONS.set(cacheKey, options);
  return options;
}

function resolveImport(root, importer, specifier) {
  if (!specifier || specifier.startsWith("node:") || /^[a-z][a-z\d+.-]*:/i.test(specifier)) return null;
  const options = configOptions(root, importer);
  const result = ts.resolveModuleName(specifier, importer, options, ts.sys).resolvedModule?.resolvedFileName;
  if (!result) return null;
  const absolute = path.resolve(result);
  if (!within(root, absolute) || /[\\/]node_modules[\\/]/i.test(absolute) || !fs.existsSync(absolute)) return null;
  return absolute;
}

function isInternalSpecifier(root, importer, specifier) {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#")) return true;
  const paths = Object.keys(configOptions(root, importer).paths ?? {});
  return paths.some((pattern) => {
    const [prefix, suffix = ""] = pattern.split("*");
    return specifier.startsWith(prefix) && specifier.endsWith(suffix);
  });
}

function stringModule(node) {
  return node && ts.isStringLiteralLike(node) ? node.text : null;
}

function moduleSpecifiers(source) {
  const specs = [];
  const add = (specifier, kind = "module") => { if (specifier) specs.push({ specifier, kind }); };
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      add(stringModule(node.moduleSpecifier), "declaration");
    } else if (ts.isImportTypeNode(node)) {
      add(stringModule(node.argument.literal), "import-type");
    } else if (ts.isCallExpression(node) && node.arguments.length === 1) {
      const specifier = stringModule(node.arguments[0]);
      if (specifier && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) add(specifier, "dynamic");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return specs;
}

function sourceFile(file, text) {
  const extension = path.extname(file).toLowerCase();
  const kind = extension === ".tsx" || extension === ".jsx" ? ts.ScriptKind.TSX
    : extension === ".ts" || extension === ".mts" || extension === ".cts" ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

function readBase(root, ref, file) {
  const result = spawnSync(gitExecutable(), ["show", `${ref}:${file}`], { cwd: root, encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  return result.status === 0 ? result.stdout : null;
}

function graphFromRoots({ root, roots, readText }) {
  const graph = new Map();
  const unresolved = new Set();
  const visited = new Set();
  const queue = [...roots].sort();
  while (queue.length) {
    const file = queue.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    if (visited.size > 4000) throw new Error("targeted import graph exceeds 4000 reachable files");
    const text = readText(file);
    if (text === null) continue;
    const source = sourceFile(file, text);
    const targets = new Set();
    for (const entry of moduleSpecifiers(source)) {
      const target = resolveImport(root, file, entry.specifier);
      if (!target) {
        if (isInternalSpecifier(root, file, entry.specifier)) unresolved.add(`${file}\0${entry.specifier}`);
        continue;
      }
      targets.add(target);
      if (!visited.has(target)) queue.push(target);
    }
    graph.set(file, targets);
  }
  return { graph, unresolved: [...unresolved].sort() };
}

function cycleComponents(graph) {
  let nextIndex = 0;
  const indexes = new Map();
  const lowLinks = new Map();
  const stack = [];
  const onStack = new Set();
  const cycles = [];
  const visit = (node) => {
    indexes.set(node, nextIndex);
    lowLinks.set(node, nextIndex++);
    stack.push(node);
    onStack.add(node);
    for (const target of graph.get(node) ?? []) {
      if (!graph.has(target)) continue;
      if (!indexes.has(target)) {
        visit(target);
        lowLinks.set(node, Math.min(lowLinks.get(node), lowLinks.get(target)));
      } else if (onStack.has(target)) lowLinks.set(node, Math.min(lowLinks.get(node), indexes.get(target)));
    }
    if (lowLinks.get(node) !== indexes.get(node)) return;
    const component = [];
    let member;
    do {
      member = stack.pop();
      onStack.delete(member);
      component.push(member);
    } while (member !== node);
    if (component.length > 1 || graph.get(node)?.has(node)) cycles.push(component.sort());
  };
  for (const node of graph.keys()) if (!indexes.has(node)) visit(node);
  return cycles.map((cycle) => cycle.join(" -> ")).sort();
}

export function detectNewImportCycles({ root = process.cwd(), files = [], baseRef = "HEAD", readCurrent = (file) => {
  const absolute = path.resolve(root, file);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : null;
} } = {}) {
  const roots = files.filter((file) => CODE_FILE.test(file)).map((file) => path.resolve(root, file));
  if (!roots.length) return { status: "NOT_APPLICABLE", findings: [] };
  const previous = graphFromRoots({ root, roots, readText: (file) => readBase(root, baseRef, path.relative(root, file).replaceAll("\\", "/")) });
  const current = graphFromRoots({ root, roots, readText: (file) => readCurrent(path.relative(root, file).replaceAll("\\", "/")) });
  const oldCycles = new Set(cycleComponents(previous.graph));
  const findings = cycleComponents(current.graph).filter((cycle) => !oldCycles.has(cycle)
    && roots.some((rootFile) => cycle.includes(rootFile))).map((cycle) => ({
    family: "cycles", file: files.find((file) => cycle.includes(path.resolve(root, file))) ?? files[0],
    value: cycle, threshold: "no new import cycle", reason: `new cycle: ${cycle}`,
  }));
  const previousUnresolved = new Set(previous.unresolved);
  for (const entry of current.unresolved) if (!previousUnresolved.has(entry)) {
    const [file, specifier] = entry.split("\0");
    findings.push({ family: "cycles", file: path.relative(root, file).replaceAll("\\", "/"), value: specifier,
      threshold: "resolved internal import", reason: `new unresolved internal import '${specifier}' prevents a complete cycle check` });
  }
  return { status: findings.length ? "FAIL" : "PASS", findings,
    measuredFiles: [...new Set([...previous.graph.keys(), ...current.graph.keys()])].length };
}

function bindingNames(name, result = []) {
  if (ts.isIdentifier(name)) result.push(name.text);
  else for (const element of name.elements ?? []) if (element && !ts.isOmittedExpression(element)) bindingNames(element.name, result);
  return result;
}

function isExported(node) {
  return (node.modifiers ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

function addNamedDeclarationExports(statement, exports) {
  const isDefaultExport = (statement.modifiers ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  if (!isExported(statement) || isDefaultExport || !statement.name) return;
  exports.add(statement.name.text);
}

function addStatementExports(statement, exports) {
  if (ts.isExportDeclaration(statement)) {
    if (!statement.exportClause) return true;
    if (ts.isNamedExports(statement.exportClause)) {
      for (const item of statement.exportClause.elements) exports.add(item.name.text);
    }
    return false;
  }
  if (ts.isVariableStatement(statement) && isExported(statement)) {
    for (const declaration of statement.declarationList.declarations) {
      for (const name of bindingNames(declaration.name)) exports.add(name);
    }
    return false;
  }
  if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement)
    || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) addNamedDeclarationExports(statement, exports);
  return false;
}

function declaredExports(text, file) {
  const source = sourceFile(file, text);
  const exports = new Set();
  let wholeFacade = false;
  for (const statement of source.statements) wholeFacade = addStatementExports(statement, exports) || wholeFacade;
  return { exports, wholeFacade };
}

function importsTargetExport(source, importer, target, names, root) {
  let used = false;
  const declarationUsesTargetExport = (node) => {
    if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || !node.moduleSpecifier) return false;
    if (resolveImport(root, importer, stringModule(node.moduleSpecifier)) !== target) return false;
    if (ts.isExportDeclaration(node) && !node.exportClause) return true;
    const clause = ts.isImportDeclaration(node) ? node.importClause : null;
    if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
      const alias = clause.namedBindings.name.text;
      return [...names].some((name) => new RegExp(`\\b${alias}\\s*\\.\\s*${name}\\b`).test(source.text));
    }
    const elements = ts.isImportDeclaration(node)
      ? clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : []
      : ts.isNamedExports(node.exportClause) ? node.exportClause.elements : [];
    return elements.some((item) => names.has((item.propertyName ?? item.name).text));
  };
  const dynamicUsesTarget = (node) => {
    if (ts.isImportTypeNode(node)) return resolveImport(root, importer, stringModule(node.argument.literal)) === target;
    if (!ts.isCallExpression(node) || node.arguments.length !== 1 || !stringModule(node.arguments[0])) return false;
    const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword
      || ts.isIdentifier(node.expression) && node.expression.text === "require";
    return dynamic && resolveImport(root, importer, stringModule(node.arguments[0])) === target;
  };
  const visit = (node) => {
    if (used) return;
    if (declarationUsesTargetExport(node) || dynamicUsesTarget(node)) used = true;
    if (!used) ts.forEachChild(node, visit);
  };
  visit(source);
  return used;
}

export function searchSourceFilesByName(root, names) {
  const result = spawnSync(gitExecutable(), ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, shell: false, windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`repository source listing failed: ${result.error?.message ?? String(result.stderr ?? "git ls-files failed").trim()}`);
  }
  const candidates = String(result.stdout ?? "").split("\0").filter((file) => CODE_FILE.test(file)
    && !file.split(/[\\/]/).some((part) => SKIP_PARTS.has(part)));
  return candidates.filter((file) => {
    try { return fs.statSync(path.resolve(root, file)).isFile(); }
    catch { return false; }
  }).filter((file) => {
    const text = fs.readFileSync(path.resolve(root, file), "utf8");
    return names.some((name) => text.includes(name));
  });
}

function searchHits(root, names) {
  const rg = process.platform === "win32" ? "rg.exe" : "rg";
  const args = ["--files-with-matches", "--word-regexp", "--fixed-strings", "--hidden", "--glob", "!.git/**"];
  for (const part of SKIP_PARTS) args.push("--glob", `!**/${part}/**`);
  for (const glob of SEARCH_GLOBS) args.push("--glob", glob);
  for (const name of names) args.push("--regexp", name);
  args.push(".");
  const result = spawnSync(rg, args, { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, shell: false, windowsHide: true });
  if (result.error?.code === "ENOENT") return searchSourceFilesByName(root, names);
  if (result.error) throw new Error(`ripgrep unavailable: ${result.error.message}`);
  if (result.status > 1) throw new Error(`ripgrep failed: ${(result.stderr ?? "").trim()}`);
  return String(result.stdout ?? "").split(/\r?\n/).map((file) => file.replace(/^\.\//, "").replaceAll("\\", "/")).filter(Boolean);
}

export function detectNewDeadExports({ root = process.cwd(), files = [], baseRef = "HEAD", readCurrent = (file) => {
  const absolute = path.resolve(root, file);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : null;
}, searchRunner = searchHits } = {}) {
  const additions = [];
  for (const file of files.filter((entry) => CODE_FILE.test(entry) && !/\.test\.[cm]?[jt]sx?$|\.spec\.[cm]?[jt]sx?$/i.test(entry))) {
    const beforeText = readBase(root, baseRef, file);
    const afterText = readCurrent(file);
    if (afterText === null) continue;
    const before = beforeText === null ? { exports: new Set(), wholeFacade: false } : declaredExports(beforeText, file);
    const after = declaredExports(afterText, file);
    if (after.wholeFacade) continue;
    for (const name of after.exports) if (!before.exports.has(name)) additions.push({ file, name });
  }
  if (!additions.length) return { status: "NOT_APPLICABLE", findings: [], additions: [] };
  const hits = searchRunner(root, additions.map((entry) => entry.name));
  const sourceByFile = new Map();
  for (const file of hits) {
    const absolute = path.resolve(root, file);
    try { sourceByFile.set(absolute, sourceFile(absolute, fs.readFileSync(absolute, "utf8"))); } catch { /* unreadable candidates are not evidence of use */ }
  }
  const findings = additions.filter(({ file, name }) => {
    if (isNextAppPage(file) && NEXT_APP_PAGE_EXPORTS.has(name)) return false;
    const target = path.resolve(root, file);
    return ![...sourceByFile].some(([importer, source]) => importer !== target
      && importsTargetExport(source, importer, target, new Set([name]), root));
  }).map(({ file, name }) => ({ family: "dead-code-delta", file, value: name, threshold: "new export has a repository consumer",
    reason: `new export '${name}' has no import, re-export, require, or dynamic-import consumer` }));
  return { status: findings.length ? "FAIL" : "PASS", findings, additions };
}
