import { describe, expect, it } from "vitest";
import { detectPersonalAiFileFormat } from "./personal-ai-unified-import";

function localFile(name: string, content: string): File {
  const text = async () => content;
  return { name, size: new TextEncoder().encode(content).length, text, slice: () => ({ text }) } as unknown as File;
}

describe("local consumption format detection", () => {
  it("routes redacted exports and explicitly identified nested inference traces", async () => {
    await expect(detectPersonalAiFileFormat(localFile("export.json", '{"schema":"cmm-physical-inferences-v1","records":[]}'))).resolves.toEqual({ format: "inference" });
    await expect(detectPersonalAiFileFormat(localFile("trace.jsonl", '{"type":"session"}\n{"payload":{"inference_call":{"inference_call_id":"call-1"}}}'))).resolves.toEqual({ format: "inference" });
  });
  it("routes daily reports without guessing an unknown application", async () => {
    await expect(detectPersonalAiFileFormat(localFile("daily.json", '{"daily":[{"agent":"codex"}]}'))).resolves.toEqual({ format: "ccusage", agent: "codex" });
    await expect(detectPersonalAiFileFormat(localFile("daily.json", '{"daily":[{"agents":[]}]}'))).resolves.toEqual({ format: "ccusage", agent: "all" });
    await expect(detectPersonalAiFileFormat(localFile("daily.json", '{"daily":[{}]}'))).resolves.toEqual({ format: "ccusage", agent: undefined });
  });
  it("delegates supported provider formats and rejects unsupported extensions", async () => {
    for (const name of ["invoice.pdf", "usage.csv", "provider.json", "rollout.jsonl"]) {
      await expect(detectPersonalAiFileFormat(localFile(name, "{}"))).resolves.toEqual({ format: "provider" });
    }
    await expect(detectPersonalAiFileFormat(localFile("file.exe", ""))).rejects.toThrow("UNSUPPORTED_FILE");
  });
});
