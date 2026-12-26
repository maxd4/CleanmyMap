import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import { buildImpactMagnitudeSnapshot, type ImpactMagnitudeInputs } from "@/lib/learning/impact-magnitude";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { LearnComprendreEvidenceDetails, LearnComprendreReferenceCards } from "./learn-comprendre-ssr-sections";

const COMPARATOR_INPUTS: ImpactMagnitudeInputs = { cigaretteButts: 10, wasteKg: 20, volunteerMinutes: 30 };

export function LearnComprendreSsrContent({ locale }: { locale: LearnLocale }) {
  const fr = locale === "fr";
  const comparator = buildImpactMagnitudeSnapshot(COMPARATOR_INPUTS, IMPACT_PROXY_CONFIG.factors);
  return (
    <section aria-labelledby="learn-comprendre-ssr-title" className="space-y-4">
      <h2 id="learn-comprendre-ssr-title" className="text-xl font-bold cmm-text-primary">{fr ? "Les repères essentiels avant les graphiques" : "Essential cues before the charts"}</h2>
      <LearnComprendreReferenceCards locale={locale} waterLiters={comparator.waterLiters} />
      <LearnComprendreEvidenceDetails locale={locale} />
      <p className="cmm-text-small">{fr ? "Ces résumés orientent la lecture. Les onglets donnent accès aux sources, hypothèses et outils correspondants." : "These summaries guide reading. The tabs open the corresponding sources, assumptions and tools."}</p>
    </section>
  );
}
