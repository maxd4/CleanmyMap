"use client";

import { Loader2, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ActionLocationCoordinates } from "@/lib/actions/types";
import type { CountryCode } from "@/lib/user-location-preference";
import { useActionAddressAutocomplete } from "./hooks/use-action-address-autocomplete";
import { useQaPreviewMode } from "./qa-preview-context";

export type ActionAddressAutocompleteProps = {
  id: string;
  name?: string;
  icon?: React.ElementType;
  label: React.ReactNode;
  placeholder: string;
  value: string;
  onChange: (value: string, coordinates?: ActionLocationCoordinates | null) => void;
  optional?: boolean;
  required?: boolean;
  helperText: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  hideLabel?: boolean;
  countryCode?: CountryCode;
  coordinates?: ActionLocationCoordinates | null;
  appearance?: "default" | "neutral";
};

export function ActionAddressAutocomplete({
  id,
  name,
  icon: Icon = MapPin,
  label,
  placeholder,
  value,
  onChange,
  optional,
  required,
  helperText,
  ariaInvalid,
  ariaDescribedBy,
  hideLabel = false,
  countryCode,
  coordinates,
  appearance = "default",
}: ActionAddressAutocompleteProps) {
  const behavior = useActionAddressAutocomplete({ value, onChange, countryCode, qaPreview: useQaPreviewMode() });

  return (
    <div className="cmm-field">
      <span className={hideLabel ? "sr-only" : appearance === "neutral" ? "cmm-field-label" : "flex items-center gap-1.5 text-xs font-medium text-emerald-950"}>
        <label htmlFor={id}>{label}</label>
        {optional ? <span className="rounded-full bg-[#ECF8EF] px-1.5 py-0.5 cmm-text-caption text-emerald-950">optionnel</span> : null}
      </span>
      <div className="relative">
        <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-950"><Icon size={15} /></div>
        <input
          id={id}
          name={name}
          type="text"
          autoComplete="off"
          placeholder={placeholder}
          className={cn("h-11 w-full rounded-xl border pl-9 pr-10 text-sm font-medium outline-none transition focus:ring-2", appearance === "neutral" ? "border-slate-300 bg-white text-slate-950 placeholder:text-slate-500 focus:border-emerald-600 focus:ring-emerald-500/20" : "border-emerald-200/70 bg-[#F3FBF6] text-emerald-950 placeholder:text-emerald-900 focus:border-sky-400 focus:ring-sky-500/15")}
          value={value}
          required={required}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={behavior.hasVisibleSuggestions}
          aria-controls={behavior.listboxId}
          aria-activedescendant={behavior.hasVisibleSuggestions
            ? `${behavior.listboxId}-option-${behavior.highlightedIndex}`
            : undefined}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          onChange={behavior.handleChange}
          onFocus={behavior.handleFocus}
          onBlur={behavior.handleBlur}
          onKeyDown={behavior.handleKeyDown}
        />
        {behavior.hasVisibleSuggestions && behavior.isLoading ? (
          <div className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-emerald-900"><Loader2 size={14} className="animate-spin" /></div>
        ) : null}
        {behavior.hasVisibleSuggestions ? (
          <div className="absolute left-0 right-0 top-[calc(100%+0.5rem)] z-30 overflow-hidden rounded-[1.35rem] border border-emerald-200/80 bg-white shadow-[0_22px_44px_-24px_rgba(16,24,40,0.35)]">
            <div className="border-b border-emerald-100 bg-[#F7FCF9] px-4 py-2 cmm-text-caption font-black uppercase tracking-[0.18em] text-emerald-950">{helperText}</div>
            <div id={behavior.listboxId} role="listbox" className="max-h-72 overflow-auto p-1.5">
              {behavior.suggestions.map((suggestion, index) => {
                const optionIndex = index;
                const isHighlighted = optionIndex === behavior.highlightedIndex;
                return (
                  <button
                    key={`${suggestion.label}-${index}`}
                    id={`${behavior.listboxId}-option-${optionIndex}`}
                    type="button"
                    role="option"
                    aria-selected={isHighlighted}
                    onMouseDown={(event) => { event.preventDefault(); behavior.selectSuggestion(suggestion); }}
                    onMouseEnter={() => behavior.setHighlightedIndex(optionIndex)}
                    className={cn("flex w-full items-start gap-3 rounded-[1rem] px-3 py-2.5 text-left transition-colors", isHighlighted ? "bg-emerald-50 text-emerald-950" : "hover:bg-emerald-50/70")}
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700"><MapPin size={14} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-emerald-950">{suggestion.label}</span>
                      <span className="mt-0.5 block truncate text-xs text-emerald-900">{suggestion.subtitle}</span>
                    </span>
                  </button>
                );
              })}
              {behavior.searchState !== "results" ? <div role="status" className="px-4 py-3 text-sm text-slate-700">
                {behavior.searchState === "loading"
                  ? "Recherche des lieux en cours…"
                  : behavior.searchState === "unavailable"
                    ? "Les fournisseurs sont indisponibles. Vous pouvez saisir le lieu librement."
                    : behavior.searchState === "empty"
                      ? "Aucun lieu trouvé. Vous pouvez saisir le lieu librement."
                      : "Saisissez au moins 3 caractères pour rechercher un lieu."}
              </div> : null}
              {behavior.trimmedValue ? <button
                id={`${behavior.listboxId}-option-${behavior.suggestions.length}`}
                type="button"
                role="option"
                aria-selected={behavior.highlightedIndex === behavior.suggestions.length}
                onMouseDown={(event) => { event.preventDefault(); behavior.selectFreeAddress(); }}
                onMouseEnter={() => behavior.setHighlightedIndex(behavior.suggestions.length)}
                className={cn("block w-full rounded-[1rem] px-3 py-2.5 text-left text-sm font-semibold text-amber-900 transition-colors", behavior.highlightedIndex === behavior.suggestions.length ? "bg-amber-50" : "hover:bg-amber-50/70")}
              >Utiliser « {behavior.trimmedValue} » · Sans coordonnées</button> : null}
            </div>
          </div>
        ) : null}
      </div>
      <p role="status" className="text-xs text-emerald-950">
        {behavior.isReferenced ? "Référencé · adresse exacte et coordonnées issues d’une suggestion" : coordinates && Number.isFinite(coordinates.latitude) && Number.isFinite(coordinates.longitude) ? "Coordonnées présentes" : value.trim() ? "Adresse sans coordonnées" : "Localisation à préciser"}
      </p>
      <button
        type="button"
        onClick={behavior.requestLocationBias}
        aria-pressed={behavior.hasLocationBias}
        className="min-h-10 rounded-lg border border-emerald-700/30 px-3 text-xs font-semibold text-emerald-950 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        {behavior.hasLocationBias ? "Proximité activée" : "Favoriser les lieux proches de ma position"}
      </button>
      {behavior.locationError ? <p role="status" className="text-xs text-amber-900">{behavior.locationError}</p> : null}
    </div>
  );
}
