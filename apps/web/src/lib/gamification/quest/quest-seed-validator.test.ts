import { describe, expect, it } from "vitest";
import { validateQuestSeedCatalog, type QuestSeedItem } from "./quest-seed-validator";

const item = (overrides: Partial<QuestSeedItem> = {}): QuestSeedItem => ({
  itemCode: "sample-one",
  symbolKey: "symbol-one",
  label: { fr: "Exemple", en: "Example" },
  verificationHash: "a".repeat(64),
  ...overrides,
});

describe("quest seed validator", () => {
  it("accepts complete fictional bilingual items with a hex digest", () => {
    expect(validateQuestSeedCatalog([item()])).toMatchObject({ valid: true, errors: [], items: [item()] });
  });

  it("rejects unknown fields, plaintext evidence, invalid hashes, and duplicate keys", () => {
    const result = validateQuestSeedCatalog([
      { ...item(), proof: "fictional evidence" },
      item({ itemCode: "SAMPLE-ONE", symbolKey: "symbol-two", verificationHash: "not-hex" }),
      item({ itemCode: "sample-three", symbolKey: "symbol-one" }),
    ]);
    expect(result.valid).toBe(false);
    expect(result.items).toEqual([]);
    expect(result.errors.join(" ")).toMatch(/Unrecognized key|Invalid input/i);
    expect(result.errors).toContain("items[1].itemCode must be unique");
    expect(result.errors).toContain("items[2].symbolKey must be unique");
    expect(result.errors.join(" ")).not.toContain("fictional evidence");
  });

  it("rejects incomplete translations", () => {
    expect(validateQuestSeedCatalog([{ ...item(), label: { fr: "Exemple", en: " " } }]).valid).toBe(false);
  });
});
