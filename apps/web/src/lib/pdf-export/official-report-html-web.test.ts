import { describe, expect, it } from "vitest";
import { buildWebReportHtml } from "./official-report-html-web";
import type { PdfReportPayload } from "./simple-pdf";

type VerifiedBranding = NonNullable<NonNullable<PdfReportPayload["data"]["verifiedOrganizationBranding"]>[number]>;

function payloadWithVerifiedBranding(brand: VerifiedBranding): PdfReportPayload {
  return {
    title: "Report", rubrique: "reporting", periode: "full_history", organizationType: "single_action",
    data: { chapters: [{ id: "summary", title: "Summary" }], verifiedOrganizationBranding: [brand] },
  };
}

describe("verified branding in report HTML", () => {
  it("renders the snapshotted logo and escapes organization controlled text", () => {
    const payload = payloadWithVerifiedBranding({
        organizationId: "11111111-1111-4111-8111-111111111111", kind: "verified_organizer", organizationName: '<img src=x onerror="alert(1)">',
        logoDataUrl: "data:image/png;base64,iVBORw0KGgo=", logoMime: "image/png", version: 2,
        websiteHttps: "https://example.test/", publicContact: { email: "public@example.test" }, socialLinks: { instagram: "https://example.test/social" },
    });
    const html = buildWebReportHtml(payload, "Report", "2026-12-31T00:00:00.000Z");
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(html).toContain("public@example.test");
    expect(html).toContain("instagram");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain('<img src=x onerror="alert(1)">');
  });
  it("does not render a malformed external logo as an image", () => {
    const payload = payloadWithVerifiedBranding({
        organizationId: "11111111-1111-4111-8111-111111111111", kind: "verified_organizer",
        organizationName: "Verified", logoDataUrl: "https://attacker.test/logo.png", logoMime: "image/png", version: 1,
        websiteHttps: null, publicContact: {}, socialLinks: {},
    });
    expect(buildWebReportHtml(payload, "Report", "2026-12-31T00:00:00.000Z")).toContain('src=""');
  });

  it("keeps hostile verified branding values inside escaped text and attribute contexts", () => {
    const hostileUrl = 'https://example.test/" onerror="alert(1)';
    const payload = payloadWithVerifiedBranding({
        organizationId: "11111111-1111-4111-8111-111111111111", kind: "verified_organizer",
        organizationName: '<img src=x onerror="alert(1)">',
        logoDataUrl: "data:image/svg+xml;base64,PHN2Zz4=", logoMime: "image/png", version: 3,
        websiteHttps: hostileUrl,
        publicContact: { label: '<style>body{background:url(javascript:alert(2))}</style>', email: "verified@example.test" },
        socialLinks: { instagram: hostileUrl },
    });

    const html = buildWebReportHtml(payload, "Report", "2026-12-31T00:00:00.000Z");

    expect(html).toContain('src=""');
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;style&gt;body{background:url(javascript:alert(2))}&lt;/style&gt;");
    expect(html).toContain('href="https://example.test/&quot; onerror=&quot;alert(1)"');
    expect(html).not.toContain('<style>body{background:url(javascript:alert(2))}</style>');
    expect(html).not.toContain('onerror="alert(1)"');
  });
});
