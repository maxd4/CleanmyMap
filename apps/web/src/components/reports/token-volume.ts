import { splitFromPercentages, tokenCount } from "@/lib/environmental-impact-estimator/cleanmymap-token-split";

export type TokenVolumeUnit = "TOKENS" | "THOUSANDS" | "MILLIONS" | "BILLIONS" | "PERCENT";
export const TOKEN_VOLUME_SCALES: Readonly<Record<Exclude<TokenVolumeUnit, "PERCENT">, bigint>> = {
  TOKENS: BigInt(1), THOUSANDS: BigInt(1_000), MILLIONS: BigInt(1_000_000), BILLIONS: BigInt(1_000_000_000),
};

function parseDecimal(value: string): { whole: bigint; fraction: string } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 40 || !/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(trimmed)) throw new Error("INVALID_TOKEN_VOLUME");
  const normalized = trimmed.replace(",", ".");
  const [whole = "0", fraction = ""] = normalized.split(".");
  return { whole: BigInt(whole || "0"), fraction };
}

export function parseTokenVolume(value: string, unit: TokenVolumeUnit, referenceTotal: number | null): number | null {
  const decimal = parseDecimal(value);
  if (!decimal) return null;
  if (unit === "PERCENT") {
    const percent = Number(value.trim().replace(",", "."));
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error("INVALID_TOKEN_PERCENTAGE");
    if (referenceTotal === null) return null;
    tokenCount(referenceTotal);
    return splitFromPercentages(referenceTotal, percent, 0).read;
  }
  const scale = TOKEN_VOLUME_SCALES[unit];
  const denominator = BigInt(10) ** BigInt(decimal.fraction.length);
  const numerator = (decimal.whole * denominator + BigInt(decimal.fraction || "0")) * scale;
  if (numerator % denominator !== BigInt(0)) throw new Error("FRACTIONAL_TOKEN_COUNT");
  const tokens = numerator / denominator;
  if (tokens > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("TOKEN_COUNT_EXCEEDS_SAFE_INTEGER");
  return Number(tokens);
}

export function readableTokenUnit(value: number | null): Exclude<TokenVolumeUnit, "PERCENT"> {
  if (value !== null && value >= 1_000_000_000) return "BILLIONS";
  if (value !== null && value >= 1_000_000) return "MILLIONS";
  if (value !== null && value >= 1_000) return "THOUSANDS";
  return "TOKENS";
}

export function formatTokenVolume(value: number | null, unit: Exclude<TokenVolumeUnit, "PERCENT">): string {
  if (value === null || !Number.isSafeInteger(value) || value < 0) return "";
  const scale = TOKEN_VOLUME_SCALES[unit];
  const tokens = BigInt(value);
  const whole = tokens / scale;
  const remainder = tokens % scale;
  if (remainder === BigInt(0)) return whole.toString();
  const digits = scale.toString().length - 1;
  const fraction = remainder.toString().padStart(digits, "0").replace(/0+$/, "");
  return `${whole}.${fraction}`;
}
