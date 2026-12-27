import { Answer, Locale } from "./assistant-constants";
import { findWasteCategorySlug } from "@/lib/waste";
import { buildCardboardAnswer } from "./assistant-answer-cardboard";
import { buildContextualAnswer, buildDedicatedItemAnswer } from "./assistant-answer-specialized";
import { createDefaultAnswer, includesAny, normalizeText } from "./assistant-answer-shared";

export function buildAnswer(question: string, locale: Locale): Answer {
  const text = normalizeText(question);

  if (!text) {
    return createDefaultAnswer(locale);
  }

  const wantsReport = includesAny(text, [
    "dans ma rue",
    "dans-ma-rue",
    "dansmarue",
    "declarer",
    "déclarer",
    "signalement",
    "report",
    "application",
  ]);

  const publicSpace = includesAny(text, [
    "rue",
    "trottoir",
    "route",
    "parc",
    "square",
    "allee",
    "allée",
    "voirie",
    "espace public",
    "depot sauvage",
    "dépôt sauvage",
    "corbeille",
    "poubelle publique",
    "mobilier",
    "encombrant",
  ]);

  const publicSpaceReportNote = wantsReport && publicSpace
    ? locale === "fr"
      ? "Si cet objet est abandonné dans l'espace public, un signalement sur DansMaRue peut compléter le tri."
      : "If this item is abandoned in public space, a DansMaRue-style report can complement the sorting guidance."
    : undefined;
  const fallbackBin =
    locale === "fr"
      ? "à défaut: poubelle grise / ordures ménagères"
      : "if impossible: residual waste bin";

  const canonicalSlug = findWasteCategorySlug(text);
  const cardboardAnswer = buildCardboardAnswer(text, locale, publicSpaceReportNote, canonicalSlug);
  if (cardboardAnswer) return cardboardAnswer;

  const dedicatedAnswer = buildDedicatedItemAnswer(text, locale, fallbackBin, publicSpaceReportNote);
  if (dedicatedAnswer) return dedicatedAnswer;

  const contextualAnswer = buildContextualAnswer(text, locale, fallbackBin, wantsReport, publicSpace);
  if (contextualAnswer) return contextualAnswer;

  return createDefaultAnswer(locale);
}

// Tone presentation is owned by the current UI surface, not this answer model.
