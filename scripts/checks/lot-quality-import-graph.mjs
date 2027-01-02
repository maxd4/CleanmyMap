import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { createRepositoryView } from "./repository-view.mjs";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";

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

function normalizedSelection(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function gitText(root, args, env = process.env) {
  const result = spawnSync(gitExecutable(), args, { cwd: root, encoding: "utf8", env: trustedCommandEnvironment(env),
    stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error(`git ${args[0]} failed: ${result.error?.message ?? result.stderr?.trim() ?? `exit ${result.status}`}`);
  }
  return result.stdout ?? "";
}

export function createIsolatedCandidateTree({ root = process.cwd(), baseRef, files = [] } = {}) {
  if (!baseRef) throw new Error("quality candidate tree requires a base ref.");
  const selected = [...new Set(files.map(normalizedSelection))].sort();
  if (process.env.GIT_INDEX_FILE) {
    const candidateRef = gitText(root, ["write-tree"]).trim();
    const changed = gitText(root, ["diff", "--name-only", "--no-renames", "-z", baseRef, candidateRef, "--"])
      .split("\0").filter(Boolean).map(normalizedSelection).sort();
    if (JSON.stringify(changed) === JSON.stringify(selected)) return { candidateRef, cleanup() {} };
  }

  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-lot-quality-candidate-"));
  const temporaryIndex = path.join(temporaryDirectory, "index");
  const isolatedEnv = { ...process.env, GIT_INDEX_FILE: temporaryIndex };
  try {
    gitText(root, ["read-tree", baseRef], isolatedEnv);
    const existing = [];
    const missing = [];
    for (const file of selected) {
      const absolute = path.join(root, ...file.split("/"));
      (fs.existsSync(absolute) && fs.statSync(absolute).isFile() ? existing : missing).push(file);
    }
    if (existing.length) gitText(root, ["add", "--force", "--", ...existing], isolatedEnv);
    for (const file of missing) gitText(root, ["update-index", "--force-remove", "--", file], isolatedEnv);
    const candidateRef = gitText(root, ["write-tree"], isolatedEnv).trim();
    return { candidateRef, cleanup: () => fs.rmSync(temporaryDirectory, { recursive: true, force: true }) };
  } catch (error) {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    throw error;
  }
}

function findGitRenames({ root = process.cwd(), baseRef, candidateRef, files = [] } = {}) {
  if (!baseRef || !candidateRef || files.length < 2) return [];
  const output = gitText(root, ["diff", "--find-renames=50%", "--name-status", "-z", baseRef, candidateRef, "--", ...files]);
  const tokens = output.split("\0").filter(Boolean);
  const renames = [];
  for (let index = 0; index < tokens.length;) {
    const status = tokens[index++];
    if (status.startsWith("R") || status.startsWith("C")) {
      const from = normalizedSelection(tokens[index++]);
      const to = normalizedSelection(tokens[index++]);
      if (status.startsWith("R") && files.includes(from) && files.includes(to)) {
        const diff = gitText(root, ["diff", "--no-ext-diff", "--unified=0", "--find-renames=50%", baseRef, candidateRef, "--", from, to]);
        renames.push({ from, to, diff });
      }
    } else index++;
  }
  return renames;
}

export function parseGitDiffLines(diffText) {
  const addedBlocks = [];
  const addedLines = [];
  const deletedLines = [];
  let added = [];
  let inHunk = false;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith("@@")) {
      if (added.length) addedBlocks.push(added);
      added = [];
      inHunk = true;
    } else if (line.startsWith("+") && inHunk) {
      added.push(line.slice(1));
      addedLines.push(line.slice(1));
    } else if (line.startsWith("-") && !line.startsWith("---") && inHunk) {
      deletedLines.push(line.slice(1));
    }
  }
  if (added.length) addedBlocks.push(added);
  return { addedBlocks, addedLines, deletedLines };
}

export function collectRenamedCandidateRecords({ root = process.cwd(), baseRef, candidateRef, files = [], beforeBlobs, afterBlobs,
  maxFileBytes, maxTotalBytes } = {}) {
  const renames = findGitRenames({ root, baseRef, candidateRef, files });
  const renamedPaths = new Set(renames.flatMap(({ from, to }) => [from, to]));
  let totalBytes = 0;
  const records = [];
  for (const { from, to, diff } of renames) {
    const beforeText = beforeBlobs.get(from) ?? "";
    const afterText = afterBlobs?.get(to) ?? "";
    const delta = parseGitDiffLines(diff);
    const sourceBytes = Buffer.byteLength(beforeText, "utf8") + Buffer.byteLength(afterText, "utf8");
    if (sourceBytes > maxFileBytes) throw new Error(`quality-gaming file exceeds ${maxFileBytes} bytes: ${to}`);
    totalBytes += sourceBytes;
    if (totalBytes > maxTotalBytes) throw new Error("quality-gaming diff exceeds its bounded text budget.");
    if (delta.addedLines.length || delta.deletedLines.length) {
      records.push({ path: to, status: "R", beforeText, afterText, sourceBytes, ...delta });
    }
  }
  return { records, renamedPaths, totalBytes };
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

function resolveImport(root, importer, specifier, view = null) {
  if (!specifier || specifier.startsWith("node:") || /^[a-z][a-z\d+.-]*:/i.test(specifier)) return null;
  const options = configOptions(root, importer);
  const inView = (absolute) => {
    const relative = path.relative(root, path.resolve(absolute));
    if (!within(root, path.resolve(absolute))) return null;
    return normalized(relative);
  };
  const host = view ? {
    ...ts.sys,
    fileExists(fileName) {
      const relative = inView(fileName);
      return relative === null ? ts.sys.fileExists(fileName) : view.isFile(relative);
    },
    readFile(fileName) {
      const relative = inView(fileName);
      if (relative === null) return ts.sys.readFile(fileName);
      return view.isFile(relative) ? view.readText(relative) : undefined;
    },
    directoryExists(directoryName) {
      const relative = inView(directoryName);
      return relative === null ? ts.sys.directoryExists?.(directoryName) ?? false : view.isDirectory(relative);
    },
    getDirectories(directoryName) {
      const relative = inView(directoryName);
      if (relative === null) return ts.sys.getDirectories?.(directoryName) ?? [];
      return view.listDirectories(relative).filter((directory) => path.dirname(directory) === relative).map((directory) => path.basename(directory));
    },
    realpath(fileName) {
      const relative = inView(fileName);
      return relative === null ? ts.sys.realpath?.(fileName) ?? fileName : path.resolve(root, relative);
    },
  } : ts.sys;
  const result = ts.resolveModuleName(specifier, importer, options, host).resolvedModule?.resolvedFileName;
  if (!result) return null;
  const absolute = path.resolve(result);
  const relative = within(root, absolute) ? normalized(path.relative(root, absolute)) : null;
  if (!relative || /(?:^|\/)node_modules(?:\/|$)/i.test(relative) || !(view ? view.isFile(relative) : fs.existsSync(absolute))) return null;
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

function isTypeOnlyImport(node) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const bindings = clause.namedBindings;
  return !clause.name && bindings && ts.isNamedImports(bindings)
    && bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly);
}

