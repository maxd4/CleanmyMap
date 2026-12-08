#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRepositoryView, parseRepositoryRef } from "./repository-view.mjs";

const root = process.cwd();
const ref = parseRepositoryRef(process.argv.slice(2));
const canonicalRoot = ".agents/skills";
const view = createRepositoryView({ root, ref });
const failures = [];
const files = view.listFiles();
const skillDirs = [...new Set(files.filter((file) => file.startsWith(`${canonicalRoot}/`)).map((file) => file.slice(canonicalRoot.length + 1).split("/")[0]))].sort();
if (!skillDirs.length) failures.push("No canonical skills found under .agents/skills.");
if (files.some((file) => file.startsWith(".codex/skills/"))) failures.push("Obsolete .codex/skills mirror remains; repository skills are discovered from .agents/skills.");
if (files.some((file) => file.includes("/.agents/") || file.includes("/.codex/"))) failures.push("Nested agent skill directory detected.");
if (files.some((file) => file.endsWith("/skills-lock.json") && file !== "skills-lock.json")) failures.push("Nested skills-lock.json detected.");

const names = new Set();
for (const dir of skillDirs) {
  const manifest = `${canonicalRoot}/${dir}/SKILL.md`;
  if (!view.isFile(manifest)) { failures.push(`${dir}: SKILL.md is required.`); continue; }
  const content = view.readText(manifest);
  const frontmatter = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n/);
  if (!frontmatter) { failures.push(`${dir}: valid YAML frontmatter is required.`); continue; }
  const name = frontmatter[1].match(/^name:\s*([a-z0-9-]+)\s*$/m)?.[1];
  const description = frontmatter[1].match(/^description:\s*(.+)$/m)?.[1]?.replace(/^['"]|['"]$/g, "").trim();
  for (const key of ["category", "risk", "source"]) {
    if (!new RegExp(`^${key}:\\s*\\S+\\s*$`, "m").test(frontmatter[1])) failures.push(`${dir}: manifest field ${key} is required.`);
  }
  if (name !== dir) failures.push(`${dir}: manifest name must match its directory.`);
  if (name && names.has(name)) failures.push(`${dir}: duplicate skill name ${name}.`);
  if (name) names.add(name);
  const words = description?.split(/\s+/).filter(Boolean).length ?? 0;
  if (words < 15 || words > 30) failures.push(`${dir}: description must contain 15–30 words (found ${words}).`);
  for (const match of content.matchAll(/\[[^\]]*\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    const target = match[1];
    if (/^(?:https?:|mailto:|#)/i.test(target)) continue;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(manifest), target));
    if (!view.isFile(resolved)) failures.push(`${dir}: unresolved local reference ${target}.`);
  }
  if (files.some((file) => file.startsWith(`${canonicalRoot}/${dir}/`) && file !== manifest && file.endsWith("/SKILL.md"))) {
    failures.push(`${dir}: nested SKILL.md manifests are not supported; keep one canonical manifest per skill.`);
  }
}

if (failures.length) {
  console.error("Canonical agent skill catalog check failed.");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else console.log(`Canonical agent skill catalog passed (${skillDirs.length} skills; .agents/skills).`);
