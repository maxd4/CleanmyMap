import { describe, expect, it, vi } from "vitest";
import { hashPrivateAccessCode, isPrivateAccessCodeFormat } from "./private-access-code";

describe("private action access codes", () => {
  it("accepts exactly eight unambiguous uppercase alphanumerics", () => {
    expect(isPrivateAccessCodeFormat("ABCD2345")).toBe(true);
    expect(isPrivateAccessCodeFormat("ABCDO345")).toBe(false);
    expect(isPrivateAccessCodeFormat("abcd2345")).toBe(false);
    expect(isPrivateAccessCodeFormat("ABCD23456")).toBe(false);
  });

  it("stores a keyed, domain-separated HMAC rather than the code", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-server-secret");
    const hash = hashPrivateAccessCode("ABCD2345");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain("ABCD2345");
    expect(hashPrivateAccessCode("ABCD2345")).toBe(hash);
    vi.unstubAllEnvs();
  });
});
