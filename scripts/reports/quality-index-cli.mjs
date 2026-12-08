import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { gitExecutable } from "../ci/git-executable.mjs";
import { assertSafeExternalPath } from "../ci/safe-paths.mjs";
import { readQualityIndexInput } from "./quality-index-stream-reader.mjs";

function option(args, name) {
  const prefix = `--${name}=`;
  const value = args.find((arg) => arg.startsWith(prefix));
  return value ? value.slice(prefix.length) : null;
}

export async function runQualityFileIndexCli({ args = process.argv.slice(2), generate, generateCatalog, buildZones, filterCatalog }) {
  try {
    if (args.includes("--catalog")) {
      const candidateSha = option(args, "sha");
      const outputPath = option(args, "output");
      if (!candidateSha || !/^[0-9a-f]{40}$/i.test(candidateSha) || !generateCatalog) {
        throw new Error("Usage: npm run report:quality-index -- --catalog --sha=<SHA> [--output=<catalog.json>] [--runtime=web|mobile]");
      }
      const catalog = generateCatalog({
        candidateSha,
        scope: option(args, "scope") ?? "all",
        filters: {
          runtime: option(args, "runtime"),
          domain: option(args, "domain"),
          subdomain: option(args, "subdomain"),
          zone: option(args, "zone"),
        },
      });
      if (catalog.candidateSha !== candidateSha) throw new Error("Catalogue candidat incohérent avec le SHA demandé.");
      if (outputPath) {
        const outputRoot = process.env.CMM_CANONICAL_REPO_ROOT ? path.resolve(process.env.CMM_CANONICAL_REPO_ROOT) : process.cwd();
        const safeOutputPath = assertSafeExternalPath(path.isAbsolute(outputPath) ? outputPath : path.resolve(outputRoot, outputPath), { label: "coverage zone catalog" });
        fs.mkdirSync(path.dirname(safeOutputPath), { recursive: true });
        fs.writeFileSync(safeOutputPath, `${JSON.stringify(catalog, null, 2)}\n`, { flag: "wx" });
        console.log(`Coverage zone catalog generated: ${safeOutputPath}`);
      } else {
        console.log(JSON.stringify(catalog));
      }
      return;
    }
    if (args.includes("--zones")) {
      const indexPath = option(args, "index");
      if (!indexPath || !buildZones) throw new Error("Usage: npm run report:quality-index -- --zones --index=<quality-index.json> [--runtime=web|mobile] [--domain=<domain>] [--subdomain=<name>] [--zone=<id>] [--json]");
      const inputRoot = process.env.CMM_CANONICAL_REPO_ROOT ? path.resolve(process.env.CMM_CANONICAL_REPO_ROOT) : process.cwd();
      const safeIndexPath = assertSafeExternalPath(path.isAbsolute(indexPath) ? indexPath : path.resolve(inputRoot, indexPath), { label: "quality index" });
      const index = readQualityIndexInput(safeIndexPath);
      const filters = { runtime: option(args, "runtime"), domain: option(args, "domain"), subdomain: option(args, "subdomain"), zone: option(args, "zone") };
      const catalog = index.kind === "cleanmymap-coverage-zone-catalog"
        ? filterCatalog(index, filters)
        : buildZones(index, filters);
      if (args.includes("--measure")) {
        const selectedZone = catalog.zones[0];
        const baseRef = option(args, "base-ref");
        if (!selectedZone || catalog.zones.length !== 1) throw new Error("La mesure volontaire exige exactement une zone sélectionnée avec --zone=<id>.");
        if (selectedZone.runtime !== "web") throw new Error("La mesure ciblée Mobile n'est pas disponible via le runner Web ; utiliser son producteur Mobile canonique.");
        if (!/^[0-9a-f]{40}$/i.test(baseRef ?? "")) throw new Error("La mesure volontaire exige --base-ref=<SHA complet>.");
        const head = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: process.cwd(), encoding: "utf8" }).trim();
        if (catalog.candidateSha !== head) throw new Error(`Index stale: ${catalog.candidateSha ?? "SHA absent"} != HEAD ${head}.`);
        const runner = path.join(process.cwd(), "scripts", "ci", "run-targeted-web-coverage.mjs");
        const zoneFiles = selectedZone.files.filter((file) => file.instrumentable).map((file) => file.path);
        if (zoneFiles.length === 0) throw new Error(`La zone ${selectedZone.id} ne contient aucun fichier instrumentable par la campagne Web.`);
        const result = spawnSync(process.execPath, [runner, `--base-ref=${baseRef}`, "--measure-only", `--zone-files=${zoneFiles.join(",")}`], { cwd: process.cwd(), stdio: "inherit", shell: false });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error(`Mesure ciblée échouée (${result.status ?? "signal"}).`);
        return;
      }
      if (args.includes("--json")) console.log(JSON.stringify(catalog));
      else {
        console.log(`Coverage zones ${catalog.candidateSha ?? "SHA inconnu"}: ${catalog.summary.zones} zones, ${catalog.summary.measuredFiles} fichiers mesurés, ${catalog.summary.unmeasuredFiles} non mesurés`);
        for (const item of catalog.zones) console.log(`${item.state.padEnd(20)} ${item.id} (${item.files.length} fichiers; ${item.criticalDeficits.length} déficits)`);
      }
      return;
    }
    if (!args.includes("--offline")) throw new Error("Le mode offline exige --offline.");
    const auditedSha = option(args, "sha");
    const runId = option(args, "run-id");
    const previousSha = option(args, "previous-sha");
    const previousRunId = option(args, "previous-run-id");
    if (!auditedSha || !runId) throw new Error("Usage: node scripts/reports/quality-file-index.mjs --offline --sha=<SHA> --run-id=<runId> [--bundle]");
    if ((previousSha && !previousRunId) || (!previousSha && previousRunId)) throw new Error("La comparaison historique exige --previous-sha et --previous-run-id ensemble.");
    const result = await generate({ auditedSha, runId, previousSha, previousRunId, includeBundle: args.includes("--bundle") });
    console.log(`Quality file index généré: ${result.paths.index}`);
    console.log(`Quality domain summary générée: ${result.paths.summary}`);
    if (result.bundle) console.log(`ZIP généré: ${result.bundle.path}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
