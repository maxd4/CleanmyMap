import fs from "node:fs";
import path from "node:path";

function hasReadableSource(file, root) {
  if (typeof file.source === "string") return true;
  try {
    return fs.statSync(file.absolutePath ?? path.join(root, file.path)).isFile();
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

export function partitionTypeSafetySources(files, root, scope) {
  const missingFilesByWorkspace = new Map();
  const measuredFiles = files.filter((file) => scope === "all" || (scope === "web" ? file.workspace === "web" : file.workspace === "mobile"))
    .filter((file) => {
    if (hasReadableSource(file, root)) return true;
    const missing = missingFilesByWorkspace.get(file.workspace) ?? [];
    missing.push(file.path);
    missingFilesByWorkspace.set(file.workspace, missing);
    return false;
  });
  return { measuredFiles, missingFilesByWorkspace };
}
