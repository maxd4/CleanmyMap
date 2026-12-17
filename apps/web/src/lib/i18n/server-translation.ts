import fr from "../../locales/fr.json";
import en from "../../locales/en.json";
import { resolveTranslation, type TranslationValues } from "./translation-core";

export function getTranslation(namespace: string, locale: string) {
  const dict = locale === "en" ? en : fr;

  const t = (key: string, values?: TranslationValues) => resolveTranslation(dict, namespace, key, values, fr);

  return { t };
}
