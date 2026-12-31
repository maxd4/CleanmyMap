import { z } from "zod";

const localizedSeedTextSchema = z.object({
  fr: z.string().trim().min(1).max(500),
  en: z.string().trim().min(1).max(500),
}).strict();

const questSeedItemSchema = z.object({
  itemCode: z.string().trim().min(2).max(64).regex(/^[a-z0-9][a-z0-9_-]*$/i),
  symbolKey: z.string().trim().min(1).max(64).regex(/^[a-z0-9][a-z0-9_-]*$/i),
  label: localizedSeedTextSchema,
  verificationHash: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();

export type QuestSeedItem = z.infer<typeof questSeedItemSchema>;

type QuestSeedValidationResult = Readonly<{
  valid: boolean;
  errors: readonly string[];
  items: readonly QuestSeedItem[];
}>;

export function validateQuestSeedCatalog(value: unknown): QuestSeedValidationResult {
  if (!Array.isArray(value) || value.length > 500) {
    return {
      valid: false,
      errors: ["catalog: expected an array with at most 500 entries"],
      items: [],
    };
  }

  const parsedItems: QuestSeedItem[] = [];
  const errors: string[] = [];
  const itemCodes = new Set<string>();
  const symbolKeys = new Set<string>();
  value.forEach((candidate, index) => {
    const raw = candidate && typeof candidate === "object"
      ? candidate as Record<string, unknown>
      : {};
    const rawItemCode = typeof raw.itemCode === "string" ? raw.itemCode.trim().toLowerCase() : "";
    const rawSymbolKey = typeof raw.symbolKey === "string" ? raw.symbolKey.trim().toLowerCase() : "";
    if (rawItemCode && itemCodes.has(rawItemCode)) errors.push(`items[${index}].itemCode must be unique`);
    if (rawSymbolKey && symbolKeys.has(rawSymbolKey)) errors.push(`items[${index}].symbolKey must be unique`);
    if (rawItemCode) itemCodes.add(rawItemCode);
    if (rawSymbolKey) symbolKeys.add(rawSymbolKey);

    const parsed = questSeedItemSchema.safeParse(candidate);
    if (!parsed.success) {
      errors.push(...parsed.error.issues.map((issue) => `items[${index}].${issue.path.join(".") || "item"}: ${issue.message}`));
      return;
    }
    const item = parsed.data;
    parsedItems.push(item);
  });
  return { valid: errors.length === 0, errors, items: errors.length === 0 ? parsedItems : [] };
}
