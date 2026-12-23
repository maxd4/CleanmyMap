import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(LIB_DIR, "../..");

function parseTemplateKeys(source: string): string[] {
  return source
    .split(/\r?\n/)
    .map((line) => line.trim().match(/^([A-Z][A-Z0-9_]*)=/)?.[1])
    .filter((key): key is string => Boolean(key));
}

function parseSchemaKeys(source: string): string[] {
  const schemaSource = source.slice(
    source.indexOf("const envSchema"),
    source.indexOf("const candidate"),
  );
  return [...schemaSource.matchAll(/^\s*([A-Z][A-Z0-9_]*):/gm)].map(
    ([, key]) => key,
  );
}

function parseProcessEnvTypeKeys(source: string): string[] {
  return [...source.matchAll(/^\s*([A-Z][A-Z0-9_]*)(?:\?|):/gm)].map(
    ([, key]) => key,
  );
}

function listSourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    if (entry.startsWith(".next") || ["node_modules", "coverage", "coverage-current", "artifacts", ".artifacts", "backups", "tmp"].includes(entry)) continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      files.push(...listSourceFiles(path));
      continue;
    }
    if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry)) files.push(path);
  }
  return files;
}

function collectStaticProcessEnvKeys(): Set<string> {
  const keys = new Set<string>();
  const pattern = /process\.env(?:\.([A-Z][A-Z0-9_]*)|\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\])/g;
  for (const file of listSourceFiles(APP_DIR)) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(pattern)) {
      keys.add(match[1] ?? match[2]);
    }
  }
  return keys;
}

