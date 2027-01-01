#!/usr/bin/env node

import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import fs from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { auditEnvContract, ENV_PLATFORM_ALLOWLIST } from "./check-env-contract.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TEMPLATE_PATH = "apps/web/.env.local.example";
const LOCAL_PATH = "apps/web/.env.local";
const SECRET_MINIMUM_KEYS = new Set(["CLERK_SECRET_KEY", "NEWSLETTER_UNSUBSCRIBE_SECRET", "TRIAGE_AGENT_READ_TOKEN"]);
const NON_SECRET_PUBLIC_CREDENTIAL_KEYS = new Set([
  "NEXT_PUBLIC_CARTO_BASEMAP_KEY",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_POSTHOG_KEY",
  "NEXT_PUBLIC_POSTHOG_TOKEN",
  "NEXT_PUBLIC_SENTRY_DSN",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
]);
const SECRET_ENV_KEY_PATTERN = /(?:SECRET|TOKEN|PASSWORD|PRIVATE|SERVICE[_]?ROLE|API[_]?KEY|AUTHORIZATION|ACCESS[_]?KEY|SALT|HASH|DSN)/i;
const STRICT_FINDINGS = new Set(["DUPLICATE_IN_FILE", "MODE_MISMATCH", "SECRET_IN_PUBLIC_VAR"]);
const PLACEHOLDER_VALUE = /(?:placeholder|your-project|example\.test|<[^>]+>|change[-_ ]?me)/i;

function parseEnvAssignments(source) {
  return String(source ?? "").split(/\r?\n/).flatMap((line, index) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!match) return [];
    let value = match[2].trim();
    if (value.startsWith("\"") || value.startsWith("'")) {
      const quote = value[0];
      const end = value.lastIndexOf(quote);
      value = end > 0 ? value.slice(1, end) : value.slice(1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    return [{ key: match[1], value, line: index + 1 }];
  });
}

function parseArgs(argv) {
  const options = { envFile: null, outputDir: null, strict: false, probe: false };
  for (const arg of argv) {
    if (arg.startsWith("--env-file=")) options.envFile = arg.slice("--env-file=".length);
    else if (arg.startsWith("--output-dir=")) options.outputDir = arg.slice("--output-dir=".length);
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--probe") options.probe = true;
    else throw new Error("ENV_HEALTH_ARGUMENT_INVALID");
  }
  return options;
}

function assignmentMap(source) {
  const map = new Map();
  for (const entry of parseEnvAssignments(source)) {
    const values = map.get(entry.key) ?? [];
    values.push(entry);
    map.set(entry.key, values);
  }
  return map;
}

function invalidAssignmentLines(source) {
  return String(source ?? "").split(/\r?\n/).flatMap((line, index) => {
    const trimmed = line.trim();
    return trimmed && !trimmed.startsWith("#") && !/^\s*(?:export\s+)?[A-Z][A-Z0-9_]*\s*=/.test(line) ? [index + 1] : [];
  });
}

function statusOf(entries) {
  if (!entries?.length) return "MISSING";
  if (entries.length > 1) return "DUPLICATE_IN_FILE";
  return entries[0].value.trim() ? "PRESENT" : "EMPTY";
}

function addIssue(issues, code, key, severity, lineNumbers = [], source = null) {
  issues.push({ code, key, severity, source, lineNumbers: [...new Set(lineNumbers)].sort((a, b) => a - b) });
}

function modeOf(values, processEnv) {
  const explicit = values.get("VERCEL_ENV")?.[0]?.value || values.get("NODE_ENV")?.[0]?.value;
  return String(explicit || processEnv.VERCEL_ENV || processEnv.NODE_ENV || values.get("NEXT_PUBLIC_SENTRY_ENVIRONMENT")?.[0]?.value || "development").toLowerCase();
}

function normalizeConfiguredUrl(value) {
  const candidate = value.trim();
  try { return new URL(candidate); } catch { /* hostname-only configuration is accepted like env.ts */ }
  return new URL(`${candidate.startsWith("localhost") || candidate.startsWith("127.") ? "http" : "https"}://${candidate}`);
}

