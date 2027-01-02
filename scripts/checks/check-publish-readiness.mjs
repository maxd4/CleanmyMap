import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_PATH = path.resolve(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../..");
const API_ROOT = "apps/web/src/app/api/";
const API_BASELINE = "scripts/vercel-api-routes-baseline.json";
const AUTH_CONTRACT_DIRECTORY = "apps/web/src/lib/auth";
const CHECK_CHUNK_SIZE = 80;
const TEMPORARY_FILE = /(?:\.tmp|\.temp|\.swp|\.swo|\.orig|\.rej|~)$/iu;

function normalized(file) {
  return String(file).replaceAll("\\", "/");
}

function compare(left, right) {
  return left.localeCompare(right, "en");
}

function runGit(root, args, { timeout = 3000 } = {}) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    timeout,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || `git ${args[0]} failed`).trim());
  }
  return result.stdout;
}

function existsInHead(root, file) {
  const result = spawnSync("git", ["cat-file", "-e", `HEAD:${file}`], {
    cwd: root,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    timeout: 3000,
  });
  if (result.error) throw result.error;
  return result.status === 0;
}

function safeRepositoryPath(root, candidate) {
  const relative = normalized(candidate).replace(/^\.\//u, "");
  if (!relative || path.isAbsolute(relative) || relative.split("/").includes("..")) return null;
  const absolute = path.resolve(root, relative);
  const fromRoot = path.relative(root, absolute);
  if (!fromRoot || fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) return null;
  if (!fs.existsSync(absolute) || !fs.lstatSync(absolute).isFile()) return null;
  return normalized(fromRoot);
}

function changedPaths(root) {
  const unstaged = runGit(root, ["diff", "--name-only", "-z", "--"]);
  const staged = runGit(root, ["diff", "--cached", "--name-only", "-z", "--"]);
  const untracked = runGit(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  return [...new Set([unstaged, staged, untracked].flatMap((value) => value.split("\0").filter(Boolean)).map(normalized))]
    .sort(compare);
}

function addFinding(findings, code, file, message) {
  findings.push({ code, file: file ?? null, message });
}

function checkDangerousPath(file, findings) {
  const basename = path.posix.basename(file).toLowerCase();
  if ((basename === ".env" || basename.startsWith(".env.")) && !basename.endsWith(".example")) {
    addFinding(findings, "SECRET_FILE_PATH", file, "Retirer le fichier d’environnement non exemple du lot.");
  }
  if (/(?:^|\/)supabase\/\.temp(?:\/|$)/iu.test(file)) {
    addFinding(findings, "SUPABASE_TEMP_PATH", file, "Exclure les données locales temporaires Supabase du lot.");
  }
  if (TEMPORARY_FILE.test(basename)) {
    addFinding(findings, "TEMPORARY_FILE_PATH", file, "Retirer le fichier temporaire ou de sauvegarde du lot.");
  }
}

function checkUntrackedWhitespace(root, file, findings) {
  const content = fs.readFileSync(path.join(root, file));
  if (content.includes(0)) return;
  const source = content.toString("utf8");
  if (/[\t ]+(?:\r?\n|$)/mu.test(source)) {
    addFinding(findings, "WHITESPACE", file, "Supprimer les espaces en fin de ligne.");
  }
  if (/(?:[\t ]*\r?\n){2,}$/u.test(source)) {
    addFinding(findings, "BLANK_EOF", file, "Supprimer les lignes vides finales.");
  }
}

function checkDiffWhitespace(root, files, findings) {
  const trackedFiles = new Set(runGit(root, ["ls-files", "-z"]).split("\0").filter(Boolean).map(normalized));
  for (let offset = 0; offset < files.length; offset += CHECK_CHUNK_SIZE) {
    const chunk = files.slice(offset, offset + CHECK_CHUNK_SIZE);
    for (const [label, args] of [
      ["worktree", ["diff", "--check", "--"]],
      ["index", ["diff", "--cached", "--check", "--"]],
    ]) {
      const result = spawnSync("git", [...args, ...chunk], {
        cwd: root,
        encoding: "utf8",
        shell: false,
        windowsHide: true,
        timeout: 3000,
        maxBuffer: 1024 * 1024,
      });
      if (result.error) throw result.error;
      if (result.status !== 0) {
        const lines = `${result.stdout}\n${result.stderr}`.split(/\r?\n/u).filter(Boolean);
        addFinding(findings, "GIT_DIFF_CHECK", null, `${label}: ${lines.slice(0, 3).join(" | ")}`);
      }
    }
    for (const file of chunk) {
      if (!trackedFiles.has(file)) checkUntrackedWhitespace(root, file, findings);
    }
  }
}

function collectStrings(value, output = []) {
  if (typeof value === "string") output.push(value);
  else if (Array.isArray(value)) value.forEach((entry) => collectStrings(entry, output));
  else if (value && typeof value === "object") Object.values(value).forEach((entry) => collectStrings(entry, output));
  return output;
}

function apiRouteKey(file) {
  return file.slice(API_ROOT.length).replace(/\/route\.ts$/u, "");
}

function checkNewApiRoute(root, file, findings) {
  if (!file.startsWith(API_ROOT) || !file.endsWith("/route.ts")) return;
  if (existsInHead(root, file)) return;

  const routeDirectory = path.posix.dirname(file);
  const testCandidates = ["route.test.ts", "route.test.tsx", "route.spec.ts", "route.spec.tsx"]
    .map((name) => `${routeDirectory}/${name}`);
  if (!testCandidates.some((candidate) => fs.existsSync(path.join(root, candidate)))) {
    addFinding(findings, "API_ROUTE_TEST_MISSING", file, "Ajouter un test direct route.test.ts ou route.spec.ts.");
  }

  const baselinePath = path.join(root, API_BASELINE);
  let baselineRoutes = [];
  try {
    baselineRoutes = collectStrings(JSON.parse(fs.readFileSync(baselinePath, "utf8")));
  } catch {
    addFinding(findings, "API_BASELINE_UNAVAILABLE", API_BASELINE, "Lire ou réparer le JSON de baseline Vercel.");
  }
  if (!baselineRoutes.includes(file)) {
    addFinding(findings, "API_ROUTE_BASELINE_MISSING", file, "Ajouter le chemin exact à scripts/vercel-api-routes-baseline.json.");
  }

  const authDirectory = path.join(root, AUTH_CONTRACT_DIRECTORY);
  const contractFiles = fs.existsSync(authDirectory)
    ? fs.readdirSync(authDirectory).filter((name) => /^api-authorization-contract.*\.ts$/u.test(name)).sort(compare)
    : [];
  const routeKey = apiRouteKey(file);
  const hasContract = contractFiles.some((name) => {
    const source = fs.readFileSync(path.join(authDirectory, name), "utf8");
    return source.includes(`"${routeKey}"`) || source.includes(`'${routeKey}'`);
  });
  if (!hasContract) {
    addFinding(findings, "API_AUTH_CONTRACT_MISSING", file, "Ajouter la route au contrat api-authorization-contract*.ts.");
  }
}

function checkOrigin(root, findings, fetchFirst) {
  if (fetchFirst) {
    const fetch = spawnSync("git", ["fetch", "--no-tags", "origin", "main"], {
      cwd: root,
      encoding: "utf8",
      shell: false,
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    });
    if (fetch.error || fetch.status !== 0) {
      addFinding(findings, "ORIGIN_FETCH_FAILED", "origin/main", "Impossible d’actualiser origin/main avec --fetch.");
      return { status: "UNKNOWN", headAhead: null, headBehind: null };
    }
  }
  try {
    const counts = runGit(root, ["rev-list", "--left-right", "--count", "HEAD...origin/main"]).trim().split(/\s+/u).map(Number);
    const [headAhead, headBehind] = counts;
    if (headBehind > 0) {
      addFinding(findings, "ORIGIN_MAIN_AHEAD", "origin/main", `origin/main contient ${headBehind} commit(s) absent(s) de HEAD; réconcilier avant publication.`);
    }
    return { status: headBehind > 0 ? (headAhead > 0 ? "DIVERGED" : "BEHIND") : (headAhead > 0 ? "AHEAD" : "IN_SYNC"), headAhead, headBehind };
  } catch {
    addFinding(findings, "ORIGIN_MAIN_UNKNOWN", "origin/main", "Référence locale origin/main indisponible; vérifier sa fraîcheur avant publication.");
    return { status: "UNKNOWN", headAhead: null, headBehind: null };
  }
}

function inspectPublishReadiness({ root = REPOSITORY_ROOT, files = null, fetch = false } = {}) {
  const resolvedRoot = path.resolve(root);
  const candidates = files === null ? changedPaths(resolvedRoot) : files.map((file) => safeRepositoryPath(resolvedRoot, file));
  const findings = [];
  if (candidates.some((file) => file === null)) addFinding(findings, "INVALID_FILE_PATH", null, "Fournir uniquement des fichiers existants relatifs à la racine du dépôt.");
  const selectedFiles = [...new Set(candidates.filter(Boolean))].sort(compare);
  if (selectedFiles.length === 0) addFinding(findings, "NO_FILES", null, "Aucun fichier modifié, staged ou explicitement sélectionné.");

  checkDiffWhitespace(resolvedRoot, selectedFiles, findings);
  for (const file of selectedFiles) {
    checkDangerousPath(file, findings);
    try { checkNewApiRoute(resolvedRoot, file, findings); }
    catch { addFinding(findings, "API_ROUTE_CHECK_FAILED", file, "Impossible de vérifier le test, la baseline et le contrat de cette route."); }
  }
  const origin = checkOrigin(resolvedRoot, findings, fetch);
  findings.sort((left, right) => compare(`${left.code}:${left.file ?? ""}`, `${right.code}:${right.file ?? ""}`));
  return {
    schemaVersion: 1,
    status: findings.length === 0 ? "pass" : "fail",
    files: selectedFiles,
    origin,
    findings,
  };
}

function parseArguments(argv) {
  const options = { files: null, fetch: false, json: false, help: false };
  for (const argument of argv) {
    if (argument === "--fetch") options.fetch = true;
    else if (argument === "--json") options.json = true;
    else if (argument.startsWith("--json=")) options.json = argument.slice("--json=".length) || true;
    else if (argument.startsWith("--files=")) options.files = argument.slice("--files=".length).split(",").filter(Boolean);
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

function printReport(report) {
  process.stderr.write(`PUBLISH_READINESS ${report.status.toUpperCase()} | files=${report.files.length} | origin=${report.origin.status} | findings=${report.findings.length}\n`);
  for (const finding of report.findings.slice(0, 12)) {
    process.stderr.write(`${finding.code}${finding.file ? ` ${finding.file}` : ""}: ${finding.message}\n`);
  }
  if (report.findings.length > 12) process.stderr.write(`... ${report.findings.length - 12} finding(s) supplémentaires dans le rapport JSON.\n`);
}

function runPublishReadiness(argv = process.argv.slice(2), dependencies = {}) {
  let options;
  try { options = parseArguments(argv); }
  catch (error) {
    process.stderr.write(`${error.message}\nUsage: npm run check:publish-readiness [-- --files=<chemins>] [--fetch] [--json[=<chemin>]]\n`);
    return 2;
  }
  if (options.help) {
    process.stderr.write("Usage: npm run check:publish-readiness [-- --files=<chemins>] [--fetch] [--json[=<chemin>]]\n");
    return 0;
  }
  try {
    const report = inspectPublishReadiness({
      root: dependencies.root ?? REPOSITORY_ROOT,
      files: options.files,
      fetch: options.fetch,
    });
    if (options.json === true) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else if (typeof options.json === "string") {
      const destination = path.resolve(dependencies.root ?? REPOSITORY_ROOT, options.json);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }
    printReport(report);
    return report.status === "pass" ? 0 : 1;
  } catch {
    process.stderr.write("PUBLISH_READINESS FAIL | impossible de lire l’état Git ou les fichiers du lot.\n");
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH
  && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runPublishReadiness();
}