async function loadEnv(overrides: Record<string, string>, nodeEnvironment = "test") {
  const schemaKeys = parseSchemaKeys(readFileSync(join(LIB_DIR, "env.ts"), "utf8"));
  const previousValues = new Map(schemaKeys.map((key) => [key, process.env[key]]));
  const previousNodeEnvironment = process.env.NODE_ENV;

  for (const key of schemaKeys) delete process.env[key];
  Reflect.set(process.env, "NODE_ENV", nodeEnvironment);
  Object.assign(process.env, overrides);
  vi.resetModules();

  try {
    return await import("./env");
  } finally {
    for (const key of schemaKeys) {
      const previous = previousValues.get(key);
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
    if (previousNodeEnvironment === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", previousNodeEnvironment);
    vi.resetModules();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

const EXECUTION_ENV_KEYS = new Set([
  "CI",
  "CODESPACES",
  "CLEANMYMAP_SHEET_URL",
  "DATABASE_URL",
  // Fast-check seed and shrink path configure deterministic property tests only.
  "FC_PATH",
  "FC_SEED",
  "GIT_COMMIT_SHA",
  "NODE_ENV",
  "PORT",
  "POSTGRES_URL_NON_POOLING",
  "SENTRY_CLI_BIN",
  "SUPABASE_ACCESS_TOKEN",
  "SUPABASE_DB_URL",
  "VERCEL",
  "VERCEL_ENV",
  "VERCEL_GIT_COMMIT_SHA",
  "VERCEL_GIT_PREVIOUS_SHA",
  // Read only by the Vercel deployment preflight; it is not application runtime configuration.
  "VERCEL_PLAN",
]);

describe("env configuration", { timeout: 30_000 }, () => {
  it("normalizes optional URLs and trims empty values", async () => {
    const { env } = await loadEnv({
      NEXT_PUBLIC_APP_URL: " localhost ",
      NEXT_PUBLIC_SUPABASE_URL: "127.0.0.1:54321",
      NEXT_PUBLIC_POSTHOG_HOST: "metrics.example.test",
      NEXT_PUBLIC_SENTRY_DSN: "",
      UPSTASH_REDIS_REST_URL: "https://redis.example.test",
    });

    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost");
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("http://127.0.0.1:54321");
    expect(env.NEXT_PUBLIC_POSTHOG_HOST).toBe("https://metrics.example.test");
    expect(env.NEXT_PUBLIC_SENTRY_DSN).toBeUndefined();
    expect(env.NEXT_PUBLIC_APP_URL).toBeDefined();
    expect(env.UPSTASH_REDIS_REST_URL).toBe("https://redis.example.test");
  });

  it("normalizes boolean strings, accepts empty optionals, and rejects invalid booleans", async () => {
    const { env } = await loadEnv({
      NEXT_PUBLIC_ENABLE_SUPABASE_CHAT_REALTIME: " TRUE ",
      CLERK_IS_SATELLITE: "1",
      CLERK_SATELLITE_AUTO_SYNC: "false",
      VISION_TRAINING_ENABLED: "0",
      ALLOW_LOCAL_FILE_STORE_FALLBACK: "",
    });

    expect(env.NEXT_PUBLIC_ENABLE_SUPABASE_CHAT_REALTIME).toBe(true);
    expect(env.CLERK_IS_SATELLITE).toBe(true);
    expect(env.CLERK_SATELLITE_AUTO_SYNC).toBe(false);
    expect(env.VISION_TRAINING_ENABLED).toBe(false);
    expect(env.ALLOW_LOCAL_FILE_STORE_FALLBACK).toBeUndefined();

    await expect(loadEnv({ CMM_DISABLE_DEV_AUTH_BYPASS: "yes" })).rejects.toThrow(
      "Invalid environment configuration: CMM_DISABLE_DEV_AUTH_BYPASS",
    );
  });

  it("requires HTTPS for funding URLs and valid email and enum values", async () => {
    expect((await loadEnv({ FUNDING_ONPARTICIPE_URL: "https://funding.example.test/path" })).env.FUNDING_ONPARTICIPE_URL)
      .toBe("https://funding.example.test/path");
    await expect(loadEnv({ FUNDING_ONPARTICIPE_URL: "http://funding.example.test" })).rejects.toThrow(
      "Invalid environment configuration: FUNDING_ONPARTICIPE_URL",
    );
    await expect(loadEnv({ CONTACT_EMAIL: "invalid-email" })).rejects.toThrow(
      "Invalid environment configuration: CONTACT_EMAIL",
    );
    await expect(loadEnv({ NEXT_PUBLIC_POSTHOG_REGION: "ca" })).rejects.toThrow(
      "Invalid environment configuration: NEXT_PUBLIC_POSTHOG_REGION",
    );
  });

  it("uses production URL defaults and reports sorted invalid field names", async () => {
    const production = await loadEnv({}, "production");
    expect(production.env.NEXT_PUBLIC_APP_URL).toBeUndefined();
    expect((await loadEnv({ NEXT_PUBLIC_APP_URL: "https://app.example.test" }, "production")).env.NEXT_PUBLIC_APP_URL)
      .toBe("https://app.example.test");

    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(loadEnv({
      CONTACT_EMAIL: "bad-contact",
      CREATOR_INBOX_EMAIL: "bad-inbox",
    })).rejects.toThrow("Invalid environment configuration: CONTACT_EMAIL, CREATOR_INBOX_EMAIL");
    expect(errorLog).toHaveBeenCalledWith("Invalid environment configuration", {
      invalidFields: ["CONTACT_EMAIL", "CREATOR_INBOX_EMAIL"],
    });
  });

  it("checks configured strings after trimming", async () => {
    const { isConfigured } = await loadEnv({});
    expect(isConfigured(" configured ")).toBe(true);
    expect(isConfigured("  ")).toBe(false);
    expect(isConfigured(undefined)).toBe(false);
  });

  it("does not embed production Supabase defaults", () => {
    const source = readFileSync(new URL("./env.ts", import.meta.url), "utf8");

    expect(source).not.toContain("https://mgvmuambbxmmkrjjlryo.supabase.co");
    expect(source).not.toContain("sb_publishable_2ZvYS31hhXeWkIGVaaPyMA_qzdutOI4");
  });

  it("does not embed a fallback Clerk publishable key", () => {
    const source = readFileSync(new URL("./env.ts", import.meta.url), "utf8");

    expect(source).not.toContain("LOCAL_DEV_CLERK_PUBLISHABLE_KEY");
    expect(source).not.toMatch(/pk_(?:test|live)_[A-Za-z0-9_-]{20,}/);
  });

  it("keeps the local template and runtime schema in lockstep", () => {
    const template = readFileSync(join(APP_DIR, ".env.local.example"), "utf8");
    const envSource = readFileSync(join(LIB_DIR, "env.ts"), "utf8");
    const typeSource = readFileSync(
      join(APP_DIR, "src", "types", "env.d.ts"),
      "utf8",
    );
    const templateKeys = new Set(parseTemplateKeys(template));
    const schemaKeys = new Set(parseSchemaKeys(envSource));
    const processEnvTypeKeys = new Set(parseProcessEnvTypeKeys(typeSource));

    expect([...templateKeys].sort()).toEqual([...schemaKeys].sort());
    expect([...schemaKeys].filter((key) => !processEnvTypeKeys.has(key))).toEqual(
      [],
    );
  });

  it("covers every static process.env key or classifies it as execution-only", () => {
    const envSource = readFileSync(join(LIB_DIR, "env.ts"), "utf8");
    const schemaKeys = new Set(parseSchemaKeys(envSource));
    const uncovered = [...collectStaticProcessEnvKeys()]
      .filter((key) => !schemaKeys.has(key) && !EXECUTION_ENV_KEYS.has(key))
      .sort();

    expect(uncovered).toEqual([]);
  });

  it("uses the local template for Vercel sync and keeps forbidden env files absent", () => {
    const syncSource = readFileSync(
      join(APP_DIR, "scripts", "vercel-sync-env.mjs"),
      "utf8",
    );

    expect(syncSource).toContain('resolve(cwd, ".env.local.example")');
    expect(syncSource).not.toContain('resolve(cwd, ".env.example")');
    for (const filename of [
      ".env.example",
      ".env.development",
      ".env.production",
      ".env.preview",
    ]) {
      expect(existsSync(join(APP_DIR, filename))).toBe(false);
    }
  });
});
