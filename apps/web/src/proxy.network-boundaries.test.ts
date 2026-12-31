import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@clerk/nextjs/server", () => {
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from("local-dev.clerk.accounts.dev$").toString("base64")}`;
  process.env.CLERK_SECRET_KEY = "sk_test_local_dev_secret";
  return { clerkMiddleware: () => async () => new Response(null) };
});

import { getSeoHttpRedirectResponse } from "./proxy";

describe("proxy network boundaries", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not use a forged Host or X-Forwarded-Host as a redirect origin", () => {
    vi.stubEnv("HOSTNAME", "0.0.0.0");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://cleanmymap.example");
    const request = new NextRequest("https://attacker.example/prints/report", {
      headers: { host: "attacker.example", "x-forwarded-host": "redirect.attacker.example" },
    });

    const response = getSeoHttpRedirectResponse(request);
    expect(response?.headers.get("location")).toMatch(/^https:\/\/cleanmymap\.example\//);
  });
});
