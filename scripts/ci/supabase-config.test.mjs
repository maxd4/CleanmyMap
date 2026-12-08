import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  clerkDomainFromDevelopmentPublishableKey,
  configureEphemeralClerkDomain,
  disableSupabaseMigrationsAndSeed,
  setSupabaseSectionEnabled,
} from "./supabase-config.mjs";

const canonicalConfig = await readFile(new URL("../../apps/web/supabase/config.toml", import.meta.url), "utf8");

test("isolated bootstrap config disables only application migrations and seed", () => {
  const bootstrap = disableSupabaseMigrationsAndSeed(canonicalConfig);
  assert.match(bootstrap, /\[db\.migrations\][\s\S]*?enabled = false/u);
  assert.match(bootstrap, /\[db\.seed\][\s\S]*?enabled = false/u);
  assert.match(bootstrap, /\[api\][\s\S]*?enabled = true/u);
  assert.match(bootstrap, /^project_id = "web"$/mu);
});

test("database initialization can be restored by the canonical reset configuration", () => {
  const bootstrap = disableSupabaseMigrationsAndSeed(canonicalConfig);
  const resetConfig = setSupabaseSectionEnabled(
    setSupabaseSectionEnabled(bootstrap, "db.migrations", true),
    "db.seed",
    true,
  );
  assert.equal(resetConfig, canonicalConfig);
});

test("bootstrap config fails closed for missing, duplicate or malformed section flags", () => {
  assert.throws(() => setSupabaseSectionEnabled("[db]\n", "db.migrations", false), /exactly one/u);
  assert.throws(() => setSupabaseSectionEnabled("[db.migrations]\nenabled = true\nenabled = true\n", "db.migrations", false), /exactly one enabled flag/u);
  assert.throws(() => setSupabaseSectionEnabled("[db.migrations]\n", "db.migrations", false), /exactly one enabled flag/u);
});

test("ephemeral Supabase trusts the Clerk Development issuer decoded from its publishable key only", () => {
  const host = "e2e-project.clerk.accounts.dev";
  const key = `pk_test_${Buffer.from(`${host}$`).toString("base64url")}$`;
  assert.equal(clerkDomainFromDevelopmentPublishableKey(key), host);
  const configured = configureEphemeralClerkDomain(canonicalConfig, key);
  assert.match(configured, /\[auth\.third_party\.clerk\][\s\S]*?domain = "e2e-project\.clerk\.accounts\.dev"/u);
  assert.match(canonicalConfig, /domain = "clerk\.cleanmymap\.fr"/u);
  assert.match(configured, /\[auth\.third_party\.firebase\][\s\S]*?# project_id = "my-firebase-project"/u);
  assert.equal(configureEphemeralClerkDomain(canonicalConfig, undefined), canonicalConfig);
});

test("ephemeral Clerk issuer configuration rejects live keys and malformed domains", () => {
  assert.throws(() => clerkDomainFromDevelopmentPublishableKey("invalid"), /Development publishable key/u);
  const malformed = `pk_test_${Buffer.from("https://bad.example/path$").toString("base64url")}$`;
  assert.throws(() => configureEphemeralClerkDomain(canonicalConfig, malformed), /valid Clerk domain/u);
  assert.throws(() => configureEphemeralClerkDomain("[auth.third_party.clerk]\nenabled = true\n", `pk_test_${Buffer.from("e2e-project.clerk.accounts.dev$").toString("base64url")}$`), /exactly one domain/u);
});
