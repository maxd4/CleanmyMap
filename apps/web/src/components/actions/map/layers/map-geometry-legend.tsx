import type { ReactNode } from "react";
import { Cigarette, Info, Trash2 } from "lucide-react";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import {
  ACTION_POLLUTION_COLOR_STOPS,
  AVAILABLE_INFRASTRUCTURE_CATEGORIES,
  CLEAN_PLACE_COLOR,
  INFRASTRUCTURE_CATEGORY_REGISTRY,
  INFRASTRUCTURE_ALERT_THRESHOLD,
  TRASH_SPOTTER_NEUTRAL_COLOR,
  resolveDynamicColor,
} from "../../map-marker-categories";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { CurrentPlaceStateMode } from "@/lib/actions/pollution/current-place-state";
import { POLLUTION_SCORE_UNAVAILABLE_COLOR } from "../scores/pollution-score-scope";
import { DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD, type PollutionScoreDisplayMethod } from "../scores/pollution-score-scope";
import { ACTIONS_MAP_SCORE_METHODS, isMapProjectionAvailable } from "../filters/actions-map-display-mode";
import { POLLUTION_SCORE_LOADING_COLOR } from "./map-layers.shared";

type LegendItem = {
  label: string;
  threshold: string;
  description: string;
  icon: ReactNode;
};

const pollutionLevelLabels = {
  blue: "Premier seuil",
  orange: "Moyenne",
  red: "Forte",
  violet: "Critique",
  black: "Extrême",
} as const;

const colorItems: LegendItem[] = ACTION_POLLUTION_COLOR_STOPS.map((stop, index) => {
  const nextStop = ACTION_POLLUTION_COLOR_STOPS[index + 1];
  const threshold = nextStop
    ? index === 0
      ? `< ${nextStop.threshold}`
      : `${stop.threshold}–${nextStop.threshold - 1}`
    : `≥ ${stop.threshold}`;

  return {
    label: stop.label.split(" · ")[0],
    threshold,
    description: pollutionLevelLabels[stop.key],
    icon: <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: resolveDynamicColor(stop.threshold) }} />,
  };
});

const otherStateItems: LegendItem[] = [
  { label: "Gris", threshold: "", description: "Mesures absentes · collecte nulle déclarée · référence indisponible", icon: <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: POLLUTION_SCORE_UNAVAILABLE_COLOR }} /> },
  { label: "En attente", threshold: "", description: "Référence en cours de chargement", icon: <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: POLLUTION_SCORE_LOADING_COLOR }} /> },
  { label: "Lieu propre", threshold: "", description: "Lieu déclaré propre", icon: <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: CLEAN_PLACE_COLOR }} /> },
  { label: "Signalement", threshold: "", description: "Donnée sans score", icon: <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: TRASH_SPOTTER_NEUTRAL_COLOR }} /> },
];

const infrastructureItems: LegendItem[] = AVAILABLE_INFRASTRUCTURE_CATEGORIES.map((category) => ({
  label: category.label,
  threshold: category.value === "combo"
    ? `Deux seuils ≥ ${INFRASTRUCTURE_ALERT_THRESHOLD}`
    : `≥ ${INFRASTRUCTURE_ALERT_THRESHOLD}`,
  description: category.description,
  icon: category.value === "bin"
    ? <Trash2 size={15} className="text-slate-700" aria-hidden="true" />
    : category.value === "ashtray"
      ? <Cigarette size={15} className="text-slate-700" aria-hidden="true" />
      : <span aria-hidden="true" className="h-3 w-3 rounded-full bg-violet-600" />,
}));

function LegendRow({ item, showThreshold = true }: { item: LegendItem; showThreshold?: boolean }) {
  return (
    <div role="listitem" className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2.5 border-b border-sky-100/80 py-2 last:border-b-0">
      <span className="flex shrink-0 items-center justify-center">{item.icon}</span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold text-slate-950">{item.label}</span>
        <span className="font-medium text-slate-600">{item.description}</span>
      </span>
      {showThreshold && item.threshold ? <span className="whitespace-nowrap text-xs font-semibold text-slate-700">{item.threshold}</span> : null}
    </div>
  );
}

