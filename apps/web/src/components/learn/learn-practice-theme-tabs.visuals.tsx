import { Battery, Droplets, GlassWater, Leaf, Package, Recycle, ShieldAlert, Sprout } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import type { LearnPracticeThemeId } from "@/lib/learning/practice/themes";

const SORTING_EXAMPLES = [
  { icon: Package, title: { fr: "Emballages et papiers", en: "Packaging and paper" }, detail: { fr: "Vides, non imbriqués. Bac de tri selon la consigne locale.", en: "Empty, not nested. Follow local recycling instructions." } },
  { icon: GlassWater, title: { fr: "Emballages en verre", en: "Glass packaging" }, detail: { fr: "Bouteilles, pots et bocaux : conteneur à verre.", en: "Bottles and jars: glass collection container." } },
  { icon: Sprout, title: { fr: "Biodéchets", en: "Food waste" }, detail: { fr: "Épluchures et restes alimentaires : collecte ou compost selon les consignes.", en: "Food scraps: collection or compost according to local rules." } },
  { icon: Battery, title: { fr: "Déchets dangereux", en: "Hazardous waste" }, detail: { fr: "Piles et produits chimiques : filière dédiée, jamais dans le bac emballages.", en: "Batteries and chemicals: dedicated collection, never packaging bins." } },
];

export function ThemeVisualBlock({ locale, theme }: { locale: LearnLocale; theme: LearnPracticeThemeId }) {
  if (theme === "tri") return (
    <CmmCard tone="slate" className="space-y-3 p-4">
      <h3 className="text-lg font-bold cmm-text-primary">{locale === "fr" ? "Catégories utiles" : "Useful categories"}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {SORTING_EXAMPLES.map(({ icon: Icon, title, detail }) => (
          <div key={title.fr} className="flex items-start gap-3 rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3">
            <Icon size={24} className="shrink-0 text-[color:var(--cmm-family-heading)]" aria-hidden="true" />
            <div className="min-w-0"><h4 className="font-bold cmm-text-primary">{title[locale]}</h4><p className="mt-1 cmm-text-small cmm-text-secondary">{detail[locale]}</p></div>
          </div>
        ))}
      </div>
      <p className="flex items-start gap-2 cmm-text-small cmm-text-primary"><ShieldAlert size={18} className="shrink-0" aria-hidden="true" />{locale === "fr" ? "Ne pas manipuler un déchet inconnu ou dangereux lors d’une collecte. Le signaler." : "Do not handle unknown or hazardous waste during a cleanup. Report it."}</p>
      <a href="https://quefairedemesdechets.ademe.fr/categories/emballages/" className="cmm-text-small font-semibold underline cmm-text-primary" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{locale === "fr" ? "Consignes de tri · ADEME" : "Sorting guidance · ADEME"}</a>
    </CmmCard>
  );
  if (theme !== "compost") return null;
  return (
    <CmmCard tone="family" className="space-y-4 p-4">
      <h3 className="text-lg font-bold cmm-text-primary">{locale === "fr" ? "Équilibrer les apports" : "Balance compost inputs"}</h3>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        <div className="flex items-start gap-3 rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3"><Droplets size={24} className="shrink-0" aria-hidden="true" /><div><h4 className="font-bold cmm-text-primary">{locale === "fr" ? "Matières humides" : "Wet materials"}</h4><p className="cmm-text-small cmm-text-secondary">{locale === "fr" ? "Épluchures, restes végétaux, marc." : "Peels, plant leftovers, coffee grounds."}</p></div></div>
        <span className="text-center text-xl font-bold cmm-text-primary" aria-label={locale === "fr" ? "Mélanger avec" : "Mix with"}>+</span>
        <div className="flex items-start gap-3 rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3"><Leaf size={24} className="shrink-0" aria-hidden="true" /><div><h4 className="font-bold cmm-text-primary">{locale === "fr" ? "Matières sèches" : "Dry materials"}</h4><p className="cmm-text-small cmm-text-secondary">{locale === "fr" ? "Feuilles mortes, broyat, carton non plastifié." : "Dry leaves, wood chips, uncoated cardboard."}</p></div></div>
      </div>
      <p className="flex items-center gap-2 font-semibold cmm-text-primary"><Recycle size={18} aria-hidden="true" />{locale === "fr" ? "Aération et humidité : brasser et surveiller" : "Airflow and moisture: mix and monitor"}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3"><h4 className="font-bold cmm-text-primary">{locale === "fr" ? "Trop humide / mauvaises odeurs" : "Too wet / unpleasant smells"}</h4><p className="cmm-text-small cmm-text-secondary">{locale === "fr" ? "Ajouter des matières sèches et aérer." : "Add dry materials and aerate."}</p></div>
        <div className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3"><h4 className="font-bold cmm-text-primary">{locale === "fr" ? "Trop sec" : "Too dry"}</h4><p className="cmm-text-small cmm-text-secondary">{locale === "fr" ? "Humidifier progressivement et mélanger." : "Moisten gradually and mix."}</p></div>
      </div>
      <a href="https://agirpourlatransition.ademe.fr/particuliers/reduire-dechets/composter-pailler/regles-pour-reussir-compost" className="cmm-text-small font-semibold underline cmm-text-primary" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{locale === "fr" ? "Réussir son compost · ADEME" : "Composting guidance · ADEME"}</a>
    </CmmCard>
  );
}
