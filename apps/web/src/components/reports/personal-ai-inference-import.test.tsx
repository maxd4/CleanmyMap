/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiInferenceImport } from "./personal-ai-inference-import";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div"); document.body.appendChild(container);
  root = createRoot(container);
  Object.defineProperty(File.prototype, "text", { configurable: true, value: function(this: File) { return Promise.resolve(this.name === "session.jsonl"
    ? JSON.stringify({ type:"token_usage_record", payload:{ session_id:"session-1", usage:{ input_tokens:100, output_tokens:10 } } })
    : this.name === "capacity.json"
    ? JSON.stringify({ schema:"cmm-physical-inferences-v1", records:[
      { inferenceId:"fits", timestamp:null, model:"meta-llama/llama-3.1-70b-instruct", modelVersion:"3.1", processedInputTokens:804, cacheReadTokens:0, cacheWriteTokens:0, outputTokens:50, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, architecture:null, region:null, accelerator:null, provider:null, acceleratorCount:null, batchSize:null, weightPrecisionBits:null, kvPrecisionBits:null },
      { inferenceId:"exceeds", timestamp:null, model:"meta-llama/llama-3.1-70b-instruct", modelVersion:"3.1", processedInputTokens:0, cacheReadTokens:30000, cacheWriteTokens:0, outputTokens:10, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, architecture:null, region:null, accelerator:null, provider:null, acceleratorCount:null, batchSize:null, weightPrecisionBits:null, kvPrecisionBits:null },
      { inferenceId:"partial-exceeds", timestamp:null, model:"meta-llama/llama-3.1-70b-instruct", modelVersion:"3.1", processedInputTokens:null, cacheReadTokens:30000, cacheWriteTokens:0, outputTokens:10, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, architecture:null, region:null, accelerator:null, provider:null, acceleratorCount:null, batchSize:null, weightPrecisionBits:null, kvPrecisionBits:null },
      { inferenceId:"indeterminate", timestamp:null, model:"meta-llama/llama-3.1-70b-instruct", modelVersion:"3.1", processedInputTokens:null, cacheReadTokens:0, cacheWriteTokens:0, outputTokens:10, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, architecture:null, region:null, accelerator:null, provider:null, acceleratorCount:null, batchSize:null, weightPrecisionBits:null, kvPrecisionBits:null },
    ] })
    : this.name === "partial-capacity.json"
    ? JSON.stringify({ schema:"cmm-physical-inferences-v1", records:[
      { inferenceId:"partial", timestamp:null, model:"meta-llama/llama-3.1-70b-instruct", modelVersion:"3.1", processedInputTokens:null, cacheReadTokens:0, cacheWriteTokens:0, outputTokens:10, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, architecture:null, region:null, accelerator:null, provider:null, acceleratorCount:null, batchSize:null, weightPrecisionBits:null, kvPrecisionBits:null },
    ] })
    : this.name === "unknown-capacity.json"
    ? JSON.stringify({ schema:"cmm-physical-inferences-v1", records:[
      { inferenceId:"unknown", timestamp:null, model:"unknown-model", modelVersion:"v1", processedInputTokens:10, cacheReadTokens:0, cacheWriteTokens:0, outputTokens:2, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, architecture:null, region:null, accelerator:null, provider:null, acceleratorCount:null, batchSize:null, weightPrecisionBits:null, kvPrecisionBits:null },
    ] })
    : this.name.endsWith(".jsonl")
    ? JSON.stringify({ inference_call_id:"request-1", model:"example-model", timestamp:"2026-12-11T12:00:00Z", usage:{ input_tokens:12, cached_input_tokens:5, cache_write_input_tokens:2, output_tokens:4 } })
    : JSON.stringify({ type:"token_usage_record", payload:{ session_id:"session-1", usage:{ input_tokens:100, output_tokens:10 } } })); } });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); Reflect.deleteProperty(File.prototype, "text"); vi.unstubAllGlobals(); });

