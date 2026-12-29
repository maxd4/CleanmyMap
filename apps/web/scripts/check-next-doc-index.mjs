import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = path.resolve(SCRIPT_DIR, "../../..");

function extractIndexedNextDocTargets(agentText) {
  const section = agentText.match(/^## Next\.js local docs index\s*\n([\s\S]*?)(?=^## |^---\s*$|$(?![\s\S]))/m)?.[1];
  if (!section) throw new Error("Next.js local docs index section is missing from apps/web/AGENTS.md.");
  return [...section.matchAll(/`((?:app|architecture)\/[^`]+\.md)`/g)].map((match) => match[1]);
}

export function inspectNextDocIndex(repositoryRoot, agentText) {
  const docsRoot = path.resolve(repositoryRoot, "node_modules/next/dist/docs");
  const targets = extractIndexedNextDocTargets(agentText);
  const resolved = targets.map((target) => ({
    target,
    file: path.resolve(repositoryRoot, "node_modules/next/dist/docs", target),
  }));
  const outsideDocs = resolved.filter(({ file }) => file !== docsRoot && !file.startsWith(`${docsRoot}${path.sep}`));
  const missing = resolved.filter(({ file }) => file === docsRoot || file.startsWith(`${docsRoot}${path.sep}`))
    .filter(({ file }) => !fs.existsSync(file));
  return { count: targets.length, outsideDocs, missing };
}

function checkNextDocIndex(repositoryRoot = REPOSITORY_ROOT) {
  const agentText = fs.readFileSync(path.join(repositoryRoot, "apps/web/AGENTS.md"), "utf8");
  const result = inspectNextDocIndex(repositoryRoot, agentText);
  if (result.outsideDocs.length || result.missing.length) {
    for (const { target } of result.outsideDocs) console.error(`Next.js doc index path escapes node_modules/next/dist/docs: ${target}`);
    for (const { target } of result.missing) console.error(`Indexed Next.js doc is missing: ${target}`);
    return false;
  }
  console.log(`Next.js doc index passed (${result.count} installed docs).`);
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = checkNextDocIndex() ? 0 : 1;
}
