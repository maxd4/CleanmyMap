type QuestTokenNormalizationOptions = Readonly<{
  caseSensitive?: boolean;
  trim?: boolean;
  internalWhitespace?: "preserve" | "collapse" | "remove";
}>;

const DECIMAL_ANSWER_PATTERN = /^([+-]?)(?:(\d+)(?:[.,](\d*))?|[.,](\d+))$/u;

export function normalizeDecimalAnswer(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = DECIMAL_ANSWER_PATTERN.exec(raw.trim());
  if (!match) return null;

  const sign = match[1] ?? "";
  const integerPart = (match[2] ?? "0").replace(/^0+(?=\d)/u, "");
  const fractionalPart = (match[3] ?? match[4] ?? "").replace(/0+$/u, "");
  const isZero = integerPart === "0" && fractionalPart.length === 0;
  const normalizedSign = sign === "-" && !isZero ? "-" : "";
  return fractionalPart.length > 0
    ? `${normalizedSign}${integerPart}.${fractionalPart}`
    : `${normalizedSign}${integerPart}`;
}

function normalizeAllowedUnit(unit: unknown): string | null {
  if (typeof unit !== "string") return null;
  const normalized = unit.trim().replace(/\s+/gu, " ").toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

export function normalizeUnitNumberAnswer(
  raw: unknown,
  allowedUnits?: readonly string[],
): string | null {
  if (typeof raw !== "string") return null;
  const match = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(.*?)$/u.exec(raw.trim());
  if (!match) return null;

  const normalizedNumber = normalizeDecimalAnswer(match[1]);
  if (normalizedNumber === null) return null;
  const suppliedUnit = match[2]?.trim().replace(/\s+/gu, " ").toLowerCase() ?? "";
  if (suppliedUnit.length === 0) return normalizedNumber;

  const acceptedUnits = new Set((allowedUnits ?? []).map(normalizeAllowedUnit).filter((unit): unit is string => unit !== null));
  return acceptedUnits.has(suppliedUnit) ? normalizedNumber : null;
}

export function normalizeTokenAnswer(
  raw: unknown,
  options: QuestTokenNormalizationOptions = {},
): string | null {
  if (typeof raw !== "string") return null;
  const { caseSensitive = false, trim = true, internalWhitespace = "preserve" } = options;
  let normalized = trim ? raw.trim() : raw;
  if (normalized.trim().length === 0) return null;

  if (internalWhitespace === "collapse") normalized = normalized.replace(/\s+/gu, " ");
  if (internalWhitespace === "remove") normalized = normalized.replace(/\s+/gu, "");
  return caseSensitive ? normalized : normalized.toLowerCase();
}

export function normalizeBinaryOrHexAnswer(
  raw: unknown,
  mode: "binary" | "hex",
): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.replace(/\s+/gu, "");
  if (normalized.length === 0) return null;

  if (mode === "binary") return /^[01]+$/u.test(normalized) ? normalized : null;
  return /^[\da-f]+$/iu.test(normalized) ? normalized.toLowerCase() : null;
}
