export type TranslationDictionary = Record<string, unknown>;
export type TranslationValues = Record<string, string | number>;

function resolveNestedTranslationValue(
  dictionary: TranslationDictionary,
  namespace: string,
  key: string,
): unknown {
  if (!Object.hasOwn(dictionary, namespace)) return undefined;
  let result: unknown = dictionary[namespace];

  for (const part of key.split(".")) {
    if (!result || typeof result !== "object" || !Object.hasOwn(result, part)) {
      return undefined;
    }
    result = (result as Record<string, unknown>)[part];
  }

  return result;
}

export function resolveTranslation(
  dictionary: TranslationDictionary,
  namespace: string,
  key: string,
  values?: TranslationValues,
  fallbackDictionary?: TranslationDictionary,
): string {
  let result = resolveNestedTranslationValue(dictionary, namespace, key);
  if ((typeof result !== "string" || !result) && fallbackDictionary && fallbackDictionary !== dictionary) {
    result = resolveNestedTranslationValue(fallbackDictionary, namespace, key);
  }
  if (typeof result !== "string" || !result) {
    return key;
  }

  if (!values) {
    return result;
  }

  // Replace placeholders once; replacement values are literal text, not regex
  // replacements or further interpolation instructions.
  return result.replace(/\{([^{}]+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  );
}
