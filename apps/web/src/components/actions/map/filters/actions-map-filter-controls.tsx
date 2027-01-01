"use client";

import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import {
  AVAILABLE_INFRASTRUCTURE_CATEGORIES,
  UNAVAILABLE_INFRASTRUCTURE_CATEGORIES,
  type InfrastructureNeed,
  type MarkerCategory,
} from "@/components/actions/map-marker-categories";
import {
  ACTION_CONTEXT_PRESENTATIONS,
  ACTION_CONTEXT_FILTER_VALUES,
  type ActionContextFilter,
} from "@/lib/actions/action-context";
import type {
  ActionsMapFilters,
  ActionsMapDateScope,
} from "./actions-map-filters.utils";

const POLLUTION_CATEGORY_LABELS: Array<{ value: Exclude<MarkerCategory, InfrastructureNeed>; label: string }> = [
  { value: "blue", label: "Premier seuil" },
  { value: "unavailable", label: "Indisponible" },
  { value: "orange", label: "Moyen" },
  { value: "red", label: "Fort" },
  { value: "violet", label: "Critique" },
  { value: "black", label: "Extrême" },
  { value: "green", label: "Lieux propres" },
];

type ActionsMapFilterControlsProps = {
  filters: ActionsMapFilters;
  categoryCounts: Partial<Record<MarkerCategory, number>>;
  onZoneQueryChange: (zoneQuery: string) => void;
  onDateScopeChange: (dateScope: ActionsMapDateScope) => void;
  onCategoryToggle: (category: MarkerCategory) => void;
  onContextFilterChange?: (contextFilter: ActionContextFilter) => void;
  onPloggingOnlyChange?: (ploggingOnly: boolean) => void;
  onReset: () => void;
};

