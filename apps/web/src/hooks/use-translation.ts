"use client";

import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import fr from "../locales/fr.json";
import en from "../locales/en.json";
import { resolveTranslation, type TranslationValues } from "../lib/i18n/translation-core";

export function useTranslation(namespace: string) {
  const { locale } = useSitePreferences();
  const dict = locale === "en" ? en : fr;

  const t = (key: string, values?: TranslationValues) => resolveTranslation(dict, namespace, key, values, fr);

  return { t };
}
