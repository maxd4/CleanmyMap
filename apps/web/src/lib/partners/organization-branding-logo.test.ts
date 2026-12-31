import { describe, expect, it } from "vitest";
import { detectOrganizationLogoMime, MAX_ORGANIZATION_LOGO_BYTES, validateOrganizationLogoBytes } from "./organization-branding-logo";

describe("organization logo signature validation", () => {
  it("rejects SVG, HTML and unknown signatures even when callers label them as PNG", () => {
    expect(detectOrganizationLogoMime(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(detectOrganizationLogoMime(new TextEncoder().encode("<html>image/png</html>"))).toBeNull();
    expect(detectOrganizationLogoMime(new Uint8Array([0, 1, 2, 3]))).toBeNull();
  });
  it("recognizes supported signatures only when their container footer is present", () => {
    expect(detectOrganizationLogoMime(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]))).toBe("image/jpeg");
    const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,73,69,78,68,174,66,96,130]);
    expect(detectOrganizationLogoMime(png)).toBe("image/png");
    const webp = new Uint8Array([82,73,70,70,4,0,0,0,87,69,66,80]);
    expect(detectOrganizationLogoMime(webp)).toBe("image/webp");
  });

  it("rejects oversized and mislabeled logo uploads before image decoding", async () => {
    expect(await validateOrganizationLogoBytes(new Uint8Array(MAX_ORGANIZATION_LOGO_BYTES + 1), "image/png")).toBeNull();
    expect(await validateOrganizationLogoBytes(new TextEncoder().encode("<svg/>"), "image/png")).toBeNull();
  });
});
