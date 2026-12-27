import { describe, expect, it, vi } from "vitest";
import { isPublicIpAddress } from "./network-address-policy";
import { createServerOutboundRequester } from "./server-outbound-request";

const ok = (body = "ok") => ({ status: 200, headers: new Headers(), body: new TextEncoder().encode(body) });
const publicDns = async () => [{ address: "93.184.216.34", family: 4 as const }];

describe("server outbound request policy", () => {
  it("classifies public and special-use IPv4/IPv6 addresses", () => {
    expect(isPublicIpAddress("93.184.216.34")).toBe(true);
    expect(isPublicIpAddress("2606:4700:4700::1111")).toBe(true);
    for (const address of [
      "0.1.2.3", "10.1.2.3", "100.64.0.1", "192.0.2.5", "198.18.0.2", "224.0.0.1",
      "::1", "::ffff:7f00:1", "fc00::1", "fe90::1", "2001:db8::1", "3fff::1",
    ]) {
      expect(isPublicIpAddress(address), address).toBe(false);
    }
  });

  it("pins the transport to the public address resolved for the allowed host", async () => {
    const transport = vi.fn(async () => ok());
    const response = await createServerOutboundRequester({ resolve: publicDns, transport })("https://img.clerk.com/avatar.png", {
      allowedHosts: ["img.clerk.com"], maxBytes: 1024, timeoutMs: 1000,
    });

    expect(await response.text()).toBe("ok");
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({
      url: expect.objectContaining({ hostname: "img.clerk.com" }),
      address: { address: "93.184.216.34", family: 4 },
      timeoutMs: expect.any(Number),
      maxBytes: 1024,
    }));
  });

  it.each([
    "http://img.clerk.com/avatar.png",
    "https://img.clerk.com:444/avatar.png",
    "https://img.clerk.com.evil.test/avatar.png",
    "https://127.0.0.1/avatar.png",
    "https://[::1]/avatar.png",
  ])("rejects an unauthorized URL before DNS or transport: %s", async (url) => {
    const resolve = vi.fn(publicDns);
    const transport = vi.fn(async () => ok());
    await expect(createServerOutboundRequester({ resolve, transport })(url, {
      allowedHosts: ["img.clerk.com"], maxBytes: 1024, timeoutMs: 1000,
    })).rejects.toThrow();
    expect(resolve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects URL credentials before DNS or transport", async () => {
    const url = new URL("https://img.clerk.com/avatar.png");
    url.username = "user";
    url.password = "pass";
    const resolve = vi.fn(publicDns);
    const transport = vi.fn(async () => ok());
    await expect(createServerOutboundRequester({ resolve, transport })(url, {
      allowedHosts: ["img.clerk.com"], maxBytes: 1024, timeoutMs: 1000,
    })).rejects.toThrow();
    expect(resolve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    { address: "127.0.0.1", family: 4 as const },
    { address: "169.254.169.254", family: 4 as const },
    { address: "::ffff:7f00:1", family: 6 as const },
    { address: "fd00::1", family: 6 as const },
  ])("rejects a private DNS answer before connecting: $address", async (address) => {
    const transport = vi.fn(async () => ok());
    await expect(createServerOutboundRequester({ resolve: async () => [address], transport })("https://img.clerk.com/avatar.png", {
      allowedHosts: ["img.clerk.com"], maxBytes: 1024, timeoutMs: 1000,
    })).rejects.toThrow("Résolution DNS sortante non publique.");
    expect(transport).not.toHaveBeenCalled();
  });

  it("bounds DNS resolution before any transport attempt", async () => {
    const transport = vi.fn(async () => ok());
    await expect(createServerOutboundRequester({
      resolve: () => new Promise(() => undefined),
      transport,
    })("https://img.clerk.com/avatar.png", {
      allowedHosts: ["img.clerk.com"], maxBytes: 1024, timeoutMs: 5,
    })).rejects.toThrow("Délai de résolution DNS dépassé.");
    expect(transport).not.toHaveBeenCalled();
  });

  it("resolves and validates each allowed redirect and strips credentials across origins", async () => {
    let firstAuthorization: string | null = null;
    const transport = vi.fn(async (input: { headers: Headers }) => {
      if (transport.mock.calls.length === 1) {
        firstAuthorization = input.headers.get("authorization");
        return { status: 302, headers: new Headers({ location: "https://images.clerk.dev/avatar.png" }), body: new Uint8Array() };
      }
      return ok("image");
    });
    const resolve = vi.fn(publicDns);
    const response = await createServerOutboundRequester({ resolve, transport })("https://img.clerk.com/avatar.png", {
      allowedHosts: ["img.clerk.com", "images.clerk.dev"],
      headers: { authorization: "Bearer secret", cookie: "session=secret" },
      maxBytes: 1024, timeoutMs: 1000, maxRedirects: 1,
    });

    expect(await response.text()).toBe("image");
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(firstAuthorization).toBe("Bearer secret");
    expect(transport.mock.calls[1]?.[0].headers.get("authorization")).toBeNull();
    expect(transport.mock.calls[1]?.[0].headers.get("cookie")).toBeNull();
  });

  it("uses one absolute timeout budget across DNS and redirects", async () => {
    let now = 1_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    const resolve = vi.fn(async () => {
      if (resolve.mock.calls.length === 2) now += 7;
      return publicDns();
    });
    const transport = vi.fn(async (input: { timeoutMs: number }) => {
      if (transport.mock.calls.length === 1) {
        now += 4;
        return { status: 302, headers: new Headers({ location: "https://images.clerk.dev/avatar.png" }), body: new Uint8Array() };
      }
      return ok(String(input.timeoutMs));
    });

    try {
      await expect(createServerOutboundRequester({ resolve, transport })("https://img.clerk.com/avatar.png", {
        allowedHosts: ["img.clerk.com", "images.clerk.dev"],
        maxBytes: 1024,
        timeoutMs: 10,
        maxRedirects: 1,
      })).rejects.toThrow("Délai total de requête sortante dépassé.");
    } finally {
      nowSpy.mockRestore();
    }

    expect(resolve).toHaveBeenCalledTimes(2);
    expect(transport).toHaveBeenCalledOnce();
    expect(transport.mock.calls[0]?.[0].timeoutMs).toBeGreaterThan(0);
    expect(transport.mock.calls[0]?.[0].timeoutMs).toBeLessThanOrEqual(10);
  });

  it("blocks redirects outside the allowlist and oversized bodies", async () => {
    const transport = vi.fn().mockResolvedValue({
      status: 302, headers: new Headers({ location: "https://attacker.test/collect" }), body: new Uint8Array(),
    });
    await expect(createServerOutboundRequester({ resolve: publicDns, transport })("https://img.clerk.com/avatar.png", {
      allowedHosts: ["img.clerk.com"], maxBytes: 1024, timeoutMs: 1000, maxRedirects: 2,
    })).rejects.toThrow("Hôte sortant non autorisé.");
    expect(transport).toHaveBeenCalledTimes(1);

    await expect(createServerOutboundRequester({ resolve: publicDns, transport: async () => ({ ...ok("large"), status: 200 }) })("https://img.clerk.com/avatar.png", {
      allowedHosts: ["img.clerk.com"], maxBytes: 2, timeoutMs: 1000,
    })).rejects.toThrow("Réponse sortante trop volumineuse.");
  });
});
