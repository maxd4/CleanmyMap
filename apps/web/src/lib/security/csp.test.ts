import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CaptureModeInitializer } from "../../components/ui/capture-mode-initializer";
import { DisplayModeInitializer } from "../../components/ui/display-mode-initializer";
import {
  CAPTURE_MODE_INITIALIZER_SCRIPT,
  DISPLAY_MODE_INITIALIZER_SCRIPT,
} from "../ui/initializer-scripts";
import {
  buildContentSecurityPolicyReportOnly,
  buildSentryCspReportEndpoint,
} from "./csp";

function parsePolicy(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(";").map((part) => {
      const [directive, ...sources] = part.trim().split(/\s+/);
      return [directive, sources];
    }),
  );
}

describe("CSP report-only contract", () => {
  it("derives Sentry's public CSP report endpoint without accepting a private DSN", () => {
    const protocol = ["https", ":"].join("");
    const publicKey = "fixture_public_key";
    const publicDsn = [protocol, "//", publicKey, "@o123.ingest.sentry.io/456"].join("");
    const selfHostedDsn = [protocol, "//", publicKey, "@self-hosted.example/sentry/456"].join("");
    const privateDsn = [
      protocol,
      "//",
      publicKey,
      ":",
      "fixture_private_value",
      "@",
      "o123.ingest.sentry.io/456",
    ].join("");
    const ingestEndpoint = [
      protocol,
      "//o123.ingest.sentry.io/api/456/csp-report/?sentry_key=",
      publicKey,
    ].join("");
    const selfHostedEndpoint = [
      protocol,
      "//self-hosted.example/sentry/api/456/csp-report/?sentry_key=",
      publicKey,
    ].join("");

    expect(buildSentryCspReportEndpoint(publicDsn)).toBe(ingestEndpoint);
    expect(buildSentryCspReportEndpoint(selfHostedDsn)).toBe(
      selfHostedEndpoint,
    );
    expect(buildSentryCspReportEndpoint(privateDsn)).toBeUndefined();
    expect(
      buildContentSecurityPolicyReportOnly({ NEXT_PUBLIC_SENTRY_DSN: privateDsn }),
    ).not.toContain("report-uri");
    expect(buildSentryCspReportEndpoint("not-a-dsn")).toBeUndefined();
  });

  it("publishes the Sentry CSP report-uri from the public DSN", () => {
    const protocol = ["https", ":"].join("");
    const publicKey = "fixture_public_key";
    const publicDsn = [protocol, "//", publicKey, "@o123.ingest.sentry.io/456"].join("");
    const policy = buildContentSecurityPolicyReportOnly({
      NEXT_PUBLIC_SENTRY_DSN: publicDsn,
    });
    const directives = parsePolicy(policy);
    const expectedEndpoint = [
      protocol,
      "//o123.ingest.sentry.io/api/456/csp-report/?sentry_key=",
      publicKey,
    ].join("");

    expect(directives.get("report-uri")).toEqual([expectedEndpoint]);
    expect(policy).not.toContain("report-sample");
    expect(policy).not.toContain("fixture_private_value");
  });

  it("contains the required restrictive directives without an all-origins wildcard", () => {
    const policy = buildContentSecurityPolicyReportOnly({});
    const directives = parsePolicy(policy);

    for (const directive of [
      "default-src",
      "script-src",
      "style-src",
      "connect-src",
      "img-src",
      "font-src",
      "frame-src",
      "object-src",
      "base-uri",
      "frame-ancestors",
      "form-action",
    ]) {
      expect(directives.has(directive)).toBe(true);
    }

    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("form-action")).toEqual(["'self'"]);
    expect(policy).not.toContain("'nonce-");
    expect(policy).not.toMatch(/(?:^|\s)(?:https?:|wss?:|\*)(?:\s|;|$)/);
    expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
    expect(directives.get("script-src")).not.toContain("'unsafe-inline'");
    expect(directives.has("report-uri")).toBe(false);
    expect(directives.get("script-src")).toContain("https://va.vercel-scripts.com");
    expect(directives.get("script-src")).toContain("https://eu-assets.i.posthog.com");
    expect(directives.get("connect-src")).toEqual(
      expect.arrayContaining([
        "https://eu.i.posthog.com",
        "https://eu-assets.i.posthog.com",
      ]),
    );
    expect(directives.get("img-src")).toEqual(
      expect.arrayContaining([
        "https://*.tile.openstreetmap.fr",
        "https://*.basemaps.cartocdn.com",
      ]),
    );
  });

  it("hashes the exact static initializer bytes rendered by both script components", () => {
    const policy = buildContentSecurityPolicyReportOnly({});
    const scriptSources = parsePolicy(policy).get("script-src") ?? [];
    const cases = [
      [DisplayModeInitializer, DISPLAY_MODE_INITIALIZER_SCRIPT],
      [CaptureModeInitializer, CAPTURE_MODE_INITIALIZER_SCRIPT],
    ] as const;

    for (const [component, script] of cases) {
      const digest = createHash("sha256").update(script, "utf8").digest("base64");
      expect(scriptSources).toContain(`'sha256-${digest}'`);
      expect(renderToStaticMarkup(createElement(component))).toContain(script);
    }
  });

  it("derives exact build-time service origins and Supabase realtime", () => {
    const policy = buildContentSecurityPolicyReportOnly({
      CLERK_DOMAIN: "tenant.clerk.com",
      NEXT_PUBLIC_CLERK_PROXY_URL: "https://clerk-proxy.example.test/clerk",
      NEXT_PUBLIC_POSTHOG_HOST: "https://analytics.example.test",
      NEXT_PUBLIC_SENTRY_DSN: "https://example.ingest.sentry.test/42",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    });
    const directives = parsePolicy(policy);

    expect(directives.get("connect-src")).toEqual(
      expect.arrayContaining([
        "https://tenant.clerk.com",
        "https://clerk-proxy.example.test",
        "https://analytics.example.test",
        "https://example.ingest.sentry.test",
        "https://project.supabase.co",
        "wss://project.supabase.co",
      ]),
    );
    expect(directives.get("script-src")).toContain("https://tenant.clerk.com");
    expect(directives.get("frame-src")).toContain("https://tenant.clerk.com");
    expect(directives.get("img-src")).toContain("https://project.supabase.co");
  });

  it("allows only the regional PostHog asset host to load scripts", () => {
    const eu = parsePolicy(
      buildContentSecurityPolicyReportOnly({ NEXT_PUBLIC_POSTHOG_REGION: "eu" }),
    );
    const us = parsePolicy(
      buildContentSecurityPolicyReportOnly({ NEXT_PUBLIC_POSTHOG_REGION: "us" }),
    );
    const custom = parsePolicy(
      buildContentSecurityPolicyReportOnly({
        NEXT_PUBLIC_POSTHOG_HOST: "https://analytics.example.test",
      }),
    );

    expect(eu.get("script-src")).toContain("https://eu-assets.i.posthog.com");
    expect(eu.get("script-src")).not.toContain("https://us-assets.i.posthog.com");
    expect(us.get("script-src")).toContain("https://us-assets.i.posthog.com");
    expect(us.get("script-src")).not.toContain("https://eu-assets.i.posthog.com");
    expect(custom.get("script-src")).not.toContain("https://eu-assets.i.posthog.com");
    expect(custom.get("script-src")).not.toContain("https://us-assets.i.posthog.com");
  });

  it("keeps the production Clerk origin explicitly allowlisted", () => {
    const policy = buildContentSecurityPolicyReportOnly({
      CLERK_DOMAIN: "clerk.cleanmymap.fr",
    });
    const directives = parsePolicy(policy);

    for (const directive of ["script-src", "connect-src", "frame-src"]) {
      expect(directives.get(directive)).toContain("https://clerk.cleanmymap.fr");
    }
  });

  it("keeps the Next header in Report-Only mode and does not add enforcement", () => {
    const nextConfig = readFileSync(new URL("../../../next.config.ts", import.meta.url), "utf8");

    expect(nextConfig).toContain("Content-Security-Policy-Report-Only");
    expect(nextConfig).not.toContain('key: "Content-Security-Policy"');
    expect(nextConfig).not.toContain("force-dynamic");
    expect(nextConfig).not.toContain("report-sample");
  });

  it("restricts CleanMyMap resources to the same origin", () => {
    const nextConfig = readFileSync(new URL("../../../next.config.ts", import.meta.url), "utf8");

    expect(nextConfig).toContain(
      '{ key: "Cross-Origin-Resource-Policy", value: "same-origin" }',
    );
    expect(nextConfig).not.toContain(
      '{ key: "Cross-Origin-Resource-Policy", value: "same-site" }',
    );
  });

  it("keeps remote image optimization and SVG pass-through disabled", () => {
    const nextConfig = readFileSync(new URL("../../../next.config.ts", import.meta.url), "utf8");

    expect(nextConfig).toMatch(/remotePatterns:\s*\[\s*\]/);
    expect(nextConfig).not.toContain("dangerouslyAllowSVG: true");
  });
});
