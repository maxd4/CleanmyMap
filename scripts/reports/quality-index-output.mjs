import path from "node:path";

import { writeJsonInChunks } from "../audits/json-stream.mjs";
import { createQualityProjectionPaths, writeNewFile, writeNewFileWithWriter } from "../audits/quality-audit-storage.mjs";
import { createQualityIndexZip, qualityIndexZipEntryNames } from "./quality-index-zip.mjs";

export { writeJsonInChunks };

export function writeQualityIndexOutputs({ run, index, markdown, root, auditedSha, runId, includeBundle, fsApi }) {
  const paths = createQualityProjectionPaths({ root, auditedHead: auditedSha, runId });
  fsApi.mkdirSync(paths.shaRoot, { recursive: true });
  // The index can exceed V8's single-string length limit on large monorepo runs;
  // stream deterministic JSON chunks instead of materializing one giant string.
  writeNewFileWithWriter(paths.index, (writeBuffer) => writeJsonInChunks(index, writeBuffer), fsApi);
  writeNewFile(paths.summary, markdown, fsApi);
  if (!includeBundle) return { paths, bundle: null };

  const originalEntries = run.sourceFiles.map((filePath) => ({
    name: path.relative(run.shaRoot, filePath).replaceAll("\\", "/"),
    readData: () => fsApi.readFileSync(filePath),
  }));
  const entries = [
    ...originalEntries,
    { name: path.relative(run.shaRoot, paths.index).replaceAll("\\", "/"), readData: () => fsApi.readFileSync(paths.index) },
    { name: path.relative(run.shaRoot, paths.summary).replaceAll("\\", "/"), readData: () => fsApi.readFileSync(paths.summary) },
  ].sort((left, right) => left.name.localeCompare(right.name));
  const zip = createQualityIndexZip(entries);
  const names = qualityIndexZipEntryNames(zip);
  const expected = entries.map((entry) => entry.name);
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error("ZIP incomplet ou ordre des chemins incohérent.");
  writeNewFile(paths.bundle, zip, fsApi);
  return { paths, bundle: { path: paths.bundle, entries: expected, bytes: zip.length } };
}
