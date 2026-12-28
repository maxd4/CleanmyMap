import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gitExecutable } from "../ci/git-executable.mjs";

const BASELINES = Object.freeze({
  "scripts/checks/complexity-baseline.json": {
    rows: (value) => value.entries,
    key: (row) => [row.metric, row.path, row.functionIdentity].join("\0"),
    ceilings: ["ceiling"],
  },
  "scripts/checks/heavy-files-baseline.json": {
    rows: (value) => [...value.allowed.map((row) => ({ ...row, lane: "allowed" })),
      ...value.review.map((row) => ({ ...row, lane: "review" }))],
    key: (row) => [row.lane, row.path].join("\0"),
    ceilings: ["maxLines", "maxBytes"],
  },
});

function baselineRows(text, contract) {
  const parsed = JSON.parse(text);
  const rows = contract.rows(parsed);
  if (!Array.isArray(rows)) throw new Error("baseline rows are malformed");
  return rows;
}

function indexRows(rows, key) {
  const indexed = new Map();
  for (const row of rows) {
    const identity = key(row);
    if (typeof identity !== "string" || indexed.has(identity)) {
      throw new Error("baseline contains a duplicate or invalid entry identity");
    }
    indexed.set(identity, row);
  }
  return indexed;
}

export function compareBaselineTightening(file, beforeText, afterText) {
  const contract = BASELINES[file];
  if (!contract) return { status: "NOT_APPLICABLE", added: [], raised: [], lowered: [], removed: [] };
  try {
    if (typeof beforeText !== "string" || typeof afterText !== "string") throw new Error("baseline file is missing at base or candidate");
    const before = indexRows(baselineRows(beforeText, contract), contract.key);
    const after = indexRows(baselineRows(afterText, contract), contract.key);
    const added = [];
    const raised = [];
    const lowered = [];
    const removed = [];
    for (const [identity, candidate] of after) {
      const previous = before.get(identity);
      if (!previous) {
        added.push(identity);
        continue;
      }
      for (const field of contract.ceilings) {
        const oldValue = previous[field];
        const newValue = candidate[field];
        if (!Number.isFinite(oldValue) || !Number.isFinite(newValue)) throw new Error("baseline ceiling is not a finite number");
        if (newValue > oldValue) raised.push({ identity, field, before: oldValue, after: newValue });
        else if (newValue < oldValue) lowered.push({ identity, field, before: oldValue, after: newValue });
      }
    }
    for (const identity of before.keys()) if (!after.has(identity)) removed.push(identity);
    return { status: added.length || raised.length ? "FAIL" : "PASS", added, raised, lowered, removed };
  } catch (error) {
    return { status: "INVALID", added: [], raised: [], lowered: [], removed: [],
      reason: error instanceof Error ? error.message : String(error) };
  }
}

export function isQualityBaselinePath(file) {
  return Object.hasOwn(BASELINES, String(file).replaceAll("\\", "/"));
}

function gitText(root, ref, file) {
  try { return execFileSync(gitExecutable(), ["show", `${ref}:${file}`], { cwd: root, encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 * 1024 * 1024 }); }
  catch { return null; }
}

export function runBaselineTighten({ root = process.cwd(), files = [], baseRef = "HEAD" } = {}) {
  const selected = files.filter(isQualityBaselinePath);
  if (!selected.length) return { status: "NOT_APPLICABLE", findings: [], results: [] };
  const results = selected.map((file) => {
    const afterPath = path.resolve(root, file);
    const afterText = fs.existsSync(afterPath) ? fs.readFileSync(afterPath, "utf8") : null;
    const comparison = compareBaselineTightening(file, gitText(root, baseRef, file), afterText);
    const findings = [];
    if (comparison.status === "INVALID") findings.push({ family: "baseline-tighten", file, value: "INVALID", threshold: "valid baseline JSON at base and candidate", reason: comparison.reason });
    for (const identity of comparison.added) findings.push({ family: "baseline-tighten", file, value: `new entry ${identity.replaceAll("\0", " / ")}`,
      threshold: "0 added entries", reason: "remove the added baseline entry" });
    for (const item of comparison.raised) findings.push({ family: "baseline-tighten", file,
      value: `${item.field} ${item.before} -> ${item.after}`, threshold: "new ceiling <= previous ceiling",
      reason: `lower ${item.field} to the previous value or below` });
    return { file, comparison, findings };
  });
  const findings = results.flatMap((result) => result.findings);
  return { status: findings.length ? "FAIL" : "PASS", findings, results };
}
