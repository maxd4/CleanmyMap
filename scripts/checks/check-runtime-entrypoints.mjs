import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../..");
const CRON_ROOT = "apps/web/src/app/api/cron";
const WEBHOOK_ROOTS = ["apps/web/src/app/api/webhooks", "apps/web/src/app/api/stripe/webhook"];

function normalized(file) {
  return String(file).replaceAll("\\", "/");
}

function walkRouteFiles(absoluteRoot, relativeRoot) {
  if (!fs.existsSync(absoluteRoot)) return [];
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolutePath);
      else if (entry.isFile() && entry.name === "route.ts") files.push(normalized(path.relative(absoluteRoot, absolutePath)));
    }
  };
  visit(absoluteRoot);
  return files.map((relativeFile) => `${relativeRoot}/${relativeFile}`);
}

function addFinding(findings, route, rule, severity, message) {
  findings.push({ route, rule, severity, message });
}

function discoverRoutes(root) {
  const cronRoutes = walkRouteFiles(path.join(root, CRON_ROOT), CRON_ROOT);
  const webhookRoutes = [...new Set(WEBHOOK_ROOTS.flatMap((relativeRoot) => {
    const absoluteRoot = path.join(root, relativeRoot);
    return fs.existsSync(absoluteRoot) && fs.statSync(absoluteRoot).isFile()
      ? [relativeRoot]
      : walkRouteFiles(absoluteRoot, relativeRoot);
  }))].sort((a, b) => a.localeCompare(b, "en"));
  return { cronRoutes, webhookRoutes };
}

function routePathFromFile(file) {
  return normalized(file).replace(/^apps\/web\/src\/app/u, "").replace(/\/route\.ts$/u, "");
}

function getEnvReferences(source) {
  return [...new Set([...source.matchAll(/\benv\.([A-Z][A-Z0-9_]*)\b/gu)].map((match) => match[1]))]
    .sort((a, b) => a.localeCompare(b, "en"));
}

function readOptional(root, file) {
  const absolutePath = path.join(root, file);
  return fs.existsSync(absolutePath) ? fs.readFileSync(absolutePath, "utf8") : "";
}

export function inspectRuntimeEntrypoints(root = REPOSITORY_ROOT) {
  const resolvedRoot = path.resolve(root);
  const configSource = readOptional(resolvedRoot, "apps/web/vercel.json");
  const findings = [];
  let config;
  try {
    config = JSON.parse(configSource);
  } catch {
    return {
      schemaVersion: 1,
      status: "fail",
      findings: [{ route: "apps/web/vercel.json", rule: "INVALID_VERCEL_CONFIG", severity: "error", message: "Cron configuration is missing or invalid JSON." }],
      entries: [],
    };
  }

  const scheduledPaths = new Set((Array.isArray(config.crons) ? config.crons : [])
    .filter((cron) => cron && typeof cron.path === "string")
    .map((cron) => cron.path));
  const { cronRoutes, webhookRoutes } = discoverRoutes(resolvedRoot);
  const routePaths = new Set(cronRoutes.map(routePathFromFile));
  const cronEntries = [];
  for (const scheduledPath of [...scheduledPaths].sort((a, b) => a.localeCompare(b, "en"))) {
    if (!routePaths.has(scheduledPath)) {
      addFinding(findings, scheduledPath, "VERCEL_CRON_ORPHAN", "error", "Scheduled path has no matching /api/cron route.ts.");
    }
  }
  for (const file of cronRoutes) {
    const source = readOptional(resolvedRoot, file);
    const routePath = routePathFromFile(file);
    const scheduled = scheduledPaths.has(routePath);
    if (!scheduled) {
      addFinding(findings, routePath, "CRON_ROUTE_UNSCHEDULED", "info", "Cron route exists but is not declared in apps/web/vercel.json.");
    }
    if (!/\b(?:hasValidCronAuth|isCronSecretConfigured|CRON_SECRET)\b/u.test(source)) {
      addFinding(findings, routePath, "CRON_GUARD_MISSING", "error", "Cron route has no visible CRON_SECRET guard or canonical delegate.");
    }
    cronEntries.push({ route: routePath, scheduled, cronSecretGuard: /\b(?:hasValidCronAuth|isCronSecretConfigured|CRON_SECRET)\b/u.test(source), maxDurationDeclared: /\bmaxDuration\s*=/u.test(source) });
  }

  const envSource = readOptional(resolvedRoot, "apps/web/src/lib/env.ts");
  const exampleSource = readOptional(resolvedRoot, "apps/web/.env.local.example");
  const webhookEntries = [];
  for (const file of webhookRoutes) {
    const source = readOptional(resolvedRoot, file);
    const authenticated = /\b(?:verify\w*(?:Signature|Secret)|timingSafeEqual|constructEvent|verifyHeader)\b/u.test(source);
    const bodyBounded = /\b(?:readBoundedRequestBody|readBoundedRequestJson|readBoundedBody)\b/u.test(source);
    const rateLimited = /\b(?:enforceServerRateLimit|enforceServerRateLimitForAuthenticatedUser|withServerRateLimit)\b/u.test(source);
    if (!authenticated) addFinding(findings, file, "WEBHOOK_AUTH_MISSING", "error", "Webhook route has no visible signature, secret, or SDK verification.");
    if (!bodyBounded) addFinding(findings, file, "WEBHOOK_BODY_UNBOUNDED", "error", "Webhook route has no visible bounded body reader.");
    if (!rateLimited) addFinding(findings, file, "WEBHOOK_RATE_LIMIT_MISSING", "error", "Webhook route has no visible server rate limit or canonical delegate.");
    const envReferences = getEnvReferences(source);
    for (const name of envReferences) {
      if (!new RegExp(`\\b${name}\\s*:`).test(envSource)) {
        addFinding(findings, file, "ENV_CONTRACT_MISSING", "error", `Referenced server environment key ${name} is absent from env.ts.`);
      }
      if (!new RegExp(`^${name}=`, "m").test(exampleSource)) {
        addFinding(findings, file, "ENV_EXAMPLE_MISSING", "error", `Referenced server environment key ${name} is absent from .env.local.example.`);
      }
    }
    webhookEntries.push({ route: file, authenticated, bodyBounded, rateLimited, envReferences });
  }

  findings.sort((left, right) => left.route.localeCompare(right.route, "en")
    || left.rule.localeCompare(right.rule, "en"));
  const entries = [
    ...cronEntries.sort((left, right) => left.route.localeCompare(right.route, "en")),
    ...webhookEntries,
  ];
  return {
    schemaVersion: 1,
    status: findings.some((finding) => finding.severity === "error") ? "fail" : "pass",
    summary: { cronRoutes: cronRoutes.length, scheduledCrons: scheduledPaths.size, webhooks: webhookRoutes.length, findings: findings.length },
    entries,
    findings,
  };
}

