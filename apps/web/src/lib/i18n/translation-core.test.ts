import { describe, expect, it } from "vitest";

import { resolveTranslation, type TranslationDictionary } from "./translation-core";
import { getTranslation } from "./server-translation";
import fr from "../../locales/fr.json";
import en from "../../locales/en.json";

const dictionary: TranslationDictionary = {
  page: {
    title: "Bonjour",
    nested: {
      label: "Libellé imbriqué",
    },
    count: 3,
    greeting: "Bonjour {name}",
    summary: "{name} a {count} actions",
  },
};

describe("resolveTranslation", () => {
  it("resolves a simple key", () => {
    expect(resolveTranslation(dictionary, "page", "title")).toBe("Bonjour");
  });

  it("resolves a dotted key", () => {
    expect(resolveTranslation(dictionary, "page", "nested.label")).toBe("Libellé imbriqué");
  });

  it("falls back to the key when the key is absent", () => {
    expect(resolveTranslation(dictionary, "page", "missing.value")).toBe("missing.value");
  });

  it("falls back to the key for a non-string value", () => {
    expect(resolveTranslation(dictionary, "page", "count")).toBe("count");
  });

  it("falls back to the French dictionary for absent, empty, or non-string translations", () => {
    const incomplete = { page: { title: "Hello", greeting: "", summary: 42 } };
    expect(resolveTranslation(incomplete, "page", "title", undefined, dictionary)).toBe("Hello");
    expect(resolveTranslation(incomplete, "page", "nested.label", undefined, dictionary)).toBe("Libellé imbriqué");
    expect(resolveTranslation(incomplete, "page", "greeting", { name: "Ada" }, dictionary)).toBe("Bonjour Ada");
    expect(resolveTranslation(incomplete, "page", "summary", { name: "Ada", count: 0 }, dictionary)).toBe("Ada a 0 actions");
    expect(resolveTranslation({}, "page", "title", undefined, dictionary)).toBe("Bonjour");
    expect(resolveTranslation(incomplete, "page", "absent", undefined, dictionary)).toBe("absent");
  });

  it("interpolates literal values once without interpreting regex or replacement syntax", () => {
    const translations = { page: { label: "{x} / {x} / {y} / {missing}" } };
    expect(resolveTranslation(translations, "page", "label", {
      x: "$& {y}", y: "$1", "x.": "wrong",
    })).toBe("$& {y} / $& {y} / $1 / {missing}");
  });

  it("ignores inherited keys in dictionaries and interpolation values", () => {
    const inheritedDictionary = { __proto__: dictionary };
    expect(resolveTranslation(inheritedDictionary, "page", "title", undefined, dictionary)).toBe("Bonjour");
    expect(resolveTranslation({ page: { label: "{toString}" } }, "page", "label", {})).toBe("{toString}");
  });

  it("interpolates one value", () => {
    expect(resolveTranslation(dictionary, "page", "greeting", { name: "Ada" })).toBe("Bonjour Ada");
  });

  it("interpolates multiple values", () => {
    expect(resolveTranslation(dictionary, "page", "summary", { name: "Ada", count: 2 })).toBe("Ada a 2 actions");
  });
});

function collectCatalogVariables(dictionary: TranslationDictionary, prefix = ""): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(dictionary)) {
    const path = prefix ? prefix + "." + key : key;
    if (typeof value === "string") {
      result[path] = [...new Set([...value.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]!))].sort();
    } else {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Non-string translation: " + path);
      }
      Object.assign(result, collectCatalogVariables(value as TranslationDictionary, path));
    }
  }
  return result;
}

describe("shared FR/EN catalogs", () => {
  it("preserves terminal keys and interpolation variable names in both languages", () => {
    expect(collectCatalogVariables(en)).toEqual(collectCatalogVariables(fr));
  });

  it("uses the requested language or the French default on the server", () => {
    expect(getTranslation("methodologie", "en").t("header_suptitle")).toBe(en.methodologie.header_suptitle);
    for (const locale of ["fr", "unknown", "constructor"]) {
      expect(getTranslation("methodologie", locale).t("header_suptitle")).toBe(fr.methodologie.header_suptitle);
    }
  });
});
