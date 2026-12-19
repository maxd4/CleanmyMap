import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { CANONICAL_PROOF_INPUTS, sqlProofDependencyEvidence } from "./supabase-sql-proof-lifecycle.mjs";

export function sqlProofInputsDigest(sha, targets, {
  dependencies = sqlProofDependencyEvidence,
  listTree = (candidate, paths) => execFileSync("git", ["ls-tree", "-r", "--full-tree", candidate, "--", ...paths], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  }),
} = {}) {
  if (!/^[a-f0-9]{40}$/.test(sha ?? "") || !Array.isArray(targets) || !targets.length
    || targets.some((target) => typeof target !== "string" || !/^[a-zA-Z0-9_./-]+$/.test(target)
      || target.startsWith("/") || target.split("/").includes(".."))) throw new Error("SQL_PROOF_INPUTS_UNAVAILABLE");
  const roots = [...CANONICAL_PROOF_INPUTS, ...targets];
  const paths = [...new Set(["apps/web/supabase/migrations", ...roots, ...dependencies(roots).map((entry) => entry.path)])].sort();
  const tree = listTree(sha, paths);
  const present = new Set(tree.split("\n").filter(Boolean).map((line) => line.split("\t")[1]));
  if (roots.some((file) => !present.has(file))) throw new Error("SQL_PROOF_INPUTS_UNAVAILABLE");
  return createHash("sha256").update(tree).digest("hex");
}

export function sqlProofObligationKey({ targets, mode = "complete-proof", validationMode = "DEVELOPMENT", inputsDigest }) {
  if (!Array.isArray(targets) || !targets.length || targets.some((target) => typeof target !== "string" || !target.trim())
    || !/^[a-f0-9]{64}$/.test(inputsDigest ?? "")) throw new Error("SQL_PROOF_INPUTS_UNAVAILABLE");
  const obligation = [mode, validationMode, inputsDigest, [...new Set(targets.map((target) => target.trim()))].sort()];
  return createHash("sha256").update(JSON.stringify(obligation)).digest("hex");
}

export function sqlProofKeyFromTitle(title) {
  return /^SQL proof \[([a-f0-9]{64})\]$/.exec(String(title ?? ""))?.[1] ?? null;
}

export function sqlProofKeyFromLog(log) {
  return /SQL_PROOF_OBLIGATION: ([a-f0-9]{64})/.exec(String(log ?? ""))?.[1] ?? null;
}
