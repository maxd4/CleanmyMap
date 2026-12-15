import { describe, expect, it } from "vitest";
import { estimatePhysicalInferences, exportRedactedInferenceRecords, normalizePhysicalInference, parseCodexInferenceTraceJsonl, parseRedactedInferenceExport, resolveHybridModelConfiguration } from "./cleanmymap-request-usage";
import { findAiModelArchitectureReference } from "./model-catalog";

const rec = (id: string, processedInputTokens: number, outputTokens: number) => ({ inferenceId: id, timestamp: "2026-12-11T12:00:00Z", model: "meta-llama/llama-3.1-70b-instruct", modelVersion: "3.1", processedInputTokens, cacheReadTokens: 0, outputTokens, latencyMs: null, provider: "local", region: null, accelerator: null });
describe("physical inference energy from explicit request records", () => {
  it("sums per-request context-output products, so equal totals can have different energy", () => {
    const concentrated = estimatePhysicalInferences([rec("a", 100, 100), rec("b", 0, 0)]);
    const distributed = estimatePhysicalInferences([rec("a", 50, 50), rec("b", 50, 50)]);
    expect(concentrated.energy?.gpuJ).not.toBe(distributed.energy?.gpuJ);
    expect(concentrated.individualShare).toBe(1);
  });
  it("preserves model identity changes and marks scalar-only architectures non-calculable", () => {
    const report = estimatePhysicalInferences([
      { ...rec("before", 40, 20), model: "meta-llama/llama-3.1-70b-instruct", modelVersion: "3.1" },
      { ...rec("after", 60, 30), model: "qwen/qwen-2.5-72b-instruct", modelVersion: "2.5" },
    ]);
    expect(report.records.map(({ model, modelVersion }) => [model, modelVersion])).toEqual([["meta-llama/llama-3.1-70b-instruct", "3.1"], ["qwen/qwen-2.5-72b-instruct", "2.5"]]);
    expect(report.energyStatus).toBe("PARTIAL");
    expect(report.energy?.gpuJ).toBeCloseTo(
      estimatePhysicalInferences([{ ...rec("before", 40, 20), model: "meta-llama/llama-3.1-70b-instruct", modelVersion: "3.1" }]).energy!.gpuJ,
    );
    expect(report.nonCalculableShare).toBe(.5);
  });
  it("deduplicates identical inference ids and excludes contradictory IDs", () => {
    const report = estimatePhysicalInferences([rec("same", 3, 4), rec("same", 3, 4), rec("bad", 1, 2), rec("bad", 8, 2)]);
    expect(report.duplicatesIgnored).toBe(1);
    expect(report.conflictingIds).toEqual(["bad"]);
    expect(report.records.map((r) => r.inferenceId)).toEqual(["same"]);
    expect(report.nonCalculableShare).toBe(.5);
  });
  it("preserves missing counters as unknown and reports non-calculable coverage", () => {
    const report = estimatePhysicalInferences([{...rec("missing", 0, 0), processedInputTokens: null}]);
    expect(report.records[0]?.split).toBeNull();
    expect(report.nonCalculableShare).toBe(1);
    expect(report.energy).toBeNull();
  });
  it("keeps valid imported energy when another individual exceeds the documented context", () => {
    const architecture = { layers: 80, modelDimension: 8192, queryProjectionDimension: 8192, headDimension: 128,
      kvDimension: 1024, queryHeads: 64, kvHeads: 8, attentionMechanism: "GQA" as const, modelVersion: "2.5",
      contextLengthTokens: 100, source: "https://example.test/unverified-config.json" };
    const valid = { ...rec("mixed-valid", 40, 5), model: "qwen/qwen-2.5-72b-instruct", modelVersion: "2.5", architecture };
    const overContext = { ...rec("mixed-over-context", 120, 5), model: "qwen/qwen-2.5-72b-instruct", modelVersion: "2.5", architecture };
    const report = estimatePhysicalInferences([valid, overContext]);
    const validOnly = estimatePhysicalInferences([valid]);
    expect(report.energy?.gpuJ).toBeCloseTo(validOnly.energy!.gpuJ);
    expect(report.individualShare).toBe(.5);
    expect(report.nonCalculableShare).toBe(.5);
    expect(report.memoryCapacityAssessments).toHaveLength(2);
    expect(report.qualifications).toContain("OUTSIDE_CONTEXT_VALIDATION");
    expect(report.qualifications).toContain("IMPORTED_ARCHITECTURE_UNVERIFIED");
  });
  it("keeps KV memory unknown when declared precision contradicts imported architecture metadata", () => {
    const architecture = { layers: 32, modelDimension: 4096, queryProjectionDimension: 4096, headDimension: 128,
      kvDimension: 1024, queryHeads: 32, kvHeads: 8, attentionMechanism: "GQA" as const,
      kvPrecisionBits: 16, modelVersion: "3.1", source: "https://example.test/llama-config.json" };
    const report = estimatePhysicalInferences([{ ...rec("kv-precision-conflict", 100, 10), model: "meta-llama/llama-3.1-8b-instruct",
      modelVersion: "3.1", architecture, kvPrecisionBits: 8 }]);
    expect(report.energy).toBeNull();
    expect(report.memoryCapacityAssessments[0]).toMatchObject({ status: "INDETERMINATE", kvCacheBytesAtReferenceBatch: null });
    expect(report.memoryCapacity.maxKvCacheBytesAtReferenceBatch).toBeNull();
    expect(report.qualifications).toContain("KV_PRECISION_CONFLICTS_WITH_CONFIGURATION");
  });
  it.each([4, 8, 16])("uses imported %i-bit KV precision for both memory and energy when the catalog does not document it", (bits) => {
    const report = estimatePhysicalInferences([{ ...rec(`kv-${bits}`, 1000, 100), kvPrecisionBits: bits }]);
    const reference = estimatePhysicalInferences([{ ...rec("reference", 1000, 100), kvPrecisionBits: 16 }]);
    expect(report.energyStatus).toBe("COMPLETE");
    expect(report.qualifications).not.toContain("KV_PRECISION_CONFLICTS_WITH_CONFIGURATION");
    expect(report.memoryCapacity.maxKvCacheBytesAtReferenceBatch).toBe(reference.memoryCapacity.maxKvCacheBytesAtReferenceBatch! * bits / 16);
    expect(report.energy!.kvReadsJ).toBeCloseTo(reference.energy!.kvReadsJ * bits / 16);
    expect(report.energy!.kvWritesJ).toBeCloseTo(reference.energy!.kvWritesJ * bits / 16);
  });
  it("uses imported architecture precision when the infrastructure precision is absent", () => {
    const architecture = { layers: 80, modelDimension: 8192, queryProjectionDimension: 8192, headDimension: 128,
      kvDimension: 1024, queryHeads: 64, kvHeads: 8, attentionMechanism: "GQA" as const,
      kvPrecisionBits: 8, modelVersion: "3.1", source: "https://example.test/llama-config.json" };
    const fromArchitecture = estimatePhysicalInferences([{ ...rec("architecture", 1000, 100), architecture }]);
    const fromInfrastructure = estimatePhysicalInferences([{ ...rec("infrastructure", 1000, 100), kvPrecisionBits: 8 }]);
    expect(fromArchitecture.energy?.kvReadsJ).toBeCloseTo(fromInfrastructure.energy!.kvReadsJ);
    expect(fromArchitecture.memoryCapacity.maxKvCacheBytesAtReferenceBatch).toBe(fromInfrastructure.memoryCapacity.maxKvCacheBytesAtReferenceBatch);
  });
  it("retains the reference scenario when precision is absent without reporting a conflict", () => {
    const unknown = estimatePhysicalInferences([rec("unknown", 1000, 100)]);
    const explicit = estimatePhysicalInferences([{ ...rec("explicit", 1000, 100), kvPrecisionBits: 16 }]);
    expect(unknown.energy?.kvReadsJ).toBeCloseTo(explicit.energy!.kvReadsJ);
    expect(unknown.qualifications).not.toContain("KV_PRECISION_CONFLICTS_WITH_CONFIGURATION");
  });
  it("reports NA rather than zero when no KV capacity is calculable", () => {
    const report = estimatePhysicalInferences([{ ...rec("unknown-capacity", 10, 5), model: "model-without-catalog-entry", modelVersion: "v1" }]);
    expect(report.memoryCapacity.maxKvCacheBytesAtReferenceBatch).toBeNull();
  });
  it("retains known counters in partial records and keeps unknown latency null", () => {
    const [parsed] = parseCodexInferenceTraceJsonl(JSON.stringify({ inference_call_id:"partial", model:"example", latency_ms:null, usage:{input_tokens:40,cached_input_tokens:10,output_tokens:null} }));
    const [record] = estimatePhysicalInferences([parsed!]).records;
    expect(record).toMatchObject({ split:null, processedInputTokens:30, cacheReadTokens:10, outputTokens:null, latencyMs:null });
    expect(JSON.parse(exportRedactedInferenceRecords([record!])).records[0]).toMatchObject({ processedInputTokens:30, cacheReadTokens:10, outputTokens:null, latencyMs:null });
  });
  it("does not report cache-only reads as zero energy and qualifies extrapolations", () => {
    const cacheOnly = estimatePhysicalInferences([{...rec("cache", 0, 0), processedInputTokens:0, cacheReadTokens:120, outputTokens:0}]);
    expect(cacheOnly.energy).toBeNull();
    expect(cacheOnly.qualifications).toContain("CACHE_ONLY_UNMODELED");
    const extrapolated = estimatePhysicalInferences([{...rec("large", 10, 5), model:"meta-llama/llama-3.1-405b-instruct"}]);
    expect(extrapolated.qualifications).toContain("OUTSIDE_CALIBRATION_RANGE");
  });
  it("uses catalogued dimensions but refuses scalar-only proprietary and mismatched model identities", () => {
    expect(resolveHybridModelConfiguration("meta-llama/llama-3.1-70b-instruct", "3.1")?.architecture).toMatchObject({
      layers: 80, modelDimension: 8192, kvDimension: 1024, attentionMechanism: "GQA", qualification: "DOCUMENTED_ARCHITECTURE",
    });
    expect(resolveHybridModelConfiguration("meta-llama/llama-3.1-70b-instruct", "3.0")).toBeNull();
    expect(resolveHybridModelConfiguration("deepseek/deepseek-v4-pro-0813", "DeepSeek-V4-Pro-0813")).toBeNull();
  });
  it("uses imported hardware metadata only to qualify the explicit GH200 reference and reports capacity separately", () => {
    const report = estimatePhysicalInferences([{ ...rec("hardware", 804, 389), cacheReadTokens: 120_000, accelerator: "H100" }]);
    expect(report.energy?.importedAccelerators).toEqual(["H100"]);
    expect(report.qualifications).toContain("REFERENCE_GH200_SUBSTITUTION");
    expect(report.qualifications).toContain("OUTSIDE_CONTEXT_VALIDATION");
    expect(report.qualifications).toContain("KV_CAPACITY_EXCEEDS_WEIGHT_ONLY_REFERENCE");
    expect(report.energy?.memoryCapacity).toMatchObject({ checkedInferences: 1, fitsWeightOnlyReference: 0,
      exceedsWeightOnlyReference: 1, indeterminateWeightOnlyReference: 0 });
  });
  it("qualifies reference memory from each imported inference and keeps all three capacity states separate", () => {
    const report = estimatePhysicalInferences([
      { ...rec("reference-fit", 804, 50), cacheReadTokens: 10 },
      { ...rec("reference-exceeds", 0, 10), cacheReadTokens: 30_000 },
    ]);
    expect(report.energy?.memoryCapacity).toMatchObject({ checkedInferences: 2, fitsWeightOnlyReference: 1,
      exceedsWeightOnlyReference: 1, indeterminateWeightOnlyReference: 0 });
    expect(report.qualifications).toContain("KV_CAPACITY_EXCEEDS_WEIGHT_ONLY_REFERENCE");
    expect(report.qualifications).not.toContain("KV_CAPACITY_INDETERMINATE");
  });
  it("uses known individual counters to prove lower-bound exceedance and keeps incomplete fits indeterminate", () => {
    const report = estimatePhysicalInferences([
      { ...rec("partial-exceeds", 0, 10), processedInputTokens: null, cacheReadTokens: 30_000 },
      { ...rec("partial-unknown", 10, 10), processedInputTokens: null, cacheReadTokens: 0 },
    ]);
    expect(report.energy).toBeNull();
    expect(report.memoryCapacityAssessments).toEqual([
      expect.objectContaining({ inferenceId: "partial-exceeds", status: "EXCEEDS" }),
      expect.objectContaining({ inferenceId: "partial-unknown", status: "INDETERMINATE" }),
    ]);
    expect(report.memoryCapacity).toMatchObject({ checkedInferences: 2, fitsWeightOnlyReference: 0,
      exceedsWeightOnlyReference: 1, indeterminateWeightOnlyReference: 1 });
    expect(report.qualifications).toContain("KV_CAPACITY_EXCEEDS_WEIGHT_ONLY_REFERENCE");
    expect(report.qualifications).toContain("KV_CAPACITY_INDETERMINATE");
  });
  it("checks weights and KV against versioned physical capacity without assuming missing deployment precision", () => {
    const base = { ...rec("capacity", 1_000, 10), model: "meta-llama/llama-3.1-8b-instruct", accelerator: "NVIDIA A100 40 GB", acceleratorCount: 1, batchSize: 1,
      weightPrecisionBits: 16, kvPrecisionBits: 16 };
    const fits = estimatePhysicalInferences([base]);
    expect(fits.hardwareCapacityAssessments[0]).toMatchObject({ status: "FITS_THEORETICAL_LOWER_BOUND", availableBytes: 40_000_000_000 });
    const exceeds = estimatePhysicalInferences([{ ...base, inferenceId: "too-large", model: "meta-llama/llama-3.1-405b-instruct", modelVersion: "3.1", accelerator: "nvidia-a100-40gb" }]);
    expect(exceeds.hardwareCapacityAssessments[0]?.status).toBe("EXCEEDS_PHYSICAL_CAPACITY");
    const unknown = estimatePhysicalInferences([{ ...base, inferenceId: "unknown-precision", kvPrecisionBits: null }]);
    expect(unknown.hardwareCapacityAssessments[0]).toMatchObject({ status: "INDETERMINATE", requiredBytes: null });
    expect(unknown.qualifications).toContain("HARDWARE_CAPACITY_UNVERIFIED");
  });
  it("reports a theoretical hardware fit and exceedance separately from the unchanged energy reference", () => {
    const fit = estimatePhysicalInferences([{ ...rec("fit", 804, 50), cacheReadTokens: 10, accelerator: "nvidia-h100-80gb", acceleratorCount: 8, batchSize: 1, weightPrecisionBits: 16, kvPrecisionBits: 16 }]);
    expect(fit.hardwareCapacityAssessments[0]).toMatchObject({ status: "FITS_THEORETICAL_LOWER_BOUND", availableBytes: 640_000_000_000 });
    expect(fit.qualifications).not.toContain("HARDWARE_CAPACITY_EXCEEDS_PROFILE");
    expect(fit.energy?.gpuJ).toBeGreaterThan(0);

    const exceeds = estimatePhysicalInferences([{ ...rec("exceeds", 804, 50), accelerator: "H100", acceleratorCount: 1, batchSize: 1, weightPrecisionBits: 16, kvPrecisionBits: 16 }]);
    expect(exceeds.hardwareCapacityAssessments[0]?.status).toBe("EXCEEDS_PHYSICAL_CAPACITY");
    expect(exceeds.qualifications).toContain("HARDWARE_CAPACITY_EXCEEDS_PROFILE");
    expect(exceeds.energy?.gpuJ).toBeGreaterThan(0);
  });
  it("keeps hardware capacity indeterminate when precision, model identity, or profile is missing", () => {
    const report = estimatePhysicalInferences([{ ...rec("unknown", 10, 5), accelerator: "H100", acceleratorCount: 1, batchSize: 1, weightPrecisionBits: 16 }]);
    expect(report.hardwareCapacityAssessments[0]?.status).toBe("INDETERMINATE");
    expect(report.hardwareCapacityAssessments[0]?.availableBytes).toBeNull();
    expect(report.qualifications).toContain("HARDWARE_CAPACITY_UNVERIFIED");
    expect(() => normalizePhysicalInference({ ...rec("invalid", 1, 1), acceleratorCount: 0 })).toThrow("INVALID_ACCELERATOR_COUNT");
    expect(() => parseRedactedInferenceExport({ schema: "cmm-physical-inferences-v1", records: [{ ...rec("invalid-precision", 1, 1), weightPrecisionBits: "8" }] })).toThrow("INVALID_WEIGHT_PRECISION");
  });
  it("retains source-backed imported dimensions and refuses unsupported MLA attention", () => {
    const architecture = { layers: 64, modelDimension: 8192, kvDimension: 512, attentionMechanism: "MLA", modelVersion: "3.1", source: "https://example.test/model-config" };
    const report = estimatePhysicalInferences([{ ...rec("mla", 100, 10), architecture }]);
    expect(report.records[0]?.architecture?.attentionMechanism).toBe("MLA");
    expect(report.energy).toBeNull();
    expect(report.qualifications).toContain("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  });
  it("rejects an imported GQA geometry whose head grouping cannot be divided evenly", () => {
    const architecture = { layers: 64, modelDimension: 8192, kvDimension: 768, queryHeads: 64, kvHeads: 6, attentionMechanism: "GQA" as const, modelVersion: "3.1", source: "https://example.test/model-config" };
    expect(resolveHybridModelConfiguration("meta-llama/llama-3.1-70b-instruct", "3.1", architecture)).toBeNull();
  });
  it("keeps DeepSeek V3 MLA and V4 compressed attention outside global GQA equations", () => {
    const mla = estimatePhysicalInferences([{ ...rec("deepseek-mla", 100, 10), model: "deepseek-ai/deepseek-v3", modelVersion: "2024-12" }]);
    expect(mla.energy).toBeNull();
    expect(mla.qualifications).toContain("UNSUPPORTED_ATTENTION_ARCHITECTURE");
    const compressed = estimatePhysicalInferences([{ ...rec("deepseek-compressed", 100, 10), model: "deepseek/deepseek-v4-pro-0813", modelVersion: "DeepSeek-V4-Pro-0813" }]);
    expect(compressed.energy).toBeNull();
    expect(compressed.qualifications).toContain("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  });
  it("retains Qwen3 head dimensions but qualifies its non-transposable hidden and query projection widths as NA", () => {
    const reference = findAiModelArchitectureReference("qwen/qwen3-30b-a3b");
    expect(reference?.evidence).toBe("EXTERNAL_DOCUMENTED");
    if (reference?.evidence !== "EXTERNAL_DOCUMENTED") throw new Error("Qwen3 canonical configuration is missing");
    expect(reference.configuration).toMatchObject({ modelDimension: 2048, queryProjectionDimension: 4096,
      queryHeads: 32, headDimension: 128, kvHeads: 4, kvCacheDimension: 512, attention: "GQA" });
    expect(resolveHybridModelConfiguration("qwen/qwen3-30b-a3b", "30B-A3B")).toBeNull();
    const report = estimatePhysicalInferences([{ ...rec("qwen-nontransposable", 100, 10),
      model: "qwen/qwen3-30b-a3b", modelVersion: "30B-A3B" }]);
    expect(report.energy).toBeNull();
    expect(report.qualifications).toContain("UNSUPPORTED_REFERENCE_ATTENTION_GEOMETRY");
  });
  it.each([
    ["deepseek-ai/deepseek-v3", "2024-12", 7168, 576, 128, 8],
    ["deepseek/deepseek-v4-pro-0813", "DeepSeek-V4-Pro-0813", 7168, 512, 128, 8],
  ] as const)("prevents imported GQA from replacing canonical DeepSeek attention for %s", (model, version, hidden, kv, queryHeads, kvHeads) => {
    const imported = { layers: 61, modelDimension: hidden, queryProjectionDimension: hidden, headDimension: hidden / queryHeads,
      kvDimension: kv, queryHeads, kvHeads, attentionMechanism: "GQA" as const, modelVersion: version, source: "https://example.test/config.json" };
    expect(resolveHybridModelConfiguration(model, version, imported)).toBeNull();
    const report = estimatePhysicalInferences([{ ...rec(`contradictory-${model}`, 100, 10), model, modelVersion: version, architecture: imported }]);
    expect(report.energy).toBeNull();
    expect(report.qualifications).toContain("IMPORT_CONTRADICTS_CANONICAL_ARCHITECTURE");
    expect(report.qualifications).toContain("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  });
  it("labels source-URL imports as unverified metadata rather than canonical architecture", () => {
    const imported = { layers: 80, modelDimension: 8192, queryProjectionDimension: 8192, headDimension: 128,
      kvDimension: 1024, queryHeads: 64, kvHeads: 8, attentionMechanism: "GQA" as const,
      modelVersion: "2.5", source: "https://example.test/unverified-config.json" };
    const resolved = resolveHybridModelConfiguration("qwen/qwen-2.5-72b-instruct", "2.5", imported);
    expect(resolved?.architecture.qualification).toBe("IMPORTED_METADATA_UNVERIFIED");
    const report = estimatePhysicalInferences([{ ...rec("unverified-import", 100, 10), model: "qwen/qwen-2.5-72b-instruct",
      modelVersion: "2.5", architecture: imported }]);
    expect(report.energy?.gpuJ).toBeGreaterThan(0);
    expect(report.qualifications).toContain("IMPORTED_ARCHITECTURE_UNVERIFIED");
  });
  it("rejects non-text inference identifiers", () => {
    expect(() => parseRedactedInferenceExport({schema:"cmm-physical-inferences-v1",records:[{inferenceId:12}]})).toThrow("INVALID_INFERENCE_IDENTITY");
  });
  it("exports only allowlisted metadata and counters", () => {
    const record = normalizePhysicalInference(rec("safe", 1, 2));
    const text = exportRedactedInferenceRecords([record]);
    expect(text).not.toMatch(/prompt|response|secret|source/i);
    expect(parseRedactedInferenceExport(JSON.parse(text))).toHaveLength(1);
    expect(() => parseRedactedInferenceExport({schema:"cmm-physical-inferences-v1",records:[{...rec("x",1,2),prompt:"private"}]})).not.toThrow();
  });
  it("keeps aggregate estimated coverage separate", () => {
    const report = estimatePhysicalInferences([rec("known", 1, 1)], 3);
    expect(report.individualShare).toBe(.25);
    expect(report.aggregateEstimatedShare).toBe(.75);
  });
  it("uses Codex inference_call records only when the log provides explicit inference identities", () => {
    const ordinaryTurn = JSON.stringify({ type: "token_usage_record", payload: { session_id: "session", usage: { input_tokens: 90, output_tokens: 10 } } });
    expect(parseCodexInferenceTraceJsonl(ordinaryTurn)).toEqual([]);
    const physical = JSON.stringify({ inference_call_id: "call-1", timestamp: "2026-12-11T12:00:00Z", model: "model", model_version: "v1", provider_name: "provider", latency_ms: 80, usage: { input_tokens: 100, cached_input_tokens: 60, cache_write_input_tokens: 10, output_tokens: 20, reasoning_output_tokens: 5 }, raw_request_payload_id: "private-payload" });
    const [parsed] = parseCodexInferenceTraceJsonl(physical);
    expect(parsed).toMatchObject({ inferenceId: "call-1", processedInputTokens: 40, cacheReadTokens: 60, outputTokens: 20, latencyMs: 80, modelVersion: "v1" });
    expect(JSON.stringify(parsed)).not.toContain("private-payload");
    const dated = parseCodexInferenceTraceJsonl(JSON.stringify({ inference_call_id: "call-2", model: null, execution: { started_at_unix_ms: 1_798_000_000_000, ended_at_unix_ms: 1_798_000_000_025 }, usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 } }))[0];
    expect(dated).toMatchObject({ inferenceId: "call-2", timestamp: new Date(1_798_000_000_000).toISOString(), model: null, latencyMs: 25, processedInputTokens: 0, cacheReadTokens: 0, outputTokens: 0 });
    const invalidDate = parseCodexInferenceTraceJsonl(JSON.stringify({ inference_call_id: "call-3", timestamp: "not-a-date", usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } }))[0];
    expect(invalidDate).toMatchObject({ inferenceId: "call-3", timestamp: null });
  });
});
