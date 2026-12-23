import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");

// A missing or unreadable input disables reuse. Include actual working bytes,
// including untracked files, and installed dependency bytes.
export function qualityInputIdentity(root, kind, ref = "HEAD") {
  try {
    const git = (...args) => execFileSync(gitExecutable(), args, {
      cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
      env: trustedCommandEnvironment(), stdio: ["ignore", "pipe", "pipe"],
    });
    const tree = git("rev-parse", "--verify", `${ref}^{tree}`).trim();
    const hash = createHash("sha256").update(JSON.stringify([1, kind, ref, tree, process.version, process.platform,
      process.arch, digest(JSON.stringify(Object.entries(process.env).filter(([name]) => /^(?:PATH|NODE_OPTIONS|NODE_ENV|NODE_PATH|CI|KNIP_.*|TS_.*)$/i.test(name)).sort(([a], [b]) => a.localeCompare(b))))]));
    const add = (name, absolute) => {
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) throw new Error("Unverified symlink");
      if (!stat.isFile()) throw new Error("Unsupported input");
      const noFollow = fs.constants.O_NOFOLLOW ?? 0;
      const fd = fs.openSync(absolute, fs.constants.O_RDONLY | noFollow);
      try {
        const opened = fs.fstatSync(fd);
        if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino) throw new Error("Input changed while opening");
        hash.update(JSON.stringify([name, opened.mode, opened.size]));
        const buffer = Buffer.allocUnsafe(128 * 1024);
        let count;
        while ((count = fs.readSync(fd, buffer, 0, buffer.length)) > 0) hash.update(buffer.subarray(0, count));
      } finally { fs.closeSync(fd); }
    };
    const files = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
    for (const file of [...new Set(files)].sort()) {
      // The graph reads Git source; its implementation and configuration are live.
      if (kind === "import-graph" && !file.startsWith("scripts/") && !/^(package|tsconfig|.*lock)/.test(file)) continue;
      const absolute = path.join(root, file);
      if (!fs.existsSync(absolute)) hash.update(JSON.stringify([file, "MISSING"]));
      else add(file, absolute);
    }
    const dependencies = path.join(root, "node_modules");
    let bytes = 0;
    let entries = 0;
    const walk = (directory, relative) => {
      for (const name of fs.readdirSync(directory).sort()) {
        if (++entries > 150000) throw new Error("Dependency inventory budget exceeded");
        const absolute = path.join(directory, name);
        const key = `${relative}/${name}`;
        const stat = fs.lstatSync(absolute);
        // Package manager links cannot be proven from their link text alone.
        if (stat.isSymbolicLink() && relative.endsWith("/.bin")) continue;
        if (stat.isSymbolicLink()) throw new Error("Unverified dependency link");
        if (stat.isDirectory()) { walk(absolute, key); continue; }
        bytes += stat.size;
        if (bytes > 2 * 1024 ** 3) throw new Error("Dependency byte budget exceeded");
        add(key, absolute);
      }
    };
    if (!fs.existsSync(dependencies)) return null;
    if (kind === "import-graph") walk(path.join(dependencies, "typescript"), "node_modules/typescript");
    else walk(dependencies, "node_modules");
    return hash.digest("hex");
  } catch { return null; }
}

function readQualityCache(directory, kind, key) {
  if (!key) return null;
  try {
    const record = JSON.parse(fs.readFileSync(path.join(directory, `${kind}-${key}.json`), "utf8"));
    if (record.key !== key || record.kind !== kind || digest(JSON.stringify(record.value)) !== record.checksum) return null;
    return record.value;
  } catch { return null; }
}

function writeQualityCache(directory, kind, key, value) {
  if (!key) return;
  try {
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, `${kind}-${key}.json`);
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
    let fd;
    try {
      fd = fs.openSync(temporary, "wx", 0o600);
      fs.writeFileSync(fd, JSON.stringify({ kind, key, value, checksum: digest(JSON.stringify(value)) }));
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(temporary, file);
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
      try { fs.unlinkSync(temporary); } catch { /* rename already consumed it */ }
    }
  } catch { /* Cache storage is optional. */ }
}

export function cachedQualityAnalysis({ root, kind, ref = "HEAD", calculate, enabled = process.env.CMM_QUALITY_CACHE !== "0" }) {
  const started = performance.now();
  const directory = path.join(root, "artifacts", "quality-analysis-cache");
  const key = enabled ? qualityInputIdentity(root, kind, ref) : null;
  const cached = readQualityCache(directory, kind, key);
  if (cached !== null) return { value: cached, cache: { status: "HIT", key, durationMs: Math.round(performance.now() - started), provenance: kind === "import-graph" ? "GIT_TREE_AND_LIVE_IMPLEMENTATION" : "WORKTREE_LIVE" } };
  const value = calculate();
  if (key && value?.cacheable !== false && qualityInputIdentity(root, kind, ref) === key) writeQualityCache(directory, kind, key, value);
  return { value, cache: { status: enabled ? "MISS" : "BYPASS", key, durationMs: Math.round(performance.now() - started), provenance: !enabled ? "CACHE_DISABLED" : key ? "VERIFIED_INPUT_IDENTITY" : "IDENTITY_UNAVAILABLE" } };
}