function usage() {
  return "Usage: npm run check:runtime-entrypoints [-- --json[=<path>]]";
}

function printReport(report) {
  const summary = report.summary ?? { cronRoutes: 0, scheduledCrons: 0, webhooks: 0 };
  console.log(
    `RUNTIME_ENTRYPOINTS ${report.status.toUpperCase()}`
    + ` | crons=${summary.cronRoutes} scheduled=${summary.scheduledCrons}`
    + ` webhooks=${summary.webhooks} findings=${report.findings.length}`,
  );
  for (const entry of report.entries ?? []) {
    const flags = "scheduled" in entry
      ? `scheduled=${entry.scheduled ? "yes" : "no"}`
        + ` secret=${entry.cronSecretGuard ? "yes" : "no"}`
        + ` maxDuration=${entry.maxDurationDeclared ? "yes" : "no"}`
      : `auth=${entry.authenticated ? "yes" : "no"}`
        + ` bodyBounded=${entry.bodyBounded ? "yes" : "no"}`
        + ` rateLimit=${entry.rateLimited ? "yes" : "no"}`
        + ` env=${entry.envReferences.length}`;
    console.log(`${entry.route} | ${flags}`);
  }
  for (const finding of report.findings) {
    console.log(
      `${finding.severity.toUpperCase()} ${finding.rule}`
      + ` ${finding.route} | ${finding.message}`,
    );
  }
}

function runRuntimeEntrypointCheck(argv = process.argv.slice(2), root = REPOSITORY_ROOT) {
  const jsonArgument = argv.find((argument) => argument === "--json" || argument.startsWith("--json="));
  const unknownArgument = argv.find((argument) => argument !== "--json" && !argument.startsWith("--json="));
  if (unknownArgument) {
    console.error(`Unknown argument: ${unknownArgument}`);
    console.error(usage());
    return 2;
  }
  const report = inspectRuntimeEntrypoints(root);
  const jsonPath = jsonArgument?.startsWith("--json=") ? jsonArgument.slice("--json=".length) : null;
  if (jsonArgument === "--json") {
    console.log(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    if (jsonPath) {
      const outputPath = path.resolve(root, jsonPath);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }
    printReport(report);
  }
  return report.status === "pass" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runRuntimeEntrypointCheck();
}
