import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";

const ZERO_SHA = /^0+$/;

function runGit(repositoryRoot, args, input) {
  const result = spawnSync(gitExecutable(), args, {
    cwd: repositoryRoot,
    encoding: "utf8",
    input,
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if ((result.status ?? 1) !== 0) {
    throw new Error(`GIT_REGRESSION_SCAN_GIT_FAILED: git ${args.join(" ")}\n${result.stderr || result.stdout}`);
  }
  return result.stdout ?? "";
}

function isTestPath(file) {
  return /(?:^|\/)(?:__tests__\/|tests?\/)|\.(?:test|spec)\.[cm]?[jt]sx?$|\.pgtap\.sql$/i.test(file);
}

function testCounts(source) {
  const definitions = (source.match(/\b(?:test|it)\s*\(|\bDeno\.test\s*\(/g) ?? []).length;
  const assertions = (source.match(/\bexpect\s*\(|\bassert(?:\.[\w$]+)?\s*\(|\b(?:ok|is|isnt|like|throws_ok|lives_ok|results_eq|bag_eq|set_eq|finish)\s*\(/g) ?? []).length;
  return { definitions, assertions };
}

function readBlobs(repositoryRoot, blobShas) {
  const unique = [...new Set(blobShas)].filter((sha) => sha && !ZERO_SHA.test(sha));
  if (unique.length === 0) return new Map();
  const result = spawnSync(gitExecutable(), ["cat-file", "--batch"], {
    cwd: repositoryRoot,
    input: `${unique.join("\n")}\n`,
    encoding: null,
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
  });
  if ((result.status ?? 1) !== 0) throw new Error(`GIT_REGRESSION_SCAN_BLOBS_FAILED: ${result.stderr?.toString("utf8") ?? "git cat-file --batch failed"}`);
  const data = result.stdout ?? Buffer.alloc(0);
  const blobs = new Map();
  let offset = 0;
  while (offset < data.length) {
    const headerEnd = data.indexOf(0x0a, offset);
    if (headerEnd < 0) throw new Error("GIT_REGRESSION_SCAN_BLOBS_INVALID: incomplete cat-file header.");
    const header = data.toString("utf8", offset, headerEnd).split(" ");
    const [sha, kind, sizeText] = header;
    const size = Number(sizeText);
    if (kind !== "blob" || !Number.isSafeInteger(size) || size < 0) throw new Error(`GIT_REGRESSION_SCAN_BLOBS_INVALID: unexpected object ${header.join(" ")}.`);
    const start = headerEnd + 1;
    blobs.set(sha, data.subarray(start, start + size).toString("utf8"));
    offset = start + size + 1;
  }
  return blobs;
}

function selectedCommits(repositoryRoot, { baseRef, candidateRef, since }) {
  if (baseRef || candidateRef) {
    if (!baseRef || !candidateRef) throw new Error("GIT_REGRESSION_SCAN_RANGE_INVALID: provide both baseRef and candidateRef.");
    return new Set(runGit(repositoryRoot, ["rev-list", "--topo-order", "--reverse", `${baseRef}..${candidateRef}`]).split(/\r?\n/).filter(Boolean));
  }
  const cutoff = Date.parse(`${since || "2026-11-18"}T00:00:00Z`);
  if (!Number.isFinite(cutoff)) throw new Error("GIT_REGRESSION_SCAN_DATE_INVALID: expected YYYY-MM-DD.");
  // Date scans follow only the checked-out branch ancestry. Unmerged refs are
  // unrelated evidence and must not manufacture a historic blob match.
  const history = runGit(repositoryRoot, ["log", "HEAD", "--topo-order", "--reverse", "--format=@@@%H%x09%ct"]);
  const selected = new Set();
  for (const line of history.split(/\r?\n/)) {
    if (!line.startsWith("@@@")) continue;
    const [, sha, timestamp] = line.match(/^@@@([0-9a-f]+)\t(\d+)$/i) ?? [];
    if (sha && Number(timestamp) * 1000 >= cutoff) selected.add(sha);
  }
  return selected;
}

export function scanGitRegressionSignals({ repositoryRoot = process.cwd(), baseRef, candidateRef, since = "2026-11-18" } = {}) {
  const selected = selectedCommits(repositoryRoot, { baseRef, candidateRef, since });
  const raw = runGit(repositoryRoot, [
    "log", "HEAD", "--topo-order", "--reverse", "--raw", "--full-history", "--no-abbrev", "--no-renames",
    "--diff-merges=first-parent", "--format=@@@%H%x09%ct",
  ]);
  const historyByPath = new Map();
  const deletionsByPath = new Map();
  const signals = [];
  const testTransitions = [];
  let currentCommit = "";
  let currentTimestamp = 0;

  const remember = (file, blob, commitSha) => {
    if (!blob || ZERO_SHA.test(blob)) return;
    let versions = historyByPath.get(file);
    if (!versions) historyByPath.set(file, versions = new Map());
    let commits = versions.get(blob);
    if (!commits) versions.set(blob, commits = []);
    commits.push(commitSha);
  };

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("@@@")) {
      const match = line.match(/^@@@([0-9a-f]+)\t(\d+)$/i);
      currentCommit = match?.[1] ?? "";
      currentTimestamp = Number(match?.[2] ?? 0);
      continue;
    }
    const match = line.match(/^:([0-7]{6}) ([0-7]{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\t(.*)$/);
    if (!match || !currentCommit) continue;
    const [, , , oldBlob, newBlob, status, file] = match;
    const inScope = selected.has(currentCommit);
    const priorVersions = historyByPath.get(file);
    const matchingPrior = newBlob && !ZERO_SHA.test(newBlob) ? priorVersions?.get(newBlob) ?? [] : [];
    if (inScope && matchingPrior.length > 0 && !matchingPrior.includes(currentCommit)) {
      signals.push({ kind: "older-blob-match", commit: currentCommit, timestamp: currentTimestamp, path: file, blob: newBlob, matchedCommits: [...new Set(matchingPrior)] });
    }
    if (status === "D") {
      if (inScope) {
        signals.push({ kind: "deletion", commit: currentCommit, timestamp: currentTimestamp, path: file });
      }
      if (inScope && isTestPath(file)) signals.push({ kind: "test-file-deletion", commit: currentCommit, timestamp: currentTimestamp, path: file });
      let deletions = deletionsByPath.get(file);
      if (!deletions) deletionsByPath.set(file, deletions = []);
      deletions.push(currentCommit);
    } else {
      if (inScope && status === "A" && (deletionsByPath.get(file)?.length ?? 0) > 0) {
        signals.push({ kind: "reintroduced-path", commit: currentCommit, timestamp: currentTimestamp, path: file, deletionCommits: [...new Set(deletionsByPath.get(file))] });
      }
      if (inScope && isTestPath(file) && !ZERO_SHA.test(oldBlob) && !ZERO_SHA.test(newBlob)) testTransitions.push({ commit: currentCommit, timestamp: currentTimestamp, path: file, oldBlob, newBlob });
      remember(file, newBlob, currentCommit);
    }
  }

  const blobs = readBlobs(repositoryRoot, testTransitions.flatMap(({ oldBlob, newBlob }) => [oldBlob, newBlob]));
  for (const transition of testTransitions) {
    const before = testCounts(blobs.get(transition.oldBlob) ?? "");
    const after = testCounts(blobs.get(transition.newBlob) ?? "");
    if (after.definitions < before.definitions || after.assertions < before.assertions) {
      signals.push({ kind: "test-assertion-count-drop", ...transition, before, after });
    }
  }

  return signals.sort((left, right) => left.timestamp - right.timestamp || left.commit.localeCompare(right.commit) || left.path.localeCompare(right.path) || left.kind.localeCompare(right.kind));
}

function parseArgs(argv) {
  const options = { since: "2026-11-18" };
  for (const argument of argv) {
    if (argument.startsWith("--range=")) {
      const [baseRef, candidateRef, ...extra] = argument.slice("--range=".length).split("..");
      if (!baseRef || !candidateRef || extra.length) throw new Error("GIT_REGRESSION_SCAN_RANGE_INVALID: expected --range=<base>..<candidate>.");
      options.baseRef = baseRef;
      options.candidateRef = candidateRef;
    } else if (argument.startsWith("--since=")) options.since = argument.slice("--since=".length);
    else throw new Error(`GIT_REGRESSION_SCAN_OPTION_UNKNOWN: ${argument}`);
  }
  if (options.baseRef && options.since) delete options.since;
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const signals = scanGitRegressionSignals(options);
    console.log("SIGNALS REQUIRE REVIEW; an older blob match is not itself a regression.");
    for (const signal of signals) {
      const details = signal.kind === "older-blob-match"
        ? ` matched=${signal.matchedCommits.join(",")}`
        : signal.kind === "test-assertion-count-drop"
          ? ` tests=${signal.before.definitions}->${signal.after.definitions} assertions=${signal.before.assertions}->${signal.after.assertions}`
          : signal.kind === "reintroduced-path"
            ? ` deleted=${signal.deletionCommits.join(",")}`
            : "";
      console.log(`${signal.commit.slice(0, 12)} ${signal.kind} ${signal.path}${details}`);
    }
    console.log(`GIT_REGRESSION_SIGNALS: ${signals.length}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
