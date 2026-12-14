import { BookOpen, Droplets, Globe, Target } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import { GIEC_REPORTS } from "@/data/content/giec-reports";
import { SUSTAINABLE_GOALS } from "@/data/content/sustainable-goals";
import { PLANETARY_BOUNDARIES, PLANETARY_BOUNDARIES_REFERENCE } from "./planetary-boundaries-data";
import { buildImpactMagnitudeSnapshot, type ImpactMagnitudeInputs } from "@/lib/learning/impact-magnitude";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { formatLearnNumber } from "@/lib/learning/format-learn-number";

const COMPARATOR_INPUTS: ImpactMagnitudeInputs = { cigaretteButts: 10, wasteKg: 20, volunteerMinutes: 30 };

export function LearnComprendreSsrContent({ locale }: { locale: LearnLocale }) {
  const fr = locale === "fr";
  const comparator = buildImpactMagnitudeSnapshot(COMPARATOR_INPUTS, IMPACT_PROXY_CONFIG.factors);
  const crossed = PLANETARY_BOUNDARIES.filter((boundary) => boundary.status === "transgressed").length;
  return (
    <section aria-labelledby="learn-comprendre-ssr-title" className="space-y-4">
      <h2 id="learn-comprendre-ssr-title" className="text-xl font-bold cmm-text-primary">{fr ? "Les repères essentiels avant les graphiques" : "Essential cues before the charts"}</h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <CmmCard as="article" tone="family" className="space-y-3">
          <BookOpen className="h-6 w-6 text-amber-800 dark:text-amber-300" aria-hidden="true" />
          <h3 className="font-bold cmm-text-primary">{fr ? "GIEC" : "IPCC"}</h3>
          <p className="text-3xl font-bold tabular-nums cmm-text-primary">{GIEC_REPORTS.length}</p>
          <p className="cmm-text-body">{fr ? "Contributions et synthèse du sixième cycle, 2021–2023." : "Contributions and synthesis of the sixth cycle, 2021–2023."}</p>
          <a className="text-sm font-semibold underline text-amber-900 dark:text-amber-200" href={GIEC_REPORTS[GIEC_REPORTS.length - 1]?.sourceUrl} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Source : GIEC" : "Source: IPCC"}</a>
        </CmmCard>
        <CmmCard as="article" tone="family" className="space-y-3">
          <Globe className="h-6 w-6 text-amber-800 dark:text-amber-300" aria-hidden="true" />
          <h3 className="font-bold cmm-text-primary">{fr ? "Limites planétaires" : "Planetary boundaries"}</h3>
          <p className="text-3xl font-bold tabular-nums cmm-text-primary">{crossed}/{PLANETARY_BOUNDARIES.length}</p>
          <div className="grid grid-cols-9 gap-1" aria-hidden="true">{PLANETARY_BOUNDARIES.map((boundary) => <span key={boundary.id} className={`h-3 rounded ${boundary.status === "transgressed" ? "bg-rose-600" : "bg-emerald-600"}`} />)}</div>
          <p className="cmm-text-body">{fr ? "Limites franchies, évaluation 2026. Les processus ne sont pas commensurables." : "Boundaries transgressed in the 2026 assessment. Processes are not commensurable."}</p>
          <a className="text-sm font-semibold underline text-amber-900 dark:text-amber-200" href={PLANETARY_BOUNDARIES_REFERENCE.url} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{PLANETARY_BOUNDARIES_REFERENCE.label}</a>
        </CmmCard>
        <CmmCard as="article" tone="family" className="space-y-3">
          <Target className="h-6 w-6 text-amber-800 dark:text-amber-300" aria-hidden="true" />
          <h3 className="font-bold cmm-text-primary">{fr ? "Objectifs de développement durable" : "Sustainable Development Goals"}</h3>
          <p className="text-3xl font-bold tabular-nums cmm-text-primary">{SUSTAINABLE_GOALS.length}</p>
          <p className="cmm-text-body">{fr ? "Objectifs de l'ONU adoptés en 2015, horizon 2030." : "UN goals adopted in 2015 for 2030."}</p>
          <a className="text-sm font-semibold underline text-amber-900 dark:text-amber-200" href={fr ? "https://sdgs.un.org/fr/goals" : "https://sdgs.un.org/goals"} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Source : ONU" : "Source: UN"}</a>
        </CmmCard>
        <CmmCard as="article" tone="family" className="space-y-3">
          <Droplets className="h-6 w-6 text-sky-700 dark:text-sky-300" aria-hidden="true" />
          <h3 className="font-bold cmm-text-primary">{fr ? "Ordre de grandeur" : "Order of magnitude"}</h3>
          <p className="text-3xl font-bold tabular-nums cmm-text-primary">{formatLearnNumber(locale, comparator.waterLiters)} L</p>
          <p className="cmm-text-body">{fr ? "Volume potentiellement exposé à la pollution de 10 mégots, selon le proxy CleanMyMap. Ni eau économisée ni eau mesurée." : "Volume potentially exposed to pollution from 10 cigarette butts under the CleanMyMap proxy. Neither water saved nor measured."}</p>
          <a className="text-sm font-semibold underline text-amber-900 dark:text-amber-200" href="/methodologie">{IMPACT_PROXY_CONFIG.version}</a>
        </CmmCard>
      </div>
      <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
        <summary className="cursor-pointer font-semibold cmm-text-primary">{fr ? "Ce que l’on sait des mégots abandonnés" : "What is known about discarded cigarette butts"}</summary>
        <div className="mt-3 space-y-3 cmm-text-body">
          <p>{fr ? "Les mégots de cigarettes peuvent libérer de la nicotine, des métaux et d’autres résidus. Des essais de laboratoire ont observé une toxicité pour des poissons d’eau douce et marins; l’effet dépend des conditions d’exposition et ne fournit pas un coefficient universel de toxicité." : "Cigarette butts can release nicotine, metals and other residues. Laboratory tests observed toxicity to marine and freshwater fish; effects depend on exposure conditions and do not provide a universal toxicity coefficient."} <a className="underline" href="https://www.ineris.fr/fr/etude-filieres-recyclage-megots-cigarettes" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "INERIS (2019), caractérisation des résidus" : "INERIS (2019), residue characterization"}</a>; <a className="underline" href="https://doi.org/10.1136/tc.2010.040170" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Slaughter et al. (2011), essais de toxicité" : "Slaughter et al. (2011), toxicity tests"}</a></p>
          <p>{fr ? "Une étude de terrain a observé le transfert de nicotine de mégots vers le sol puis son absorption par des plantes dans les conditions étudiées. Cela ne quantifie pas un effet général sur les sols ou la biodiversité." : "A field study observed nicotine transfer from butts into soil and uptake by plants under the studied conditions. It does not quantify a general effect on soils or biodiversity."} <a className="underline" href="https://pubmed.ncbi.nlm.nih.gov/29454497/" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Selmar et al. (2018)" : "Selmar et al. (2018)"}</a></p>
          <p>{fr ? "Les filtres contiennent de l’acétate de cellulose. Une étude expérimentale récente a mesuré des effets biologiques de microplastiques de filtres chez certaines espèces terrestres et aquatiques; ces résultats ne démontrent pas un niveau d’impact sur la biodiversité en milieu naturel." : "Filters contain cellulose acetate. A recent experiment measured biological effects of filter microplastics in some terrestrial and aquatic species; these results do not establish an impact level for biodiversity in natural settings."} <a className="underline" href="https://pubmed.ncbi.nlm.nih.gov/40185183/" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Dolar et al. (2025)" : "Dolar et al. (2025)"}</a></p>
          <p>{fr ? "Le proxy CleanMyMap exprime un volume potentiel exposé à la pollution, pas une quantité d’eau réellement dépolluée. Il est distinct de l’eau consommée calculée en ACV. Les valeurs d’un mégot de cigarette ne s’appliquent pas aux sachets de nicotine." : "The CleanMyMap proxy expresses a potential volume exposed to pollution, not water actually remediated. It is separate from LCA water consumption. Cigarette-butt values do not apply to nicotine pouches."}</p>
        </div>
      </details>
      <p className="cmm-text-small">{fr ? "Ces résumés orientent la lecture. Les onglets donnent accès aux sources, hypothèses et outils correspondants." : "These summaries guide reading. The tabs open the corresponding sources, assumptions and tools."}</p>
    </section>
  );
}
