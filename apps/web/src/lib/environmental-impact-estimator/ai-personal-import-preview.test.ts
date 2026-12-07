import { describe, expect, it } from "vitest";
import { projectPersonalAiRow } from "@/app/api/personal-ai/declarations/route.shared";
import { parseOpenAiOrganizationUsage, parseGeminiGenerateContentUsage } from "./ai-personal-import";
import type { PersonalAiImportRow } from "./ai-personal-import";
import { previewPersonalAiImport } from "./ai-personal-import-preview";

const openAi = { object: "page", data: [{ object: "bucket", start_time: 1730419200, end_time: 1730505600, results: [{
  input_tokens: 100, input_cached_tokens: 20, input_cache_write_tokens: 0, input_uncached_tokens: 80,
  output_tokens: 40, num_model_requests: 1, model: "gpt-4.1", project_id: "private-project-id", api_key_id: "key-a",
}] }], has_more: false, next_page: null };

describe("personal AI import preview identity and conflicts", () => {
  it("recognizes quick-scenario identity from the actual declarations API projection", async () => {
    const incoming = (await parseOpenAiOrganizationUsage(openAi)).rows[0]!;
    const projected = projectPersonalAiRow({
      id: "quick-chatgpt",
      owner_clerk_id: "private-owner",
      quick_scenario: { chatbot: "CHATGPT" },
      declaration: { provider: "OPENAI", source: "MANUAL", sourceVersion: null, periodStartUtc: "2024-11-01T00:00:00.000Z", periodEndUtc: "2024-11-02T00:00:00.000Z", modelRaw: "gpt-4.1", modelCanonical: "gpt-4.1" },
    });

    expect(projected).toHaveProperty("quick_scenario", { chatbot: "CHATGPT" });
    expect(projected).not.toHaveProperty("owner_clerk_id");
    expect(projected.declaration).toHaveProperty("quickScenario", { chatbot: "CHATGPT" });
    const storedProjection = {
      source_identity_hash: null,
      normalized_content_hash: null,
      import_metadata: null,
      declaration: projected.declaration as { provider: string; sourceVersion: string | null; periodStartUtc: string; periodEndUtc: string; modelRaw: string; modelCanonical: string },
      quick_scenario: projected.quick_scenario as { chatbot: string },
      status: "ACTIVE",
    } as const;
    expect(previewPersonalAiImport([incoming], [storedProjection])[0]?.status).toBe("READY");
    const codexAllocation = {
      ...incoming,
      sourceIdentityHash: "codex-allocation-hash",
      declaration: { ...incoming.declaration, sourceVersion: "codex-rollout-jsonl-cumulative-reset" },
    };
    expect(previewPersonalAiImport([codexAllocation], [storedProjection])[0]?.status).toBe("CONFLICT");
  });

  it("classifies exact repeats as duplicate and changed contents as revision", async () => {
    const first = (await parseOpenAiOrganizationUsage(openAi)).rows[0];
    const duplicate = previewPersonalAiImport([first], [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      import_metadata: first.metadata, declaration: first.declaration, status: "ACTIVE",
    }]);
    expect(duplicate[0].status).toBe("DUPLICATE");
    const revised = await parseOpenAiOrganizationUsage({ ...openAi, data: [{ ...openAi.data[0], results: [{ ...openAi.data[0].results[0], input_tokens: 120, input_uncached_tokens: 100 }] }] });
    expect(previewPersonalAiImport(revised.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      import_metadata: first.metadata, declaration: first.declaration, status: "ACTIVE",
    }])[0].status).toBe("REVISION");
  });

  it("blocks overlapping same-provider/model buckets and treats unknown periods as possible overlap", async () => {
    const first = (await parseOpenAiOrganizationUsage(openAi)).rows[0];
    const overlap = await parseOpenAiOrganizationUsage({ ...openAi, data: [{ ...openAi.data[0], start_time: openAi.data[0].start_time + 3600, end_time: openAi.data[0].end_time + 3600 }] });
    expect(previewPersonalAiImport(overlap.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      import_metadata: first.metadata, declaration: first.declaration, status: "ACTIVE",
    }])[0].status).toBe("CONFLICT");
    const cataloguedExisting = { ...first.declaration, modelRaw: null, modelCanonical: "gpt-4.1" };
    expect(previewPersonalAiImport(overlap.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      import_metadata: first.metadata, declaration: cataloguedExisting, status: "ACTIVE",
    }])[0].status).toBe("CONFLICT");
    const unidentifiedExisting = { ...first.declaration, modelRaw: null, modelCanonical: null };
    expect(previewPersonalAiImport(overlap.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      import_metadata: first.metadata, declaration: unidentifiedExisting, status: "ACTIVE",
    }])[0].status).toBe("CONFLICT");
    const unidentifiedIncoming = { ...overlap.rows[0]!, declaration: { ...overlap.rows[0]!.declaration, modelRaw: null, modelCanonical: null } };
    expect(previewPersonalAiImport([unidentifiedIncoming], [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      import_metadata: first.metadata, declaration: first.declaration, status: "ACTIVE",
    }])[0].status).toBe("CONFLICT");
    const aliasedModel = { ...first.declaration, modelRaw: "GPT 4.1", modelCanonical: null };
    expect(previewPersonalAiImport(overlap.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      source_scope: first.sourceScope, import_metadata: first.metadata, declaration: aliasedModel, status: "ACTIVE",
    }])[0].status).toBe("CONFLICT");
    const unknownPeriodExisting = { ...first.declaration, periodStartUtc: null, periodEndUtc: null };
    expect(previewPersonalAiImport(overlap.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      source_scope: first.sourceScope, import_metadata: first.metadata, declaration: unknownPeriodExisting, status: "ACTIVE",
    }])[0].status).toBe("CONFLICT");
    const gemini = await parseGeminiGenerateContentUsage({ modelVersion: "gemini-model-example", usageMetadata: {
      promptTokenCount: 1, cachedContentTokenCount: 0, candidatesTokenCount: 1, toolUsePromptTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: 2,
    } });
    expect(previewPersonalAiImport(gemini.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      source_scope: first.sourceScope, import_metadata: first.metadata, declaration: first.declaration, status: "ACTIVE",
    }])[0].status).toBe("IDENTITY_INCOMPLETE");
  });

  it("keeps an unidentified manual product separate from the explicit OTHER provider", async () => {
    const incoming = (await parseOpenAiOrganizationUsage(openAi)).rows[0]!;
    const manualDeclaration = { ...incoming.declaration, provider: "MANUAL" as const, sourceVersion: null };
    const otherDeclaration = { ...incoming.declaration, provider: "OTHER" as const };
    expect(previewPersonalAiImport([{ ...incoming, declaration: otherDeclaration }], [{
      source_identity_hash: "manual-history", normalized_content_hash: "manual-content",
      source_scope: incoming.sourceScope, import_metadata: null,
      declaration: manualDeclaration, status: "ACTIVE",
    }])[0].status).toBe("READY");
  });

  it("distinguishes ChatGPT scenarios from API imports, Codex allocations and historical unknown declarations", async () => {
    const api = (await parseOpenAiOrganizationUsage(openAi)).rows[0]!;
    const quickChat = {
      source_identity_hash: null, normalized_content_hash: null, source_scope: {},
      import_metadata: null,
      declaration: { ...api.declaration, provider: "OPENAI", sourceVersion: null },
      quick_scenario: { chatbot: "CHATGPT" }, status: "ACTIVE" as const,
    };
    expect(previewPersonalAiImport([api], [quickChat])[0].status).toBe("READY");

    const codexAllocation = {
      ...api,
      sourceIdentityHash: "codex-allocation-hash",
      declaration: { ...api.declaration, sourceVersion: "codex-rollout-jsonl-cumulative-reset" },
    };
    expect(previewPersonalAiImport([codexAllocation], [quickChat])[0].status).toBe("CONFLICT");

    const historicalProviderOnly = {
      ...quickChat,
      quick_scenario: null,
    };
    expect(previewPersonalAiImport([api], [historicalProviderOnly])[0].status).toBe("READY");
  });

  it("allows disjoint OpenAI API-key scopes and blocks aggregate-to-subset overlap", async () => {
    const first = (await parseOpenAiOrganizationUsage(openAi)).rows[0];
    const store = [{ source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      source_scope: first.sourceScope, import_metadata: first.metadata, declaration: first.declaration, status: "ACTIVE" as const }];
    const bucket = openAi.data[0];
    const differentKey = await parseOpenAiOrganizationUsage({ ...openAi, data: [{ ...bucket, results: [{ ...bucket.results[0], api_key_id: "key-b" }] }] });
    expect(previewPersonalAiImport(differentKey.rows, store)[0].status).toBe("READY");
    const global = await parseOpenAiOrganizationUsage({ ...openAi, data: [{ ...bucket, results: [{ ...bucket.results[0], api_key_id: null }] }] });
    expect(previewPersonalAiImport(global.rows, store)[0].status).toBe("CONFLICT");
    const codexSource = { ...first.declaration, sourceVersion: "codex-rollout-jsonl-v1" };
    expect(previewPersonalAiImport(global.rows, [{
      source_identity_hash: first.sourceIdentityHash, normalized_content_hash: first.normalizedContentHash,
      source_scope: first.sourceScope, import_metadata: first.metadata, declaration: codexSource, status: "ACTIVE",
    }])[0].status).toBe("READY");
  });

  it("backfills missing scope dimensions and detects the same overlap in every row order", async () => {
    const base = (await parseOpenAiOrganizationUsage(openAi)).rows[0]!;
    const rows: PersonalAiImportRow[] = [
      { ...base, sourceIdentityHash: "A", sourceScope: { project_id: "P" }, declaration: { ...base.declaration, modelRaw: "gpt-4.1" } },
      { ...base, sourceIdentityHash: "B", sourceScope: { project_id: "Q", api_key_id: "B" }, declaration: { ...base.declaration, modelRaw: "gpt-4.1" } },
      { ...base, sourceIdentityHash: "C", sourceScope: { project_id: "P", api_key_id: "A" }, declaration: { ...base.declaration, modelRaw: "gpt-4.1" } },
    ];
    const permutations = [
      [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
    ];
    for (const order of permutations) {
      const preview = previewPersonalAiImport(order.map((index) => rows[index]!));
      const byId = new Map(order.map((sourceIndex, position) => [rows[sourceIndex]!.sourceIdentityHash, preview[position]!]));
      expect(byId.get("A")?.status).toBe("CONFLICT");
      expect(byId.get("C")?.status).toBe("CONFLICT");
      expect(byId.get("B")?.status).toBe("READY");
    }
  });

  it("keeps one exact duplicate in a file and blocks conflicting incoming revisions", async () => {
    const first = (await parseOpenAiOrganizationUsage(openAi)).rows[0];
    expect(previewPersonalAiImport([first, first]).map((item) => item.status)).toEqual(["READY", "DUPLICATE"]);
    const different = (await parseOpenAiOrganizationUsage({ ...openAi, data: [{ ...openAi.data[0], results: [{ ...openAi.data[0].results[0], input_tokens: 120, input_uncached_tokens: 100 }] }] })).rows[0];
    expect(previewPersonalAiImport([first, different]).map((item) => item.status)).toEqual(["CONFLICT", "CONFLICT"]);
  });

  it("indexes temporal buckets for a large preview without comparing every prior row", async () => {
    const first = (await parseOpenAiOrganizationUsage(openAi)).rows[0]!;
    const origin = Date.parse("2026-01-01T00:00:00.000Z");
    const rows = Array.from({ length: 5_000 }, (_, index) => {
      const start = new Date(origin + index * 86_400_000).toISOString();
      const end = new Date(origin + (index + 1) * 86_400_000).toISOString();
      return {
        ...first,
        sourceIdentityHash: `identity-${index}`,
        normalizedContentHash: `content-${index}`,
        declaration: { ...first.declaration, periodStartUtc: start, periodEndUtc: end },
      };
    });
    const preview = previewPersonalAiImport(rows);
    expect(preview).toHaveLength(5_000);
    expect(preview.every((item) => item.status === "READY")).toBe(true);
  });
});
