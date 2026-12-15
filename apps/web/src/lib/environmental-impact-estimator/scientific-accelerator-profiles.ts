import type { ScientificConfidenceLevel } from "./scientific-registry";

export type AiAcceleratorProfile = Readonly<{
  id: string;
  name: string;
  version: string;
  reviewedOn: string;
  memoryBytesPerAccelerator: number | null;
  memoryKind: "HBM" | "HBM_PLUS_HOST_MEMORY";
  memoryUnit: "decimal_GB" | "binary_GiB";
  source: string;
  confidence: ScientificConfidenceLevel;
  domain: string;
  limitations: readonly string[];
}>;

/** Physical capacity only: profiles never provide or transfer energy coefficients. */
export const AI_ACCELERATOR_PROFILES: readonly AiAcceleratorProfile[] = [
  { id: "nvidia-a100-40gb", name: "NVIDIA A100 40 GB", version: "A100 40GB PCIe/SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 40_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/a100/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["40 GB is physical memory; usable capacity is lower after runtime allocations.", "A model-fit check also needs device count, weight precision, KV precision, batch and context."] },
  { id: "nvidia-a100-80gb", name: "NVIDIA A100 80 GB", version: "A100 80GB PCIe/SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 80_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/a100/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["40 GB is a separate SKU and is not interchangeable.", "Physical memory is not all available to model weights or KV cache."] },
  { id: "nvidia-h100-80gb", name: "NVIDIA H100 80 GB", version: "H100 SXM 80GB", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 80_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.nvidia.com/reference-architectures/hgx-ai-factory-h100-h200-b200/components", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["SXM profile; other H100 form factors are separate SKUs.", "Does not establish a deployed server, GPU count or available memory."] },
  { id: "nvidia-h200-141gb", name: "NVIDIA H200 141 GB", version: "H200 SXM/NVL 141GB", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 141_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/h200/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["SXM and NVL are separate form factors; 141 GB is device memory in either listed variant.", "Not an energy coefficient and not interchangeable with H100/Hopper coefficients."] },
  { id: "nvidia-gh200-96gb-hbm", name: "NVIDIA GH200 96 GB HBM", version: "GH200 Grace Hopper Superchip", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 96_000_000_000, memoryKind: "HBM_PLUS_HOST_MEMORY", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/grace-hopper-superchip/", confidence: "HIGH", domain: "HBM plus unified CPU-memory system", limitations: ["HBM capacity is 96 GB; up to 480 GB LPDDR is distinct host memory and is not added as GPU HBM.", "The Vartziotis GH200 energy reference sizing remains unchanged; this profile only qualifies capacity metadata."] },
  { id: "nvidia-b200-180gb", name: "NVIDIA B200 180 GB", version: "B200 SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 180_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.nvidia.com/reference-architectures/hgx-ai-factory-h100-h200-b200/components", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["HGX B200 SXM variant; do not generalize to every Blackwell SKU.", "Blackwell has no inherited Hopper energy coefficients in CleanMyMap."] },
  { id: "google-tpu-v5p-95gib", name: "Google TPU v5p 95 GiB", version: "TPU v5p", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 95 * 1024 ** 3, memoryKind: "HBM", memoryUnit: "binary_GiB", source: "https://docs.cloud.google.com/compute/docs/tpus/tpu-machines", confidence: "HIGH", domain: "HBM capacity per TPU chip", limitations: ["Capacity is per chip; pod and VM sizes specify multiple chips.", "TPU is not treated as an NVIDIA GPU for the GH200 energy equations."] },
  { id: "google-tpu-v6e-32gb", name: "Google TPU v6e 32 GB", version: "TPU v6e (Trillium)", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 32_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.cloud.google.com/tpu/docs/v6e", confidence: "HIGH", domain: "Physical HBM capacity per TPU chip", limitations: ["Usable HBM is documented as 31.25 GiB per chip; physical 32 GB is not wholly available.", "TPU is not treated as an NVIDIA GPU for the GH200 energy equations."] },
] as const;

export function findAiAcceleratorProfile(accelerator: string | null | undefined): AiAcceleratorProfile | undefined {
  if (!accelerator) return undefined;
  const normalized = accelerator.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, "");
  return AI_ACCELERATOR_PROFILES.find((profile) => profile.id.toLowerCase().replaceAll(/[^a-z0-9]+/g, "") === normalized
    || profile.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "").includes(normalized));
}