function LegendGroup({ id, title, intro, items, showThreshold = true }: { id: string; title: string; intro?: string; items: LegendItem[]; showThreshold?: boolean }) {
  return (
    <section aria-labelledby={id} className="space-y-1.5">
      <h3 id={id} className="text-sm font-semibold text-slate-950">{title}</h3>
      {intro ? <p className="max-w-2xl text-sm font-medium leading-relaxed text-slate-800">{intro}</p> : null}
      <div role="list" className="divide-y divide-sky-100/80">
        {items.map((item) => <LegendRow key={item.label} item={item} showThreshold={showThreshold} />)}
      </div>
    </section>
  );
}

function resolveLegendScoreContext(
  scoreScope: PollutionScoreScope,
  displayMode: CurrentPlaceStateMode,
  scoreMethod: PollutionScoreDisplayMethod,
  locale: "fr" | "en",
) {
  const isDepartmentScope = scoreScope === "department";
  const isProjection = isMapProjectionAvailable(scoreScope, scoreMethod) && displayMode === "projected_today";
  const methodLabel = ACTIONS_MAP_SCORE_METHODS.find((option) => option.value === scoreMethod)?.label[locale] ?? "Maximum";
  const readingLabel = isDepartmentScope
    ? locale === "en" ? "Department comparison" : "Comparaison départementale"
    : isProjection
      ? locale === "en" ? "Projected score today" : "Score projeté aujourd’hui"
      : locale === "en" ? "Action-day historical score" : "Score historique le jour de l’action";
  const readingIntro = isDepartmentScope
    ? locale === "en" ? "Colors compare an action score with its department reference." : "Les couleurs comparent le score d’une action à la référence de son département."
    : isProjection
      ? locale === "en" ? "Estimated from the action and available history; a later eligible observation replaces the projection." : "Estimation à partir de l’action et de l’historique ; une observation admissible plus récente remplace la projection."
      : locale === "en" ? "Calculated from this action’s collection, independently of later measurements." : "Calculé à partir des collectes de cette action, indépendamment des mesures ultérieures.";
  return {
    isDepartmentScope,
    isProjection,
    methodLabel,
    readingLabel,
    readingIntro,
    referenceLabel: isDepartmentScope
      ? locale === "en" ? "Department reference" : "Référence départementale"
      : locale === "en" ? "Global reference" : "Référence globale",
    temporalLabel: isProjection
      ? locale === "en" ? "Projection today" : "Projection aujourd’hui"
      : locale === "en" ? "Action day" : "Jour de l’action",
    legendIntro: isDepartmentScope
      ? locale === "en" ? "Thresholds are specific to each department. Compare actions within one department." : "Les seuils sont propres à chaque département. Comparez les actions d’un même département."
      : locale === "en" ? "The same scale applies across the map." : "La même échelle s’applique à toute la carte.",
  };
}

