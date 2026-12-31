import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

describe("Next.js security headers", () => {
  it("adds the required security headers to every route", async () => {
    const rules = await nextConfig.headers?.();
    const rootRule = rules?.find((rule) => rule.source === "/:path*");
    if (!rootRule) throw new Error("Missing global Next.js headers rule");

    const headers = new Map(rootRule.headers.map(({ key, value }) => [key, value]));
    expect(headers.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload",
    );
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("keeps production browser maps enabled for the private Sentry upload pipeline", () => {
    expect(nextConfig.productionBrowserSourceMaps).toBe(true);
  });
});