function isTypeOnlyExport(node) {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  return Boolean(clause && ts.isNamedExports(clause)
    && clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly));
}

function moduleSpecifiers(source) {
  const specs = [];
  const add = (specifier, kind = "module", runtime = true) => { if (specifier) specs.push({ specifier, kind, runtime }); };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier) {
      add(stringModule(node.moduleSpecifier), "declaration", !isTypeOnlyImport(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(stringModule(node.moduleSpecifier), "declaration", !isTypeOnlyExport(node));
    } else if (ts.isImportTypeNode(node)) {
      add(stringModule(node.argument.literal), "import-type", false);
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

function graphFromRoots({ root, roots, readText, view = null }) {
  const graph = new Map();
  const runtimeGraph = new Map();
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
    const runtimeTargets = new Set();
    for (const entry of moduleSpecifiers(source)) {
      const target = resolveImport(root, file, entry.specifier, view);
      if (!target) {
        if (isInternalSpecifier(root, file, entry.specifier)) unresolved.add(`${file}\0${entry.specifier}`);
        continue;
      }
      targets.add(target);
      if (entry.runtime) runtimeTargets.add(target);
      if (!visited.has(target)) queue.push(target);
    }
    graph.set(file, targets);
    runtimeGraph.set(file, runtimeTargets);
  }
  return { graph, runtimeGraph, unresolved: [...unresolved].sort() };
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

function shortestPath(from, target, graph) {
  const queue = [{ node: from, path: [from] }];
  const visited = new Set([from]);
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current.node === target) return current.path;
    for (const next of [...(graph.get(current.node) ?? [])].sort()) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push({ node: next, path: [...current.path, next] });
    }
  }
  return null;
}

function shortestCycleThrough(start, graph) {
  let best = null;
  for (const neighbor of [...(graph.get(start) ?? [])].sort()) {
    const returnPath = neighbor === start ? [start] : shortestPath(neighbor, start, graph);
    if (!returnPath) continue;
    const candidate = [start, ...returnPath];
    if (!best || candidate.length < best.length || (candidate.length === best.length && candidate.join("\0").localeCompare(best.join("\0")) < 0)) {
      best = candidate;
    }
  }
  return best;
}

export function detectNewImportCycles({ root = process.cwd(), files = [], baseRef = "HEAD", candidateRef = null, readCurrent = null } = {}) {
  const roots = files.filter((file) => CODE_FILE.test(file)).map((file) => path.resolve(root, file));
  if (!roots.length) return { status: "NOT_APPLICABLE", findings: [] };
  const isolated = candidateRef ? null : createIsolatedCandidateTree({ root, baseRef, files });
  const resolvedCandidateRef = candidateRef ?? isolated.candidateRef;
  try {
    const previousView = createRepositoryView({ root, ref: baseRef });
    const currentView = createRepositoryView({ root, ref: resolvedCandidateRef });
    const relative = (file) => path.relative(root, file).replaceAll("\\", "/");
    const previous = graphFromRoots({ root, roots, view: previousView,
      readText: (file) => previousView.isFile(relative(file)) ? previousView.readText(relative(file)) : null });
    const current = graphFromRoots({ root, roots, view: readCurrent ? null : currentView,
      readText: readCurrent ?? ((file) => currentView.isFile(relative(file)) ? currentView.readText(relative(file)) : null) });
  const cycleMeasurements = roots.map((rootFile) => ({
    file: relative(rootFile),
    status: current.runtimeGraph.has(rootFile) ? "MEASURED" : "NOT_MEASURED",
    cyclePath: current.runtimeGraph.has(rootFile) ? shortestCycleThrough(rootFile, current.runtimeGraph)?.map(relative) ?? null : null,
  }));
  const oldCycles = new Set(cycleComponents(previous.runtimeGraph));
  const findings = cycleComponents(current.runtimeGraph).filter((cycle) => !oldCycles.has(cycle)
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
  return { status: findings.length ? "FAIL" : "PASS", findings, cycleMeasurements,
    measuredFiles: [...new Set([...previous.graph.keys(), ...current.graph.keys()])].length };
  } finally {
    isolated?.cleanup();
  }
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
