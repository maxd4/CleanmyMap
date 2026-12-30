import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { gitExecutable } from "../ci/git-executable.mjs";
import { createRepositoryView, parseRepositoryRef } from "./repository-view.mjs";

const repoRoot = process.cwd();
const allowRootFileGeneration = process.env.ALLOW_ROOT_FILE_GENERATION === "1";

export const versionableRootFiles = new Set([
  ".cursorrules",
  ".editorconfig",
  ".git",
  ".gitattributes",
  ".gitleaks.toml",
  ".gitignore",
  ".vercelignore",
  "AGENTS.md",
  "AUTHORS.md",
  "AI_WORKFLOW.md",
  "GEMINI.md",
  "LICENSE",
  "package-lock.json",
  "package.json",
  "playwright.config.ts",
  "PRE_PUSH_GUARD.md",
  "README.md",
  "SECURITY.md",
  "sonar-project.properties",
  "skills-lock.json",
]);

export const trackedCanonicalRootDirectories = [
  ".agents",
  ".codex",
  ".devcontainer",
  ".githooks",
  ".github",
  ".kiro",
  ".vscode",
  "apps",
  "documentation",
  "e2e",
  "evals",
  "maintenance",
  "scripts",
  "supabase",
];

export const trackedTransitionalRootDirectories = [];

export const localOnlyRootDirectories = [
  ".bat",
  "artifacts",
  ".local",
  "backups",
  "scratch",
  ".gitnexus",
  ".playwright-mcp",
  ".ruff_cache",
  ".vercel",
  ".codex-remote-attachments",
  "node_modules",
];

const repositoryInternalRootDirectories = [".git"];

export const allowedRootDirectories = [
  ...trackedCanonicalRootDirectories,
  ...trackedTransitionalRootDirectories,
  ...localOnlyRootDirectories,
  ...repositoryInternalRootDirectories,
];

export const localOnlyTrackedPrefixes = localOnlyRootDirectories.map(
  (directory) => `${directory}/`,
);

export function findForbiddenRootDirectories(rootDirectories) {
  const allowed = new Set(allowedRootDirectories);
  return rootDirectories
    .filter((directory) => !allowed.has(directory))
    .sort((left, right) => left.localeCompare(right, "en"));
}

function findForbiddenPhysicalRootDirectories(repositoryRoot) {
  const forbidden = [];
  const workPath = path.join(repositoryRoot, "work");
  try {
    fs.lstatSync(workPath);
    forbidden.push("work");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return forbidden;
}

export function findForbiddenTrackedPaths(trackedFiles) {
  return trackedFiles.filter((file) =>
    localOnlyTrackedPrefixes.some((prefix) => file.startsWith(prefix)),
  );
}

export function listTrackedWorktreeFiles(repositoryRoot = repoRoot) {
  const output = execFileSync(gitExecutable(), ["ls-files", "-z", "--"], {
    cwd: repositoryRoot,
  });
  return output
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((file) => file.replaceAll("\\", "/"))
    .sort((left, right) => left.localeCompare(right, "en"));
}

export function getTrackedFilesForHygiene(view, repositoryRoot = repoRoot) {
  return view.mode === "git" ? view.listFiles() : listTrackedWorktreeFiles(repositoryRoot);
}

export function validateRootFileHygiene(
  view,
  { allowRootFileGeneration = false, repositoryRoot = repoRoot } = {},
) {
  const rootFiles = view.rootFiles();
  const rootDirectories = view.rootDirectories();
  const forbidden = allowRootFileGeneration
    ? []
    : rootFiles.filter((file) => !versionableRootFiles.has(file));
  const forbiddenRootDirectories = [...new Set([
    ...findForbiddenRootDirectories(rootDirectories),
    ...findForbiddenPhysicalRootDirectories(repositoryRoot),
  ])].sort((left, right) => left.localeCompare(right, "en"));
  const forbiddenTrackedPaths = findForbiddenTrackedPaths(
    getTrackedFilesForHygiene(view, repositoryRoot),
  );
  return {
    rootFiles,
    rootDirectories,
    forbidden,
    forbiddenRootDirectories,
    forbiddenTrackedPaths,
  };
}

function main() {
  const ref = parseRepositoryRef();
  const view = createRepositoryView({ root: repoRoot, ref });
  const {
    rootFiles,
    rootDirectories,
    forbidden,
    forbiddenRootDirectories,
    forbiddenTrackedPaths,
  } =
    validateRootFileHygiene(view, { allowRootFileGeneration });

  if (
    forbidden.length > 0 ||
    forbiddenRootDirectories.length > 0 ||
    forbiddenTrackedPaths.length > 0
  ) {
    const messages = ["Root file and directory hygiene failed."];
    if (forbidden.length > 0) {
      messages.push(
        "The following files are not allowed at the repository root:",
        ...forbidden.map((file) => `- ${file}`),
        "",
        "Move them into artifacts/, documentation/, backups/, scripts/ or another explicit subfolder.",
        "Set ALLOW_ROOT_FILE_GENERATION=1 only for an explicit one-off request.",
      );
    }
    if (forbiddenRootDirectories.length > 0) {
      messages.push(
        "The following directories are not allowed at the repository root:",
        ...forbiddenRootDirectories.map((directory) => `- ${directory}`),
        "",
        "Use one of the declared canonical, transitional or local-only root directories.",
        "The repository-root work/ directory is forbidden, including when Git ignores it; generated reports and temporary files belong under artifacts/.",
      );
    }
    if (forbiddenTrackedPaths.length > 0) {
      messages.push(
        "The following local-only paths must not be tracked by Git:",
        ...forbiddenTrackedPaths.map((file) => `- ${file}`),
        "",
        "Keep local-only root directories local and ignored; durable audits belong under documentation/.",
        "Any exception must be explicitly documented before it is added to the allowlist.",
      );
    }
    console.error(messages.join("\n"));
    process.exit(1);
  }

  console.log(
    `Root file and directory hygiene OK (${rootFiles.length} files and ${rootDirectories.length} directories scanned${
      allowRootFileGeneration ? ", file override enabled" : ""
    }${ref ? `; ref ${ref}` : ""}; no unknown directories or local-only tracked paths).`,
  );
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === invokedFile) {
  main();
}