export function MapGeometryLegend({
  scoreScope = "global",
  displayMode = "observed",
  scoreMethod = DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
  worldViewEnabled = false,
  onWorldViewToggle,
  locale = "fr",
}: {
  scoreScope?: PollutionScoreScope;
  displayMode?: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
  worldViewEnabled?: boolean;
  onWorldViewToggle?: () => void;
  locale?: "fr" | "en";
}) {
  const scoreContext = resolveLegendScoreContext(scoreScope, displayMode, scoreMethod, locale);

  return (
    <section role="note" aria-label="Légende de la carte" className="pointer-events-auto w-[min(25rem,calc(100vw-1.5rem))] max-h-[min(32rem,calc(100dvh-10rem))] min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl border border-sky-200/80 bg-white/95 p-4 text-slate-800 shadow-[0_18px_42px_-28px_rgba(14,165,233,0.45)] backdrop-blur-xl">
      <div className="flex items-start gap-2.5">
        <Info size={16} className="mt-0.5 shrink-0 text-sky-700" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="text-base font-semibold text-slate-950">{locale === "en" ? "Legend" : "Légende"}</p>
          <p className="text-sm font-medium leading-snug text-slate-600">{scoreContext.readingIntro}</p>
          <p className="text-xs font-semibold text-slate-700" aria-live="polite">{locale === "en" ? "Method" : "Méthode"}: {scoreContext.methodLabel} · {scoreContext.referenceLabel} · {scoreContext.temporalLabel}</p>
        </div>
      </div>

      {onWorldViewToggle ? (
        <button
          type="button"
          aria-pressed={worldViewEnabled}
          onClick={onWorldViewToggle}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-semibold text-sky-900 shadow-sm transition hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2"
        >
          {locale === "en"
            ? worldViewEnabled ? "Return to territory" : "View world"
            : worldViewEnabled ? "Revenir au territoire" : "Voir le monde"}
        </button>
      ) : null}

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Catégories principales de la légende">
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-slate-800"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundImage: `linear-gradient(90deg, ${ACTION_POLLUTION_COLOR_STOPS.map((stop) => resolveDynamicColor(stop.threshold)).join(", ")})` }} /><span className="min-w-0">Bleu → noir · {scoreContext.readingLabel}</span></div>
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-slate-800"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: CLEAN_PLACE_COLOR }} /><span className="min-w-0">Lieu propre</span></div>
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-slate-800"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: TRASH_SPOTTER_NEUTRAL_COLOR }} /><span className="min-w-0">Signalement · sans score</span></div>
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-slate-800"><span aria-hidden="true" className="text-base leading-none text-violet-600">◇</span><span className="min-w-0">Infrastructure</span></div>
      </div>

      <CmmDisclosure tone="sky" summary="Détails de la légende">
        <div className="mt-3 space-y-4">
          <LegendGroup id="map-legend-pollution" title={scoreContext.readingLabel} intro={scoreContext.legendIntro} items={colorItems} />
          <LegendGroup id="map-legend-other-states" title="Autres états" items={otherStateItems} showThreshold={false} />
          <LegendGroup
            id="map-legend-infrastructure"
            title="Infrastructures"
            intro="Besoins estimés à partir des collectes publiques d’action. Ces marqueurs ne recensent pas les équipements installés."
            items={infrastructureItems}
          />
          <section aria-labelledby="map-legend-infrastructure-unavailable" className="space-y-1.5">
            <h3 id="map-legend-infrastructure-unavailable" className="text-sm font-semibold text-slate-950">Sources non disponibles</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {INFRASTRUCTURE_CATEGORY_REGISTRY.filter((category) => !category.available).map((category) => (
                <li key={category.id}>{category.label} · Indisponible</li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="map-legend-geometry" className="space-y-2">
            <h3 id="map-legend-geometry" className="text-sm font-semibold text-slate-950">Géométries</h3>
            <div className="grid gap-2 text-sm font-medium leading-snug text-slate-700">
              <p className="flex items-center gap-2"><span className="h-0.5 w-6 shrink-0 bg-slate-700" aria-hidden="true" />Trait plein : trace GPS enregistrée, trace GPX fournie ou couverture observée</p>
              <p className="flex items-center gap-2"><span className="h-0.5 w-6 shrink-0 border-t-2 border-slate-700" aria-hidden="true" />Trait plein : parcours ou zone déclaré manuellement</p>
              <p className="flex items-center gap-2"><span className="h-0.5 w-6 shrink-0 border-t-2 border-dashed border-slate-700" aria-hidden="true" />Pointillé : parcours prévu ou estimé</p>
              <p className="flex items-center gap-2"><span className="h-3.5 w-6 shrink-0 rounded-sm border border-dashed border-slate-700 bg-slate-500/10" aria-hidden="true" />Contour de repère : zone sans nettoyage enregistré</p>
              <p className="flex items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full border border-slate-700 bg-slate-500/60" aria-hidden="true" />Point : localisation seule</p>
            </div>
            <p className="text-sm font-medium leading-snug text-slate-500">Les lignes s’épaississent selon le nombre de participants et le zoom.</p>
          </section>
          <a href="/methodologie#methodologie-carte-actions" className="inline-flex min-h-11 items-center text-sm font-semibold text-sky-800 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50">Comprendre la carte</a>
        </div>
      </CmmDisclosure>
    </section>
  );
}
