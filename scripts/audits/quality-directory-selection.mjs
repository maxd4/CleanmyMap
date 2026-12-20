import fs from "node:fs";
import path from "node:path";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";

export function normalizeQualityDirectory(value) {
  const raw = String(value ?? "").replaceAll("\\", "/");
  if (!raw || raw.includes("\0") || path.posix.isAbsolute(raw) || path.win32.isAbsolute(raw)
    || /^[A-Za-z]:/.test(raw) || raw.split("/").includes("..")) {
    throw new Error(`Invalid repository directory: ${value}`);
  }
  return path.posix.normalize(raw).replace(/\/$/, "") || ".";
}

// Expand the canonical repository inventory, including non-ignored local files.
// The path guard rejects symlinks at every component before a source is read.
export function expandQualityDirectories(root, directories, inventory) {
  return directories.map((directory) => {
    const absolute = resolvePathWithinRoot(root, directory, { label: "quality directory" });
    let stat;
    try { stat = fs.statSync(absolute); }
    catch (error) {
      if (error?.code === "ENOENT") throw new Error(`Quality directory does not exist: ${directory}`);
      throw error;
    }
    if (!stat.isDirectory()) throw new Error(`Quality directory is not a directory: ${directory}`);
    const files = inventory.filter((file) => directory === "." || file.startsWith(`${directory}/`));
    const parents = new Set([directory]);
    for (const file of files) {
      for (let parent = path.posix.dirname(file); parent !== "." && parent !== directory; parent = path.posix.dirname(parent)) parents.add(parent);
    }
    for (const parent of parents) {
      const location = resolvePathWithinRoot(root, parent, { label: "quality directory member" });
      if (!fs.existsSync(location)) continue;
      for (const entry of fs.readdirSync(location, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error(`Refusing a symbolic-link quality directory member: ${parent}/${entry.name}`);
      }
    }
    for (const file of files) resolvePathWithinRoot(root, file, { label: "quality directory member" });
    return { directory, files };
  });
}
