type QuestCommandNormalizationOptions = Readonly<{
  ignoreCase?: boolean;
  removeWhitespace?: boolean;
  removePunctuation?: boolean;
}>;

type QuestCommandFingerprint = (normalizedCommand: string) => string;

export function normalizeQuestCommand(
  command: string,
  options: QuestCommandNormalizationOptions = {},
): string {
  if (typeof command !== "string") return "";

  let normalized = command.normalize("NFKC").trim();
  if (options.ignoreCase !== false) normalized = normalized.toLowerCase();
  if (options.removeWhitespace) normalized = normalized.replace(/\s+/gu, "");
  if (options.removePunctuation) normalized = normalized.replace(/\p{P}+/gu, "");
  return normalized;
}

export function matchesQuestCommand(
  candidate: string,
  expected: string,
  options: QuestCommandNormalizationOptions = {},
): boolean {
  const normalizedCandidate = normalizeQuestCommand(candidate, options);
  const normalizedExpected = normalizeQuestCommand(expected, options);
  return normalizedCandidate.length > 0 && normalizedCandidate === normalizedExpected;
}

export function matchesQuestCommandFingerprint(
  candidate: string,
  expectedFingerprint: string,
  createFingerprint: QuestCommandFingerprint,
  options: QuestCommandNormalizationOptions = {},
): boolean {
  const normalizedCandidate = normalizeQuestCommand(candidate, options);
  if (!normalizedCandidate || !expectedFingerprint || typeof createFingerprint !== "function") {
    return false;
  }

  try {
    const candidateFingerprint = createFingerprint(normalizedCandidate);
    return typeof candidateFingerprint === "string"
      && candidateFingerprint.length > 0
      && candidateFingerprint === expectedFingerprint;
  } catch {
    return false;
  }
}
