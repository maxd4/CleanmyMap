import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectLinkOpeningPolicyViolations } from "../../scripts/check-link-opening-policy.mjs";
import { classifyLinkOpening, isDownloadRequested, shouldOpenLinkInNewTab } from "./link-opening-policy.mjs";

describe("shared link-opening policy", () => {
  it("classifies protocol-relative URLs, Markdown documents, native handlers and unsafe schemes consistently", () => {
    expect(classifyLinkOpening("//cdn.example.test/readme.markdown?lang=en")).toBe("new-tab");
    expect(classifyLinkOpening("/guides/readme.md#summary")).toBe("new-tab");
    expect(classifyLinkOpening("/profile")).toBe("same-tab");
    expect(classifyLinkOpening("mailto:team@example.test")).toBe("native");
    expect(classifyLinkOpening("javascript:alert(1)")).toBe("other");
    expect(shouldOpenLinkInNewTab("mailto:team@example.test", true)).toBe(false);
    expect(isDownloadRequested(false)).toBe(false);
    expect(isDownloadRequested("")).toBe(true);
  });

  it("uses the same resource classifier for protocol-relative and Markdown links in the static checker", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "cmm-link-policy-"));
    const source = path.join(root, "sample.tsx");
    try {
      await mkdir(root, { recursive: true });
      await writeFile(source, [
        '<a href="//cdn.example.test/guide">External</a>',
        '<Link href="/guides/guide.markdown">Markdown</Link>',
        '<a href="/files/manual.pdf" download={false}>Download intent is false</a>',
        '<a href="mailto:team@example.test" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Email</a>',
      ].join("\n"));

      const violations = await collectLinkOpeningPolicyViolations(root);
      expect(violations).toHaveLength(3);
      expect(violations.join("\n")).toContain("literal external/document resource must open in a new tab");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