function withTimeout(promise, milliseconds) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("PROBE_TIMEOUT")), milliseconds); }),
  ]).finally(() => clearTimeout(timer));
}

function publicUrlIsAuthorized(url) {
  if (url.username || url.password) return false;
  return allowedProbeProtocol(url);
}

function allowedProbeProtocol(url) {
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function isNonPublicIpv4(address) {
  const [first, second] = address.split(".").map(Number);
  return first === 0 || first === 10 || first === 127 || first >= 224
    || (first === 169 && second === 254) || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168) || (first === 100 && second >= 64 && second <= 127);
}

function isNonPublicAddress(address) {
  const version = isIP(address);
  if (version === 4) return isNonPublicIpv4(address);
  if (version !== 6) return false;
  const normalized = address.toLowerCase();
  const mappedIpv4 = ipv4FromMappedIpv6(normalized);
  if (mappedIpv4) return isNonPublicIpv4(mappedIpv4);
  return /^(?:::|::1|fc|fd|fe[89ab]|ff)/i.test(normalized);
}

function ipv4FromMappedIpv6(address) {
  const expandedTail = address.includes(".")
    ? address.replace(/(\d{1,3}(?:\.\d{1,3}){3})$/, (ipv4) => {
      const octets = ipv4.split(".").map(Number);
      return `${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
    })
    : address;
  const parts = expandedTail.split("::");
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length > 1 && parts[1] ? parts[1].split(":") : [];
  const missing = parts.length > 1 ? 8 - left.length - right.length : 0;
  const words = [...left, ...Array(missing).fill("0"), ...right].map((part) => Number.parseInt(part, 16));
  if (words.length !== 8 || words.slice(0, 5).some((part) => part !== 0) || words[5] !== 0xffff) return null;
  return [words[6] >> 8, words[6] & 0xff, words[7] >> 8, words[7] & 0xff].join(".");
}

function pinnedLookup(address) {
  const family = isIP(address);
  return (_hostname, options, callback) => {
    if (options?.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

function requestPinnedHttps(url, options) {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(url, { method: "GET", agent: false, lookup: options.lookup }, (response) => {
      response.resume();
      resolve({ ok: response.statusCode >= 200 && response.statusCode < 300 });
    });
    request.setTimeout(5000, () => request.destroy(new Error("PROBE_TIMEOUT")));
    request.once("error", reject);
    request.end();
  });
}

function findDeclaredHealth({ contractKeys, selectedMap, templateMap, processEnv, mode }) {
  const issues = [];
  const records = [...contractKeys].sort((a, b) => a.localeCompare(b, "en")).map((key) => {
    const selected = selectedMap.get(key) ?? [];
    const template = templateMap.get(key) ?? [];
    const runtime = Object.hasOwn(processEnv, key) ? [{ value: String(processEnv[key] ?? ""), line: null }] : [];
    let status = statusOf(selected);
    if (selected.length > 1) addIssue(issues, "DUPLICATE_IN_FILE", key, "critical", selected.map(({ line }) => line), "selected");
    if (template.length > 1) addIssue(issues, "DUPLICATE_IN_FILE", key, "critical", template.map(({ line }) => line), "template");
    if (status === "MISSING" && runtime.length) status = statusOf(runtime);
    return { key, status, lines: { selected: selected.map(({ line }) => line), template: template.map(({ line }) => line), processEnv: runtime.length ? ["process.env"] : [] } };
  });

  const allKeys = new Set([...selectedMap.keys(), ...templateMap.keys()]);
  for (const key of [...allKeys].filter((candidate) => !contractKeys.has(candidate)
    && !Object.hasOwn(ENV_PLATFORM_ALLOWLIST, candidate) && !candidate.startsWith("VERCEL_"))
    .sort((a, b) => a.localeCompare(b, "en"))) {
    const selected = selectedMap.get(key) ?? [];
    const template = templateMap.get(key) ?? [];
    records.push({ key, status: "ORPHAN", lines: { selected: selected.map(({ line }) => line), template: template.map(({ line }) => line), processEnv: [] } });
    if (selected.length > 1) addIssue(issues, "DUPLICATE_IN_FILE", key, "critical", selected.map(({ line }) => line), "selected");
    if (template.length > 1) addIssue(issues, "DUPLICATE_IN_FILE", key, "critical", template.map(({ line }) => line), "template");
  }

  const valueFor = (key) => {
    const selectedValue = selectedMap.get(key)?.[0]?.value;
    if (selectedValue) return selectedValue;
    return processEnv[key] || "";
  };
  for (const record of records) {
    if (record.key.startsWith("NEXT_PUBLIC_") && /(SECRET|PASSWORD|PRIVATE|SERVICE_ROLE)/i.test(record.key)) {
      addIssue(issues, "SECRET_IN_PUBLIC_VAR", record.key, "critical", record.lines.selected);
      if (record.status !== "DUPLICATE_IN_FILE") record.status = "FORMAT_WARNING";
    }
    if (SECRET_MINIMUM_KEYS.has(record.key)) {
      const candidates = [selectedMap.get(record.key)?.[0]?.value, templateMap.get(record.key)?.[0]?.value, processEnv[record.key]]
        .filter((value) => typeof value === "string" && value.length > 0 && !PLACEHOLDER_VALUE.test(value));
      if (candidates.some((value) => value.length < 32)) {
        addIssue(issues, "SECRET_TOO_SHORT", record.key, "warning", [...(selectedMap.get(record.key) ?? []).map(({ line }) => line), ...(templateMap.get(record.key) ?? []).map(({ line }) => line)]);
        if (record.status !== "DUPLICATE_IN_FILE") record.status = "FORMAT_WARNING";
      }
    }
  }

  const publishableMode = (value) => {
    const match = value.match(/^(?:pk|sk)_(test|live)_/i);
    return match ? match[1].toLowerCase() : null;
  };
  const publishable = valueFor("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
  const secret = valueFor("CLERK_SECRET_KEY");
  const clerkModes = [publishableMode(publishable), publishableMode(secret)].filter(Boolean);
  if (clerkModes.length === 2 && clerkModes[0] !== clerkModes[1]) {
    addIssue(issues, "MODE_MISMATCH", "CLERK_SECRET_KEY", "critical");
    const record = records.find(({ key }) => key === "CLERK_SECRET_KEY");
    if (record) record.status = "MODE_MISMATCH";
  }
  if (mode === "production" && clerkModes.includes("test")) {
    addIssue(issues, "MODE_MISMATCH", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "critical");
    const record = records.find(({ key }) => key === "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
    if (record) record.status = "MODE_MISMATCH";
  }
  for (const [key, expected] of [["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", /^pk_(?:test|live)_/], ["CLERK_SECRET_KEY", /^sk_(?:test|live)_/], ["STRIPE_SECRET_KEY", /^sk_(?:test|live)_/]]) {
    const value = valueFor(key);
    if (value && !expected.test(value)) {
      addIssue(issues, "FORMAT_WARNING", key, "warning", (selectedMap.get(key) ?? []).map(({ line }) => line), "selected");
      const record = records.find(({ key: recordKey }) => recordKey === key);
      if (record && record.status !== "DUPLICATE_IN_FILE") record.status = "FORMAT_WARNING";
    }
  }
  if (mode === "production" && publishableMode(valueFor("STRIPE_SECRET_KEY")) === "test") {
    addIssue(issues, "MODE_MISMATCH", "STRIPE_SECRET_KEY", "critical", (selectedMap.get("STRIPE_SECRET_KEY") ?? []).map(({ line }) => line), "selected");
    const record = records.find(({ key }) => key === "STRIPE_SECRET_KEY");
    if (record) record.status = "MODE_MISMATCH";
  }

  for (const record of records) {
    if (!/(?:_URL|_URI|_HOST|_DSN)$/.test(record.key)) continue;
    const value = valueFor(record.key);
    if (!value) continue;
    try {
      const url = normalizeConfiguredUrl(value);
      if (mode === "production" && url.protocol !== "https:") {
        addIssue(issues, "MODE_MISMATCH", record.key, "critical", record.lines.selected);
        record.status = "MODE_MISMATCH";
      }
    } catch {
      addIssue(issues, "INVALID_URL", record.key, "critical", record.lines.selected);
      if (record.status !== "DUPLICATE_IN_FILE") record.status = "FORMAT_WARNING";
    }
  }

  const aliasGroups = [["EMAIL_FROM", "RESEND_FROM_EMAIL"], ["CONTACT_EMAIL", "RESEND_REPLY_TO"], ["CONTACT_EMAIL", "CREATOR_INBOX_EMAIL"]];
  const aliases = aliasGroups.flatMap((keys) => {
    const configured = keys.map((key) => ({ key, value: valueFor(key).trim() })).filter(({ value }) => value);
    if (configured.length < 2) return [];
    const same = configured.every(({ value }) => value === configured[0].value);
    const code = same ? "ALIAS_REDUNDANT" : "ALIAS_CONFLICT";
    addIssue(issues, code, keys.join("/"), "warning");
    return [{ code, keys }];
  });

  const uniqueIssues = [...new Map(issues.map((issue) => [
    `${issue.code}\0${issue.key}\0${issue.severity}\0${issue.source ?? ""}\0${issue.lineNumbers.join(",")}`,
    issue,
  ])).values()];
  return { records, issues: uniqueIssues, aliases };
}

async function probeEndpoints({ selectedMap, processEnv, requestImpl = requestPinnedHttps, lookupHost = lookup }) {
  const probes = [];
  const appValue = selectedMap.get("NEXT_PUBLIC_APP_URL")?.[0]?.value || processEnv.NEXT_PUBLIC_APP_URL || "";
  if (!appValue) {
    probes.push({ key: "NEXT_PUBLIC_APP_URL", status: "PROBE_SKIPPED" });
  } else {
    try {
      const appUrl = normalizeConfiguredUrl(appValue);
      if (!publicUrlIsAuthorized(appUrl) || appUrl.protocol !== "https:") throw new Error("PROBE_TARGET_NOT_AUTHORIZED");
      const addresses = await withTimeout(lookupHost(appUrl.hostname, { all: true, verbatim: true }), 5000);
      if (!Array.isArray(addresses) || addresses.length === 0 || addresses.some(({ address }) => isNonPublicAddress(address))) {
        throw new Error("PROBE_TARGET_NOT_PUBLIC");
      }
      const response = await requestImpl(new URL("/api/uptime", appUrl), { lookup: pinnedLookup(addresses[0].address) });
      probes.push({ key: "NEXT_PUBLIC_APP_URL", status: response.ok ? "PROBE_OK" : "PROBE_FAILED" });
    } catch {
      probes.push({ key: "NEXT_PUBLIC_APP_URL", status: "PROBE_FAILED" });
    }
  }

  const endpointKeys = new Set([...selectedMap.keys(), ...Object.keys(processEnv)]);
  for (const key of endpointKeys) {
    if (key === "NEXT_PUBLIC_APP_URL") continue;
    try {
      if (!(/^NEXT_PUBLIC_.*(?:URL|HOST|DSN)$/.test(key) || key === "UPSTASH_REDIS_REST_URL")) continue;
      const configured = selectedMap.get(key)?.[0]?.value || processEnv[key] || "";
      if (!configured) continue;
      const endpoint = normalizeConfiguredUrl(configured);
      if (!allowedProbeProtocol(endpoint)) throw new Error("PROBE_TARGET_NOT_AUTHORIZED");
      await withTimeout(lookupHost(endpoint.hostname, { all: true, verbatim: true }), 5000);
      probes.push({ key, status: "DNS_RESOLVED" });
    } catch {
      probes.push({ key, status: "DNS_RESOLUTION_FAILED" });
    }
  }
  return probes;
}

function collectRedactionValues(...maps) {
  return [...new Set(maps.flatMap((map) => [...map.entries()]
    .filter(([key]) => !NON_SECRET_PUBLIC_CREDENTIAL_KEYS.has(key) && SECRET_ENV_KEY_PATTERN.test(key))
    .flatMap(([, entries]) => entries.map(({ value }) => String(value ?? "")))
    .filter((value) => value.length >= 6)))];
}

function redactSecretValues(output, values) {
  return [...new Set(values.filter((value) => typeof value === "string" && value.length >= 6))]
    .sort((a, b) => b.length - a.length)
    .reduce((text, value) => text.replaceAll(value, "[REDACTED]"), String(output));
}

function renderMarkdown(report) {
  const rows = report.keys.map(({ key, status, lines }) => `| \`${key}\` | ${status} | ${lines.selected.join(", ") || "—"} | ${lines.template.join(", ") || "—"} |`);
  const findings = report.issues.length ? report.issues.map(({ code, key, severity, source, lineNumbers }) => `- **${code}** — \`${key}\` (${severity}${source ? `; ${source}` : ""}${lineNumbers.length ? `; lignes ${lineNumbers.join(", ")}` : ""})`).join("\n") : "Aucun finding.";
  const probes = report.probes.length ? report.probes.map(({ key, status }) => `- \`${key}\`: ${status}`).join("\n") : "Non exécutées (`--probe` absent).";
  return [
    "# Audit local de santé des variables d’environnement",
    "",
    `Généré le : ${report.generatedAt}`,
    `Mode : ${report.environment}`,
    `Sonde réseau : ${report.probeEnabled ? "activée" : "désactivée"}`,
    "",
    "## Variables",
    "",
    "| Clé | Statut | Lignes fichier sélectionné | Lignes template |",
    "|---|---|---:|---:|",
    ...rows,
    "",
    "## Findings",
    "",
    findings,
    "",
    "## Sondes",
    "",
    probes,
    "",
    "Les valeurs ne sont pas incluses. Les résultats décrivent seulement la configuration locale et les sondes explicitement activées.",
  ].join("\n");
}

async function runEnvHealthInternal({ repositoryRoot = REPO_ROOT, envFile = null, outputDir = null, strict = false, probe = false,
  processEnv = process.env, requestImpl = requestPinnedHttps, lookupHost = lookup, now = new Date() } = {}) {
  const templatePath = path.join(repositoryRoot, TEMPLATE_PATH);
  const selectedPath = envFile ? path.resolve(repositoryRoot, envFile) : fs.existsSync(path.join(repositoryRoot, LOCAL_PATH)) ? path.join(repositoryRoot, LOCAL_PATH) : templatePath;
  const templateSource = fs.readFileSync(templatePath, "utf8");
  const selectedSource = fs.readFileSync(selectedPath, "utf8");
  const envTsSource = fs.readFileSync(path.join(repositoryRoot, "apps/web/src/lib/env.ts"), "utf8");
  const envDtsSource = fs.readFileSync(path.join(repositoryRoot, "apps/web/src/types/env.d.ts"), "utf8");
  const selectedMap = assignmentMap(selectedSource);
  const templateMap = assignmentMap(templateSource);
  const contract = auditEnvContract({ templateSource, envTsSource, envDtsSource, processSources: [] });
  const contractKeys = new Set(contract.applicationKeys);
  const declaredProcessEnv = Object.fromEntries([...contractKeys].filter((key) => Object.hasOwn(processEnv, key)).map((key) => [key, String(processEnv[key] ?? "")]));
  const mode = modeOf(selectedMap, processEnv);
  const { records, issues, aliases } = findDeclaredHealth({ contractKeys, selectedMap, templateMap, processEnv: declaredProcessEnv, mode });
  if (!contract.ok) addIssue(issues, "ENV_CONTRACT_MISMATCH", "environment-contract", "critical");
  const malformedLines = invalidAssignmentLines(selectedSource);
  if (malformedLines.length) addIssue(issues, "INVALID_ENV_LINE", "selected-env-file", "warning", malformedLines);
  const probes = probe ? await probeEndpoints({ selectedMap, processEnv: declaredProcessEnv, requestImpl, lookupHost }) : [];
  const generatedAt = now.toISOString();
  const timestamp = generatedAt.replaceAll(":", "-").replaceAll(".", "-");
  const report = {
    schemaVersion: 1,
    generatedAt,
    environment: mode,
    selectedFile: path.basename(selectedPath),
    probeEnabled: probe,
    contractValid: contract.ok,
    contractViolations: contract.violations,
    keys: records,
    aliases,
    issues,
    probes,
    strictFailed: strict && issues.some((issue) => issue.severity === "critical" || STRICT_FINDINGS.has(issue.code)),
  };

  const processMap = new Map(Object.entries(declaredProcessEnv).map(([key, value]) => [key, [{ value }]]));
  const redactionValues = collectRedactionValues(selectedMap, templateMap, processMap);
  const safeReport = JSON.parse(redactSecretValues(JSON.stringify(report), redactionValues));
  const canonicalOutput = path.join(repositoryRoot, "artifacts", "env-health", `env-health-${timestamp}.json`);
  const ignoreCheck = spawnSync("git", ["check-ignore", "--quiet", "artifacts/env-health/env-health-generated.json"], {
    cwd: repositoryRoot, encoding: "utf8", windowsHide: true,
  });
  if (ignoreCheck.status !== 0) throw new Error("ENV_HEALTH_ARTIFACT_PATH_NOT_IGNORED");
  const destination = outputDir ? path.resolve(repositoryRoot, outputDir) : path.dirname(canonicalOutput);
  const relativeDestination = path.relative(repositoryRoot, destination);
  if (relativeDestination && relativeDestination !== ".." && !relativeDestination.startsWith(`..${path.sep}`) && !path.isAbsolute(relativeDestination)) {
    const outputIgnoreCheck = spawnSync("git", ["check-ignore", "--quiet", path.join(relativeDestination, `env-health-${timestamp}.json`)], {
      cwd: repositoryRoot, encoding: "utf8", windowsHide: true,
    });
    if (outputIgnoreCheck.status !== 0) throw new Error("ENV_HEALTH_OUTPUT_DIR_NOT_IGNORED");
  }
  fs.mkdirSync(destination, { recursive: true });
  const jsonPath = path.join(destination, `env-health-${timestamp}.json`);
  const markdownPath = path.join(destination, `env-health-${timestamp}.md`);
  fs.writeFileSync(jsonPath, `${JSON.stringify(safeReport, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, redactSecretValues(renderMarkdown(safeReport), redactionValues), "utf8");
  return { report: safeReport, jsonPath, markdownPath, redactionValues };
}

export async function runEnvHealth(options = {}) {
  const { redactionValues: _redactionValues, ...result } = await runEnvHealthInternal(options);
  return result;
}

async function main(argv = process.argv.slice(2), dependencies = {}) {
  let redactionValues = [];
  try {
    const options = parseArgs(argv);
    const result = await runEnvHealthInternal({ ...options, ...dependencies });
    redactionValues = result.redactionValues;
    const output = redactSecretValues(JSON.stringify({
      status: result.report.strictFailed ? "FAIL" : result.report.issues.length ? "PASS_WITH_WARNINGS" : "PASS",
      jsonPath: result.jsonPath,
      markdownPath: result.markdownPath,
      keyCount: result.report.keys.length,
      issueCount: result.report.issues.length,
      probeCount: result.report.probes.length,
    }), redactionValues);
    process.stdout.write(`${output}\n`);
    return result.report.strictFailed ? 1 : 0;
  } catch {
    process.stderr.write(`${redactSecretValues("ENV_HEALTH_EXECUTION_FAILED\n", redactionValues)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
