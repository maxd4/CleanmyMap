import { Answer, Locale } from "./assistant-constants";
import { getWastePedagogicalProjection } from "@/lib/waste";
import type { WasteCategorySlug } from "@/lib/waste";
import {
  buildAmbiguousCardboardAnswer, buildCanonicalWasteAnswer, buildCardboardConditionClarificationAnswer,
  buildGreasyCardboardAnswer, CARDBOARD_COMPOSITE_KEYWORDS, CARDBOARD_FOOD_CONTAMINATION_KEYWORDS,
  CARDBOARD_FOOD_REMAINS_KEYWORDS, CARDBOARD_GENERIC_CONTAMINATION_KEYWORDS,
  CARDBOARD_HAZARDOUS_CONTAMINATION_KEYWORDS, CARDBOARD_MATERIAL_KEYWORDS,
  CARDBOARD_NON_FOOD_CONTAMINATION_KEYWORDS, CARDBOARD_PACKAGE_KEYWORDS,
  CARDBOARD_UNQUALIFIED_REMAINS_KEYWORDS, CLEAN_CARDBOARD_KEYWORDS, CONFIRMED_CARDBOARD_PACKAGING_KEYWORDS,
  includesAny,
} from "./assistant-answer-shared";

type CardboardSignals = {
  isPackage: boolean;
  isMaterial: boolean;
  isConfirmedPackaging: boolean;
  isComposite: boolean;
  isExplicitlyClean: boolean;
  hasFoodRemains: boolean;
  hasFoodContamination: boolean;
  hasGenericContamination: boolean;
  hasHazardousContamination: boolean;
  hasUnqualifiedRemains: boolean;
  hasNonFoodContamination: boolean;
  isCanonicalPaperCardboard: boolean;
  canonicalSlug: WasteCategorySlug | null;
};

function cardboardSignals(text: string, canonicalSlug: WasteCategorySlug | null): CardboardSignals {
  const hasFoodRemains = includesAny(text, CARDBOARD_FOOD_REMAINS_KEYWORDS);
  return {
    isPackage: includesAny(text, CARDBOARD_PACKAGE_KEYWORDS),
    isMaterial: includesAny(text, CARDBOARD_MATERIAL_KEYWORDS),
    isConfirmedPackaging: includesAny(text, CARDBOARD_PACKAGE_KEYWORDS) || includesAny(text, CONFIRMED_CARDBOARD_PACKAGING_KEYWORDS),
    isComposite: includesAny(text, CARDBOARD_COMPOSITE_KEYWORDS),
    isExplicitlyClean: includesAny(text, CLEAN_CARDBOARD_KEYWORDS),
    hasFoodRemains,
    hasFoodContamination: includesAny(text, CARDBOARD_FOOD_CONTAMINATION_KEYWORDS),
    hasGenericContamination: includesAny(text, CARDBOARD_GENERIC_CONTAMINATION_KEYWORDS),
    hasHazardousContamination: includesAny(text, CARDBOARD_HAZARDOUS_CONTAMINATION_KEYWORDS),
    hasUnqualifiedRemains: includesAny(text, CARDBOARD_UNQUALIFIED_REMAINS_KEYWORDS) && !hasFoodRemains,
    hasNonFoodContamination: includesAny(text, CARDBOARD_NON_FOOD_CONTAMINATION_KEYWORDS),
    isCanonicalPaperCardboard: !canonicalSlug || canonicalSlug === "paper_cardboard",
    canonicalSlug,
  };
}

function hazardousCardboardAnswer(signals: CardboardSignals, locale: Locale): Answer | null {
  const isCardboard = signals.isMaterial || signals.isConfirmedPackaging;
  const hasUnclearRoute = signals.hasHazardousContamination || signals.isComposite;
  return isCardboard && signals.isCanonicalPaperCardboard && hasUnclearRoute
    ? buildAmbiguousCardboardAnswer(locale, signals.hasHazardousContamination ? "hazardous" : "material")
    : null;
}

function foodContaminatedCardboardAnswer(signals: CardboardSignals, locale: Locale, note: string | undefined): Answer | null {
  const hasFoodEvidence = signals.hasFoodContamination || signals.hasFoodRemains;
  const contaminationIsClear = !signals.hasUnqualifiedRemains && !signals.hasNonFoodContamination;
  if (!hasFoodEvidence || !signals.isCanonicalPaperCardboard || !contaminationIsClear) return null;
  return signals.isConfirmedPackaging
    ? buildGreasyCardboardAnswer(locale, note, signals.hasFoodRemains)
    : buildAmbiguousCardboardAnswer(locale, "material");
}

function genericContaminationAnswer(signals: CardboardSignals, locale: Locale): Answer | null {
  const isCardboard = signals.isMaterial || signals.isConfirmedPackaging;
  return signals.hasGenericContamination && isCardboard && signals.isCanonicalPaperCardboard
    ? buildAmbiguousCardboardAnswer(locale, "contamination")
    : null;
}

function cardboardMaterialAnswer(signals: CardboardSignals, locale: Locale): Answer | null {
  return signals.isMaterial && !signals.isConfirmedPackaging && signals.isCanonicalPaperCardboard
    ? buildAmbiguousCardboardAnswer(locale, "material")
    : null;
}

function cardboardConditionAnswer(signals: CardboardSignals, locale: Locale): Answer | null {
  const conditionIsUnknown = !signals.isExplicitlyClean && !signals.hasFoodContamination && !signals.hasFoodRemains && !signals.hasGenericContamination;
  return signals.isConfirmedPackaging && conditionIsUnknown && signals.isCanonicalPaperCardboard
    ? buildCardboardConditionClarificationAnswer(locale)
    : null;
}

function canonicalCardboardAnswer(signals: CardboardSignals, locale: Locale, note: string | undefined): Answer | null {
  if (signals.isExplicitlyClean && signals.isConfirmedPackaging && !signals.canonicalSlug) {
    return buildCanonicalWasteAnswer(getWastePedagogicalProjection("paper_cardboard", locale), locale, note);
  }
  return signals.canonicalSlug
    ? buildCanonicalWasteAnswer(getWastePedagogicalProjection(signals.canonicalSlug, locale), locale, note)
    : null;
}

export function buildCardboardAnswer(text: string, locale: Locale, publicSpaceReportNote: string | undefined, canonicalSlug: WasteCategorySlug | null): Answer | null {
  const signals = cardboardSignals(text, canonicalSlug);
  return hazardousCardboardAnswer(signals, locale)
    ?? foodContaminatedCardboardAnswer(signals, locale, publicSpaceReportNote)
    ?? genericContaminationAnswer(signals, locale)
    ?? cardboardMaterialAnswer(signals, locale)
    ?? cardboardConditionAnswer(signals, locale)
    ?? canonicalCardboardAnswer(signals, locale, publicSpaceReportNote);
}
