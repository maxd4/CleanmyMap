import { describe, expect, it } from "vitest";
import { importedPersonalAiProductIdentity, normalizePersonalAiProductIdentity } from "./personal-ai-product-identity";

describe("personal AI product identities", () => {
  it("normalizes provider product aliases to stable identities", () => {
    expect(normalizePersonalAiProductIdentity("Chat GPT")).toBe("openai:assistant-allocation");
    expect(normalizePersonalAiProductIdentity("Codex")).toBe("openai:assistant-allocation");
    expect(normalizePersonalAiProductIdentity("OPENAI API")).toBe("openai:api");
    expect(normalizePersonalAiProductIdentity("OpenAI ChatGPT")).toBe("openai:assistant-allocation");
    expect(normalizePersonalAiProductIdentity("any arbitrary product alias")).toBeNull();
  });

  it("maps imported API and Codex sources to canonical product identities", () => {
    expect(importedPersonalAiProductIdentity("OPENAI", "organization-usage-completions")).toBe("openai:api");
    expect(importedPersonalAiProductIdentity("OTHER", "codex-rollout-jsonl-cumulative-reset")).toBe("openai:assistant-allocation");
    expect(importedPersonalAiProductIdentity("GOOGLE", "usageMetadata")).toBe("google:api");
    expect(importedPersonalAiProductIdentity("MANUAL", null)).toBe("unidentified:manual");
    expect(importedPersonalAiProductIdentity("OTHER", null)).toBe("other:provider");
  });

  it("uses the separate quick-scenario chatbot identity and leaves historical provider-only rows unknown", () => {
    expect(importedPersonalAiProductIdentity("OPENAI", null, { chatbot: "CHATGPT" })).toBe("openai:assistant-allocation");
    expect(importedPersonalAiProductIdentity("OPENAI", "organization-usage-completions")).toBe("openai:api");
    expect(importedPersonalAiProductIdentity("OPENAI", "codex-rollout-jsonl-cumulative-reset")).toBe("openai:assistant-allocation");
    expect(importedPersonalAiProductIdentity("OPENAI", null)).toBeNull();
  });
});
