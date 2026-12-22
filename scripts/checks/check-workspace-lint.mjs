import path from "node:path";
import { ESLint } from "eslint";
import { WEB_INSTRUMENTATION_FILES } from "./quality-workspace-paths.mjs";

export function workspaceLintPath(file) {
  if (/^apps\/web\/src\/.+\.[cm]?[jt]sx?$/.test(file) || WEB_INSTRUMENTATION_FILES.includes(file)) return "web";
  if (/^apps\/mobile\/.+\.[cm]?[jt]sx?$/.test(file)) return "mobile";
  return null;
}

// Match the workspace lint commands, including their zero-warning policy.
export async function runWorkspaceLint({ root = process.cwd(), scope = "all", files = null, eslintFactory = (options) => new ESLint(options) } = {}) {
  const findings = [];
  const measuredFiles = [];
  const excludedFiles = [];
  for (const workspace of ["web", "mobile"].filter((name) => scope === "all" || scope === name)) {
    const cwd = path.join(root, "apps", workspace);
    const eslint = eslintFactory({ cwd, ...(workspace === "mobile" ? { overrideConfigFile: path.join(cwd, "eslint.config.mjs") } : {}) });
    const selected = files?.filter((file) => workspaceLintPath(file) === workspace);
    const inputs = [];
    for (const file of selected ?? []) {
      const relative = path.relative(cwd, path.join(root, file));
      if (await eslint.isPathIgnored(relative)) excludedFiles.push({ file, reason: "ESLINT_IGNORED" });
      else inputs.push(relative);
    }
    if (selected && !inputs.length) continue;
    const results = await eslint.lintFiles(selected ? inputs : workspace === "web"
      ? ["src", ...WEB_INSTRUMENTATION_FILES.map((file) => file.slice("apps/web/".length))] : ["."]);
    for (const result of results) {
      const file = path.relative(root, result.filePath).replaceAll("\\", "/");
      measuredFiles.push(file);
      for (const message of result.messages) findings.push({ file, ruleId: message.ruleId ?? "ESLINT_PARSER",
        line: message.line ?? null, column: message.column ?? null, message: message.message,
        severity: message.severity === 2 ? "error" : "warning", workspace });
    }
  }
  return { status: findings.length ? "FAIL" : "PASS", measurementStatus: excludedFiles.length ? "PARTIAL" : "MEASURED",
    readProvenance: "WORKTREE_LIVE", findings, measuredFiles, excludedFiles };
}
