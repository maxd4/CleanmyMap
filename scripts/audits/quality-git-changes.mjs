import { execFileSync } from "node:child_process";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";

// Git's NUL format preserves spaces, tabs and quoted path names. A rename has
// two paths; only its destination exists in the candidate's live corpus.
export function parseQualityNameStatus(output) {
  const fields = output.split("\0");
  const changes = [];
  for (let index = 0; index < fields.length && fields[index];) {
    const status = fields[index++];
    const kind = status[0];
    const first = fields[index++];
    if (!/^[ACDMRTUXB]/.test(status) || !first) throw new Error("INVALID_GIT_CHANGE_RECORD");
    if (kind === "R" || kind === "C") {
      const destination = fields[index++];
      if (!destination) throw new Error("INVALID_GIT_CHANGE_RECORD");
      changes.push({ kind: kind === "R" ? "RENAMED" : "COPIED", from: first, file: destination });
    } else {
      const kinds = { A: "ADDED", D: "DELETED", M: "MODIFIED", T: "TYPE_CHANGED", U: "UNMERGED", X: "UNKNOWN", B: "BROKEN" };
      changes.push({ kind: kinds[kind], file: first });
    }
  }
  return changes;
}

export function readQualityGitChanges(root, baseSha) {
  const git = (args) => execFileSync(gitExecutable(), args, {
    cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: trustedCommandEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const changes = parseQualityNameStatus(git(["diff", "--name-status", "-z", "--find-renames", baseSha, "--"]));
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
  const conflicts = new Set(git(["ls-files", "--unmerged", "-z"]).split("\0").filter(Boolean)
    .map((entry) => entry.slice(entry.indexOf("\t") + 1)));
  return [...changes.filter(({ file }) => !conflicts.has(file)),
    ...[...conflicts].map((file) => ({ kind: "UNMERGED", file })),
    ...untracked.map((file) => ({ kind: "UNTRACKED", file }))]
    .sort((a, b) => a.file.localeCompare(b.file, "en"));
}
