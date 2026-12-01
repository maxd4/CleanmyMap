import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "./git-executable.mjs";

const repositoryRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

function parseArguments(argv) {
  if (argv.length !== 1) throw new Error("Usage: node check-patch-whitespace.mjs --staged | --range=<base>..<head>");
  if (argv[0] === "--staged") return { staged: true };
  if (argv[0].startsWith("--range=")) {
    const range = argv[0].slice("--range=".length);
    const separator = range.indexOf("..");
    if (separator <= 0 || separator + 2 >= range.length) throw new Error("--range must be <base>..<head>.");
    return { base: range.slice(0, separator), head: range.slice(separator + 2) };
  }
  throw new Error("Usage: node check-patch-whitespace.mjs --staged | --range=<base>..<head>");
}

export function findNestedPatchWhitespaceErrors(source, relativePath) {
  const errors = [];
  let inHunk = false;
  const lines = String(source).split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      continue;
    }
    if (line.startsWith("@@ ")) {
      inHunk = true;
      continue;
    }
    if (!inHunk || line.startsWith("\\")) continue;
    if (line.startsWith("+") && /[ \t]+$/.test(line.slice(1))) {
      errors.push(`${relativePath}:${index + 1}: added patch content has trailing whitespace`);
    }
  }
  return errors;
}

export function checkPatchWhitespace(options, { root = repositoryRoot } = {}) {
  const paths = changedPatchPathsAt(root, options);
  return paths.flatMap((relativePath) => {
    const content = readPatchAt(root, relativePath, options);
    return content === null ? [] : findNestedPatchWhitespaceErrors(content, relativePath);
  });
}

function changedPatchPathsAt(root, options) {
  const args = options.staged
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMRT", "--"]
    : ["diff", "--name-only", options.base, options.head, "--"];
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 })
    .split(/\r?\n/).map((value) => value.trim()).filter((value) => value.endsWith(".patch"));
}

function readPatchAt(root, relativePath, options) {
  const object = options.staged ? `:${relativePath}` : `${options.head}:${relativePath}`;
  try {
    return execFileSync(gitExecutable(), ["show", object], { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    if (!options.staged && /path .* does not exist in/i.test(String(error?.stderr ?? error?.message ?? error))) return null;
    throw error;
  }
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  const errors = checkPatchWhitespace(options);
  for (const error of errors) console.error(`PATCH_WHITESPACE: FAIL ${error}`);
  if (errors.length > 0) return 1;
  console.log("PATCH_WHITESPACE: PASS");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`PATCH_WHITESPACE: FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
