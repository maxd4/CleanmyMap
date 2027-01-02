import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

import { analyzeTypeSafetySources } from "./check-type-safety.mjs";
import { createRepositoryView } from "./repository-view.mjs";

const TYPE_SCRIPT = /\.(?:ts|tsx|mts|cts)$/i;

function normalizedFiles(files) {
  return [...new Set(files.map((file) => String(file).replaceAll("\\", "/").replace(/^\.\//, "")))]
    .filter((file) => TYPE_SCRIPT.test(file)
      && (file.startsWith("apps/web/") || file.startsWith("apps/mobile/")
        || file === "apps/web/instrumentation.ts" || file === "apps/web/instrumentation-client.ts"))
    .sort();
}

function workspaceFor(file) {
  return file.startsWith("apps/mobile/") ? "mobile" : "web";
}

function sourceEntry(root, file, source) {
  return { path: file, absolutePath: path.join(root, ...file.split("/")), workspace: workspaceFor(file), tracked: true, source };
}

function collectSnapshotSources({ root, files, readText }) {
  const entries = [];
  for (const file of files) {
    const source = readText(file);
    if (source !== null) entries.push(sourceEntry(root, file, source));
  }
  return entries;
}

function countUnsafeSyntax(source) {
  const counts = { any: 0, doubleAssertion: 0, nonNull: 0 };
  const file = ts.createSourceFile("selected.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node) => {
    if (ts.isKeywordTypeNode(node) && node.kind === ts.SyntaxKind.AnyKeyword) counts.any += 1;
    if (ts.isAsExpression(node) && ts.isAsExpression(node.expression)
      && node.expression.type.kind === ts.SyntaxKind.UnknownKeyword) counts.doubleAssertion += 1;
    if (ts.isNonNullExpression(node)) counts.nonNull += 1;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return counts;
}

function typeSafetyMeasurements(files, beforeEntries, afterEntries) {
  const before = new Map(beforeEntries.map((entry) => [entry.path, entry.source]));
  const after = new Map(afterEntries.map((entry) => [entry.path, entry.source]));
  return files.map((file) => {
    if (!after.has(file)) return { file, status: "NOT_MEASURED", current: null, baseline: null, delta: null };
    const current = countUnsafeSyntax(after.get(file));
    const baseline = before.has(file) ? countUnsafeSyntax(before.get(file)) : { any: 0, doubleAssertion: 0, nonNull: 0 };
    return { file, status: "MEASURED", current, baseline,
      delta: Object.fromEntries(Object.keys(current).map((key) => [key, current[key] - baseline[key]])) };
  });
}

function findingsByFile(report) {
  const counts = new Map();
  for (const finding of report.findings ?? []) {
    if (finding.family !== "TYPE_SAFETY") continue;
    counts.set(finding.file, (counts.get(finding.file) ?? 0) + 1);
  }
  return counts;
}

function measurementFindings(report, entries) {
  const measured = new Set(report.summary?.measuredFilePaths ?? []);
  const diagnostics = new Map((report.diagnostics ?? []).map((item) => [item.file, item.message]));
  return entries
    .filter((entry) => !measured.has(entry.path))
    .map((entry) => ({
      family: "type-safety-delta",
      file: entry.path,
      line: null,
      metric: "measurement",
      value: report.summary?.filesFailed ?? "not measured",
      threshold: "typed analysis required",
      reason: diagnostics.get(entry.path) ?? "ensure the selected file receives typed ESLint analysis",
    }));
}

function regressionFindings(before, after) {
  const beforeCounts = findingsByFile(before);
  const afterCounts = findingsByFile(after);
  const afterByFile = new Map();
  for (const finding of after.findings ?? []) {
    if (finding.family !== "TYPE_SAFETY") continue;
    const entries = afterByFile.get(finding.file) ?? [];
    entries.push(finding);
    afterByFile.set(finding.file, entries);
  }
  const paths = [...new Set([...beforeCounts.keys(), ...afterCounts.keys()])].sort();
  return paths.flatMap((file) => {
    const delta = (afterCounts.get(file) ?? 0) - (beforeCounts.get(file) ?? 0);
    if (delta <= 0) return [];
    const findings = afterByFile.get(file) ?? [];
    const line = findings.map((finding) => finding.line).filter(Number.isInteger).sort((a, b) => a - b)[0] ?? null;
    const rules = [...new Set(findings.map((finding) => finding.ruleId).filter(Boolean))].sort().join(", ");
    return [{
      family: "type-safety-delta",
      file,
      line,
      metric: rules || "TYPE_SAFETY findings",
      value: `+${delta} finding(s)`,
      threshold: "no increase versus baseRef",
      reason: "use an explicit type or runtime guard to remove the new unsafe operation",
    }];
  });
}

export async function runTypeSafetyDelta({
  root = process.cwd(),
  files = [],
  baseRef,
  analyze = analyzeTypeSafetySources,
  readCurrent = (file) => {
    const absolute = path.join(root, ...file.split("/"));
    return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : null;
  },
  createBaseView = createRepositoryView,
} = {}) {
  const selectedFiles = normalizedFiles(files);
  if (selectedFiles.length === 0) return { status: "PASS", findings: [], files: [], measurements: [] };
  if (!baseRef) throw new Error("LOT_TYPE_SAFETY_BASE_REQUIRED: pass the resolved baseRef.");
  const baseView = createBaseView({ root, ref: baseRef });
  const beforeEntries = collectSnapshotSources({ root, files: selectedFiles, readText: (file) => baseView.isFile(file) ? baseView.readText(file) : null });
  const afterEntries = collectSnapshotSources({ root, files: selectedFiles, readText: readCurrent });
  const measurements = typeSafetyMeasurements(selectedFiles, beforeEntries, afterEntries);
  const beforeByFile = new Map(beforeEntries.map((entry) => [entry.path, entry]));
  const changedAfterEntries = afterEntries.filter((entry) => beforeByFile.get(entry.path)?.source !== entry.source);
  const emptyReport = () => ({ findings: [], diagnostics: [], summary: { filesMeasured: 0, measuredFilePaths: [] } });
  const after = changedAfterEntries.length
    ? await analyze({ root, files: changedAfterEntries, scope: "all" })
    : emptyReport();
  const afterFilesWithFindings = findingsByFile(after);
  const relevantBeforeEntries = beforeEntries.filter((entry) => afterFilesWithFindings.has(entry.path));
  const before = relevantBeforeEntries.length
    ? await analyze({ root, files: relevantBeforeEntries, scope: "all" })
    : emptyReport();
  const findings = [
    ...measurementFindings(before, relevantBeforeEntries),
    ...measurementFindings(after, changedAfterEntries),
    ...regressionFindings(before, after),
  ];
  return { status: findings.length ? "FAIL" : "PASS", findings, files: selectedFiles, measurements,
    beforeFindings: before.findings?.length ?? 0, afterFindings: after.findings?.length ?? 0 };
}
