import { describe, expect, it } from "vitest";
import { isQaPreviewAllowed } from "./qa-preview-policy";

const loopbackHeaders = (host = "127.0.0.1:3000", extra: Record<string, string> = {}) => {
  const values = new Map(Object.entries({ host, ...extra }));
  return { get: (name: string) => values.get(name.toLowerCase()) ?? null };
};
const localEnvironment = { CMM_QA_PREVIEWS: "1", CMM_QA_BIND_HOST: "127.0.0.1", HOSTNAME: "127.0.0.1" };

describe("QA preview access policy", () => {
  it("allows explicit local previews in dev and local next start production mode", () => {
    expect(isQaPreviewAllowed({ ...localEnvironment, NODE_ENV: "development" }, loopbackHeaders())).toBe(true);
    expect(isQaPreviewAllowed({ ...localEnvironment, NODE_ENV: "production" }, loopbackHeaders())).toBe(true);
    expect(isQaPreviewAllowed(localEnvironment, loopbackHeaders("localhost:3000"))).toBe(true);
  });

  it("denies missing opt-in, non-loopback hosts, proxy headers, and deployed environments", () => {
    expect(isQaPreviewAllowed({}, loopbackHeaders())).toBe(false);
    expect(isQaPreviewAllowed({ ...localEnvironment, CMM_QA_PREVIEWS: "true" }, loopbackHeaders())).toBe(false);
    expect(isQaPreviewAllowed({ ...localEnvironment }, loopbackHeaders("example.com"))).toBe(false);
    expect(isQaPreviewAllowed(localEnvironment, loopbackHeaders("127.0.0.1", { "x-forwarded-host": "example.com" }))).toBe(false);
    expect(isQaPreviewAllowed(localEnvironment, loopbackHeaders("127.0.0.1", { "x-forwarded-proto": "https" }))).toBe(false);
    expect(isQaPreviewAllowed(localEnvironment, loopbackHeaders("127.0.0.1", { "x-forwarded-for": "203.0.113.8" }))).toBe(false);
    expect(isQaPreviewAllowed(localEnvironment, loopbackHeaders("127.0.0.1", { "x-forwarded-for": "127.999.0.1" }))).toBe(false);
    expect(isQaPreviewAllowed({ ...localEnvironment, VERCEL: "1" }, loopbackHeaders())).toBe(false);
    expect(isQaPreviewAllowed({ ...localEnvironment, K_SERVICE: "web" }, loopbackHeaders())).toBe(false);
    expect(isQaPreviewAllowed({ ...localEnvironment, HOSTNAME: "0.0.0.0" }, loopbackHeaders())).toBe(false);
  });
});
