import { execFileSync } from "node:child_process";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";

// HEAD identifies the committed tree. A dirty checkout cannot be reused as a
// commit attestation, even when its HEAD matches another report.
export function auditCandidate(root) {
  const git = (args) => execFileSync(gitExecutable(), args, {
    cwd: root, encoding: "utf8", env: { ...trustedCommandEnvironment(), GIT_OPTIONAL_LOCKS: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  try {
    return { sha: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]),
      worktree: git(["status", "--porcelain=v1", "--untracked-files=normal"]) ? "DIRTY" : "CLEAN" };
  } catch {
    return { sha: null, tree: null, worktree: "UNKNOWN" };
  }
}

export function auditMetadata({ command = null, candidate, requestedScope, analyzedScope,
  durationMs, executionStatus, policyStatus, completeness, provenance, findings = null,
  exclusions = [], limits = [] }) {
  return { schemaVersion: 1, command, candidate, requestedScope, analyzedScope, durationMs,
    executionStatus, policyStatus, completeness, provenance, findings, exclusions, limits };
}

export function auditContractHelp() {
  return [
    "--help / --list : discovery without executing an audit; --list --json for the catalog",
    "--scope, --files, --dir (repeatable), --changed, --base-ref : quality selectors, subject to producer capabilities",
    "--measure : run duplication measurement where the quality plan includes it",
    "--json : structured output; family results retain the native output",
    "--strict : reject incomplete quality results; family output without a verified contract remains incomplete",
    "Use --help on a family operation for its supported native arguments.",
  ].join("\n");
}
