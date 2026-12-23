function parseSeed(value: string | undefined): number {
  if (!value) return 74694;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error("FC_SEED must be a safe integer");
  return parsed;
}

/** Fixed default seed plus fast-check's reported shrink path make failures replayable. */
export const propertyTestOptions = {
  numRuns: 100,
  seed: parseSeed(process.env.FC_SEED),
  path: process.env.FC_PATH || undefined,
};
