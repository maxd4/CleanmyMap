import { classifyRepositoryFile } from "../checks/quality-scope.mjs";
import { isTopHeavyMeasuredPath } from "../checks/top-heavy-measurement.mjs";
import { isUiSourcePath } from "./ui-density.mjs";
import { isCanonicalSourcePath } from "../checks/check-maintainability.mjs";
import { isScannable } from "../checks/check-type-safety.mjs";
import { WEB_INSTRUMENTATION_FILES } from "../checks/quality-workspace-paths.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { workspaceLintPath } from "../checks/check-workspace-lint.mjs";

function runtimeForFile(file) {
  const runtime = classifyRepositoryFile(file).runtime;
  return runtime === "postgresql" ? "sql" : runtime;
}

export function matchesQualityTargets(file, targets) {
  const code = /\.(?:[cm]?[jt]sx?|py|sql)$/i.test(file);
  const test = classifyRepositoryFile(file).nature === "test";
  const runtime = runtimeForFile(file);
  const applicationSource = file.startsWith("apps/web/src/") || file.startsWith("apps/mobile/");
  return targets.some((target) => {
    if (target === "any") return true;
    if (target === "code") return code;
    if (target === "coverage-source") return ["web", "mobile", "node", "python"].includes(runtime)
      && isInstrumentableCoveragePath(file, { scope: runtime });
    if (target === "module-source") return code && ["web", "mobile", "node", "python"].includes(runtime);
    if (target === "test") return test && /(?:\.[cm]?[jt]sx?|\.py)$/i.test(file);
    if (target === "typescript") return /\.(?:ts|tsx|mts|cts)$/i.test(file);
    if (target === "application-code") return applicationSource && /\.(?:[cm]?[jt]sx?)$/i.test(file);
    if (target === "application-typescript") return applicationSource && /\.(?:ts|tsx)$/.test(file);
    if (target === "application-typed") return (applicationSource || WEB_INSTRUMENTATION_FILES.includes(file)) && isScannable(file);
    if (target === "workspace-lint") return workspaceLintPath(file) !== null;
    if (target === "maintainability") return isCanonicalSourcePath(file)
      && (applicationSource || (runtime === "node" && file.startsWith("scripts/")));
    if (target === "ui") return applicationSource && isUiSourcePath(file);
    if (target === "documentation") return /\.(?:md|mdx)$/i.test(file);
    if (target === "configuration") return /(?:\.json|\.ya?ml|\.toml)$/i.test(file);
    if (target === "top-heavy-source") return isTopHeavyMeasuredPath(file);
    return false;
  });
}