export function ActionsMapFilterControls({
  filters,
  categoryCounts,
  onZoneQueryChange,
  onDateScopeChange,
  onCategoryToggle,
  onContextFilterChange,
  onPloggingOnlyChange,
  onReset,
}: ActionsMapFilterControlsProps) {
  return (
    <div className="grid w-full grid-cols-1 gap-3 sm:gap-4">
      <label className="min-w-0 flex flex-col gap-2 lg:col-span-full">
        <span className="text-sm font-semibold text-slate-800">
          Filtrer les éléments de cette vue
        </span>
        <div className="flex min-w-0 overflow-hidden rounded-2xl border border-sky-200/80 bg-white shadow-[0_10px_28px_-18px_rgba(14,165,233,0.16)] transition focus-within:border-sky-400 focus-within:ring-4 focus-within:ring-sky-400/12">
          <span className="flex items-center justify-center px-3 text-sky-700">
            <Search size={15} />
          </span>
          <input
            type="search"
            value={filters.zoneQuery}
            onChange={(event) => onZoneQueryChange(event.target.value)}
            placeholder="Commune, quartier, arrondissement, lieu..."
            aria-label="Filtrer les éléments de cette vue"
            className="h-11 min-w-0 flex-1 bg-transparent px-0 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400"
          />
          {filters.zoneQuery ? (
            <button
              type="button"
              onClick={() => onZoneQueryChange("")}
              aria-label="Effacer la recherche de zone"
              className="flex min-h-11 min-w-11 items-center justify-center text-slate-500 transition hover:text-slate-950"
            >
              <X size={15} />
            </button>
          ) : null}
        </div>
        <p className="text-sm font-medium leading-snug text-slate-500">
          Recherche parmi les éléments déjà chargés. Aucune adresse externe n’est recherchée.
        </p>
      </label>

      <label className="inline-flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-800">
        <input type="checkbox" name="ploggingOnly" checked={filters.ploggingOnly} onChange={(event) => onPloggingOnlyChange?.(event.target.checked)} className="size-4 accent-emerald-700" />
        Plogging seulement
      </label>

      <div className="min-w-0 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(9rem,1fr)_auto]">
        <label className="min-w-0 flex flex-col gap-1">
          <span className="text-sm font-semibold text-slate-800">
            Période
          </span>
          <select
            value={filters.dateScope}
            onChange={(event) =>
              onDateScopeChange(event.target.value as ActionsMapDateScope)
            }
            className="h-11 w-full min-w-0 rounded-2xl border border-sky-200/80 bg-white px-3 text-sm font-bold text-slate-950 shadow-[0_10px_28px_-18px_rgba(14,165,233,0.16)] outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-400/12 focus-visible:ring-4 focus-visible:ring-sky-400/20"
          >
            <option value="current_year">Année en cours</option>
            <option value="all_time">Depuis la création</option>
          </select>
        </label>

        <label className="min-w-0 flex flex-col gap-1">
          <span className="text-sm font-semibold text-slate-800">
            Contexte d&apos;action
          </span>
          <select
            value={filters.contextFilter}
            onChange={(event) =>
              onContextFilterChange?.(event.target.value as ActionContextFilter)
            }
            className="h-11 w-full min-w-0 rounded-2xl border border-sky-200/80 bg-white px-3 text-sm font-bold text-slate-950 shadow-[0_10px_28px_-18px_rgba(14,165,233,0.16)] outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-400/12 focus-visible:ring-4 focus-visible:ring-sky-400/20"
          >
            <option value="all">Tous les contextes</option>
            {ACTION_CONTEXT_FILTER_VALUES.filter((value) => value !== "all").map((value) => (
              <option key={value} value={value}>
                {ACTION_CONTEXT_PRESENTATIONS[value].glyph} {ACTION_CONTEXT_PRESENTATIONS[value].label}
              </option>
            ))}
          </select>
          <span className="text-xs font-medium text-slate-500">
            Le contexte est la classification persistée de l&apos;action ; une absence reste non classée.
          </span>
        </label>

        <button
          type="button"
          onClick={onReset}
          className="mt-1 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-sky-200/80 bg-sky-100 px-4 text-sm font-semibold text-slate-950 shadow-[0_10px_28px_-18px_rgba(14,165,233,0.16)] transition hover:border-sky-300 hover:bg-sky-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-400/20 lg:mt-auto lg:w-auto"
        >
          <RotateCcw size={14} />
          Réinitialiser filtres et calques
        </button>
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <SlidersHorizontal size={13} />
          Catégories visibles
        </div>
        <div className="space-y-3">
          <CategoryToggleGroup
            label="Couleurs de pollution et lieux propres"
            categories={POLLUTION_CATEGORY_LABELS}
            filters={filters}
            categoryCounts={categoryCounts}
            onCategoryToggle={onCategoryToggle}
          />
          <CategoryToggleGroup
            label="Besoins estimés à partir des collectes"
            categories={AVAILABLE_INFRASTRUCTURE_CATEGORIES}
            filters={filters}
            categoryCounts={categoryCounts}
            onCategoryToggle={onCategoryToggle}
          />
          <ul className="space-y-1 text-xs text-slate-600" aria-label="Sources d’infrastructure indisponibles">
            {UNAVAILABLE_INFRASTRUCTURE_CATEGORIES.map((category) => (
              <li key={category.id}>
                {category.label} · Indisponible — {category.reason}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function CategoryToggleGroup({
  label,
  categories,
  filters,
  categoryCounts,
  onCategoryToggle,
}: {
  label: string;
  categories: readonly { value: MarkerCategory; label: string }[];
  filters: ActionsMapFilters;
  categoryCounts: Partial<Record<MarkerCategory, number>>;
  onCategoryToggle: (category: MarkerCategory) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-xs font-semibold text-slate-700">{label}</legend>
      <div className="-mx-1 flex gap-2 overflow-x-auto pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {categories.map((category) => {
          const selected = filters.visibleCategories[category.value];
          const count = categoryCounts[category.value] ?? 0;
          return (
            <button
              key={category.value}
              type="button"
              aria-pressed={selected}
              aria-label={`${category.label}, ${count} action${count > 1 ? "s" : ""}${selected ? ", visible" : ", masquée"}`}
              onClick={() => onCategoryToggle(category.value)}
              className={[
                "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition",
                selected
                  ? "border-sky-300 bg-sky-200 text-slate-950 shadow-[0_10px_28px_-18px_rgba(14,165,233,0.18)]"
                  : "border-sky-200 bg-white text-slate-700 hover:border-sky-300 hover:text-slate-950",
                "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-400/20",
              ].join(" ")}
            >
              <span>{category.label}</span>
              <span
                aria-hidden="true"
                className={[
                  "inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold leading-none",
                  selected ? "bg-sky-50 text-slate-950" : "bg-sky-100 text-slate-700",
                ].join(" ")}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
