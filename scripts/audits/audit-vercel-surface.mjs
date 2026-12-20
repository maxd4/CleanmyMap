#!/usr/bin/env node

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatDynamicPageLabel,
  formatHeavyImportLabel,
  printList,
  scanVercelSurface,
} from "../vercel-audit-core.mjs";

const command = process.argv[2];
const surface = scanVercelSurface();

const structuredKeys = {
  "list-api-routes": "apiRoutes", "list-dynamic-pages": "dynamicPages",
  "list-force-dynamic": "forceDynamicPages", "list-revalidate-zero": "revalidateZeroPages",
  "list-no-store": "noStoreRoutes", "list-cookies": "cookiesFiles", "list-headers": "headersFiles",
  "list-auth": "authFiles", "list-heavy-imports": "heavyImports", "list-polling": "pollingFiles",
  "list-external-fetches": "externalFetches",
};

function printHelp() {
  console.log("Usage: node scripts/audits/audit-vercel-surface.mjs <command>");
  console.log("");
  console.log("Commands:");
  console.log("  list-api-routes");
  console.log("  list-dynamic-pages");
  console.log("  list-force-dynamic");
  console.log("  list-revalidate-zero");
  console.log("  list-no-store");
  console.log("  list-cookies");
  console.log("  list-headers");
  console.log("  list-auth");
  console.log("  list-heavy-imports");
  console.log("  list-polling");
  console.log("  list-external-fetches");
}

if (process.argv.includes("--json") && Object.hasOwn(structuredKeys, command)) {
  const scope = ["apps/web/src/app", "apps/web/src/components", "apps/web/src/lib"];
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const missingRoots = scope.filter((entry) => !fs.existsSync(path.join(root, entry)));
  process.stdout.write(`${JSON.stringify({ scope, missingRoots, findings: surface[structuredKeys[command]],
    completeness: missingRoots.length ? "PARTIAL" : "COMPLETE", policyStatus: "NOT_APPLICABLE" })}\n`);
} else switch (command) {
  case "list-api-routes":
    printList("API routes", surface.apiRoutes);
    break;
  case "list-dynamic-pages":
    printList("Dynamic pages", surface.dynamicPages.map(formatDynamicPageLabel));
    break;
  case "list-force-dynamic":
    printList("force-dynamic files", surface.forceDynamicPages);
    break;
  case "list-revalidate-zero":
    printList("revalidate=0 files", surface.revalidateZeroPages);
    break;
  case "list-no-store":
    printList("API routes using no-store", surface.noStoreRoutes);
    break;
  case "list-cookies":
    printList("Files using cookies()", surface.cookiesFiles);
    break;
  case "list-headers":
    printList("Files using headers()", surface.headersFiles);
    break;
  case "list-auth":
    printList("Files using auth()", surface.authFiles);
    break;
  case "list-heavy-imports":
    printList("Heavy imports", surface.heavyImports.map(formatHeavyImportLabel));
    break;
  case "list-polling":
    printList("Polling files", surface.pollingFiles);
    break;
  case "list-external-fetches":
    printList("Files with external fetches", surface.externalFetches);
    break;
  default:
    printHelp();
    process.exitCode = 1;
    break;
}