describe("PersonalAiInferenceImport", () => {
  it("waits for the calculation action in the unified flow and clears results for a new file", async () => {
    await act(async () => root.render(<PersonalAiInferenceImport isFrench={false} requireCalculation />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["local"], "calls.jsonl")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.querySelector("[data-testid=personal-ai-result-summary]")).toBeNull();
    const calculate = [...container.querySelectorAll("button")].find(button => button.textContent === "Calculate")!;
    await act(async () => calculate.click());
    expect(container.querySelector("[data-testid=personal-ai-result-summary]")?.textContent).toContain("Carbon footprint");
    expect(container.textContent).toContain("Waste collection equivalence");
    Object.defineProperty(input, "files", { configurable: true, value: [] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(container.querySelector("[data-testid=personal-ai-result-summary]")).toBeNull();
  });
  it("parses explicit call identities locally and offers only redacted export", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<PersonalAiInferenceImport isFrench />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["private raw"], "calls.jsonl")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.querySelector("details")?.open).toBe(false);
    expect(container.querySelector("summary")?.textContent).toBe("Détails de l’estimation");
    expect(container.textContent).toContain("inférences explicitement identifiées: 1");
    expect(container.textContent).toContain("modèles inconnus: 0");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("shows compatible, exceeded, and indeterminate reference memory counts separately", async () => {
    await act(async () => root.render(<PersonalAiInferenceImport isFrench />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["local counters"], "capacity.json")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("Capacité KV au batch de référence 16 : 1 compatibles, 2 dépassements, 1 indéterminées sur 4 requêtes");
  });
  it("shows indeterminate memory even when incomplete counters leave energy NA", async () => {
    await act(async () => root.render(<PersonalAiInferenceImport isFrench />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["partial counters"], "partial-capacity.json")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("Énergie hybride : NA");
    expect(container.textContent).toContain("Capacité KV au batch de référence 16 : 0 compatibles, 0 dépassements, 1 indéterminées sur 1 requêtes");
  });
  it("shows NA rather than a zero GiB maximum when no KV capacity is calculable", async () => {
    await act(async () => root.render(<PersonalAiInferenceImport isFrench />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["unknown counters"], "unknown-capacity.json")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("maximum KV observé ou borne inférieure NA");
    expect(container.textContent).not.toContain("0 GiB");
  });
  it("does not reinterpret a session counter as an inference", async () => {
    await act(async () => root.render(<PersonalAiInferenceImport isFrench />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["private raw"], "session.jsonl")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("Aucun appel d'inférence explicite n'a été trouvé");
  });
  it("keeps the most recently selected file when an earlier read finishes later", async () => {
    let resolveOld!: (text: string) => void;
    Object.defineProperty(File.prototype, "text", { configurable:true, value:function(this:File) { return this.name === "old.jsonl"
      ? new Promise<string>(resolve => { resolveOld = resolve; })
      : Promise.resolve(JSON.stringify({ inference_call_id:"latest", model:"example-model", usage:{ input_tokens:12, cached_input_tokens:0, output_tokens:4 } })); } });
    await act(async () => root.render(<PersonalAiInferenceImport isFrench />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["old"], "old.jsonl")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); });
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["new"], "new.jsonl")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("1 · modèles inconnus: 0");
    await act(async () => { resolveOld(JSON.stringify({ inference_call_id:"stale", model:null, usage:{ input_tokens:50, cached_input_tokens:0, output_tokens:5 } })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("modèles inconnus: 0");
    expect(container.textContent).not.toContain("stale");
  });
  it("rejects malformed or oversized files without sending their contents", async () => {
    await act(async () => root.render(<PersonalAiInferenceImport isFrench={false} />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const invalid = new File(["private raw"], "invalid.json");
    Object.defineProperty(input, "files", { configurable:true, value:[invalid] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Redacted local export is unrecognized or invalid");
    const oversized = new File(["private raw"], "large.json");
    Object.defineProperty(oversized, "size", { configurable:true, value:10_000_001 });
    Object.defineProperty(input, "files", { configurable:true, value:[oversized] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("File too large");
  });
  it("downloads only the allowlisted export from JSON and supports English labels", async () => {
    Object.defineProperty(File.prototype, "text", { configurable:true, value:async function(this: File) { return this.name === "redacted.json" ? JSON.stringify({ schema:"cmm-physical-inferences-v1", records:[{ inferenceId:"safe-id", timestamp:null, model:null, modelVersion:null, processedInputTokens:1, cacheReadTokens:0, cacheWriteTokens:0, outputTokens:1, outputVisibleTokens:null, outputReasoningTokens:null, latencyMs:null, region:null, accelerator:null, provider:null, prompt:"secret" }] }) : "{}"; } });
    const create = vi.fn(() => "blob:local"); const revoke = vi.fn(); vi.stubGlobal("URL", { ...URL, createObjectURL:create, revokeObjectURL:revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await act(async () => root.render(<PersonalAiInferenceImport isFrench={false} />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable:true, value:[new File(["local"], "redacted.json")] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles:true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("Calculated individually");
    await act(async () => container.querySelector("button")?.click());
    expect(create).toHaveBeenCalledOnce(); expect(click).toHaveBeenCalledOnce(); expect(revoke).toHaveBeenCalledWith("blob:local");
  });
});
