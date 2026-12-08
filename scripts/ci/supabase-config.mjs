#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function argument(name) {
  const prefix = `--${name}=`;
  return process.argv.find((entry) => entry.startsWith(prefix))?.slice(prefix.length);
}

export function setSupabaseSectionEnabled(configText, section, enabled) {
  const escapedSection = section.replaceAll(".", "\\.");
  const headerPattern = new RegExp(`^\\[${escapedSection}\\]$`, "gm");
  const headers = [...String(configText).matchAll(headerPattern)];
  if (headers.length !== 1) throw new Error(`canonical Supabase config must contain exactly one [${section}] section`);

  const header = headers[0];
  const sectionStart = header.index + header[0].length;
  const nextHeader = /^\[/gm;
  nextHeader.lastIndex = sectionStart;
  const next = nextHeader.exec(String(configText));
  const sectionEnd = next ? next.index : String(configText).length;
  const body = String(configText).slice(sectionStart, sectionEnd);
  const enabledPattern = /^[ \t]*enabled[ \t]*=[ \t]*(true|false)[ \t]*\r?$/gm;
  const enabledLines = [...body.matchAll(enabledPattern)];
  if (enabledLines.length !== 1) throw new Error(`canonical Supabase config must contain exactly one enabled flag in [${section}]`);
  if (enabledLines[0][1] === String(enabled)) return String(configText);

  const updatedBody = body.replace(enabledPattern, `enabled = ${enabled}`);
  return `${String(configText).slice(0, sectionStart)}${updatedBody}${String(configText).slice(sectionEnd)}`;
}

export function disableSupabaseMigrationsAndSeed(configText) {
  return setSupabaseSectionEnabled(
    setSupabaseSectionEnabled(configText, "db.migrations", false),
    "db.seed",
    false,
  );
}

export function clerkDomainFromDevelopmentPublishableKey(raw) {
  if (typeof raw !== "string" || !raw.startsWith("pk_test_")) {
    throw new Error("ephemeral Supabase Clerk domain requires a Development publishable key");
  }
  const encoded = raw.slice("pk_test_".length).replace(/\$$/u, "");
  if (!encoded || !/^[A-Za-z0-9_=-]+$/u.test(encoded)) {
    throw new Error("Development publishable key does not encode a Clerk domain");
  }
  let decoded;
  try {
    decoded = Buffer.from(encoded, "base64url").toString("utf8").replace(/\$$/u, "");
  } catch {
    throw new Error("Development publishable key does not encode a Clerk domain");
  }
  let domain;
  try {
    const parsed = new URL(decoded.includes("://") ? decoded : `https://${decoded}`);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("invalid Clerk domain");
    }
    domain = parsed.hostname.toLowerCase();
  } catch {
    throw new Error("Development publishable key does not encode a valid Clerk domain");
  }
  if (!domain.includes(".") || domain === "localhost" || /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(domain)) {
    throw new Error("Development publishable key does not encode a public Clerk domain");
  }
  return domain;
}

export function configureEphemeralClerkDomain(configText, developmentPublishableKey) {
  if (!developmentPublishableKey) return String(configText);
  const domain = clerkDomainFromDevelopmentPublishableKey(developmentPublishableKey);
  const source = String(configText);
  const section = "auth.third_party.clerk";
  const sectionPattern = new RegExp(`^\\[${section.replaceAll(".", "\\.")}\\]$`, "gm");
  const headers = [...source.matchAll(sectionPattern)];
  if (headers.length !== 1) throw new Error(`canonical Supabase config must contain exactly one [${section}] section`);
  const start = headers[0].index + headers[0][0].length;
  const next = /^\[/gmu;
  next.lastIndex = start;
  const end = next.exec(source)?.index ?? source.length;
  const body = source.slice(start, end);
  const domainPattern = /^[ \t]*domain[ \t]*=[ \t]*"[^"]*"[ \t]*\r?$/gmu;
  const domains = [...body.matchAll(domainPattern)];
  if (domains.length !== 1) throw new Error(`canonical Supabase config must contain exactly one domain in [${section}]`);
  const updated = body.replace(domainPattern, `domain = "${domain}"`);
  return `${source.slice(0, start)}${updated}${source.slice(end)}`;
}

async function main() {
  const sourceConfig = argument("source-config");
  const targetConfig = argument("target-config");
  if (!sourceConfig || !targetConfig) {
    console.error("Usage: node supabase-config.mjs --source-config=PATH --target-config=PATH");
    process.exitCode = 2;
    return;
  }
  const config = configureEphemeralClerkDomain(
    disableSupabaseMigrationsAndSeed(await readFile(sourceConfig, "utf8")),
    process.env.CMM_E2E_CLERK_DEV_PUBLISHABLE_KEY,
  );
  await mkdir(dirname(targetConfig), { recursive: true });
  await writeFile(targetConfig, config, "utf8");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error("Unable to prepare an isolated Supabase bootstrap configuration.");
    process.exitCode = 1;
  });
}
