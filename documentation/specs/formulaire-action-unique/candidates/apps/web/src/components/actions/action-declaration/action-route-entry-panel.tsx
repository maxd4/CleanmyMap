"use client";

import { useState, type ReactNode } from "react";

type EntryMode = "describe" | "gpx" | "image" | "generate";
const ENTRY_LABELS: Record<EntryMode, string> = {
  describe: "Décrire", gpx: "Importer GPX", image: "Ajouter une image", generate: "Générer",
};

export function ActionRouteEntryPanel({
  intent,
  description,
  onDescriptionChange,
  gpxContent,
  imageContent,
  generatorContent,
  initialMode = "describe",
  compact = false,
}: {
  intent: "planned" | "observed";
  description: string;
  onDescriptionChange: (value: string) => void;
  gpxContent: ReactNode;
  imageContent: ReactNode;
  generatorContent?: ReactNode;
  initialMode?: EntryMode;
  compact?: boolean;
}) {
  const canGenerate = intent === "planned" && generatorContent != null;
  const [selectedMode, setMode] = useState<EntryMode>(initialMode);
  const mode = selectedMode === "generate" && !canGenerate ? "describe" : selectedMode;
  const methods: EntryMode[] = canGenerate ? ["describe", "gpx", "image", "generate"] : ["describe", "gpx", "image"];
  const title = intent === "planned" ? "Parcours prévu" : "Parcours réellement effectué";
  return (
    <section className={`${compact ? "space-y-2" : "space-y-4"} min-w-0 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 sm:p-4`} aria-label={`Saisie du ${title.toLowerCase()}`}>
      <div><h3 className="font-black text-emerald-950">{title}</h3>{!compact && !canGenerate ? <p className="mt-1 text-sm text-emerald-950">Le texte, le GPX et l’image restent des données distinctes.</p> : null}</div>
      <div className={`grid gap-2 ${canGenerate ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`} role="group" aria-label={`Méthode de saisie · ${title}`}>
        {methods.map((item) => (
          <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className={`min-h-11 rounded-xl border px-2 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:text-sm ${mode === item ? "border-emerald-700 bg-emerald-700 text-white" : "border-emerald-200 bg-white text-emerald-950"}`}>{ENTRY_LABELS[item]}</button>
        ))}
      </div>
      {mode === "describe" ? <div className="space-y-2"><label htmlFor={`route-description-${intent}`} className="text-sm font-semibold text-emerald-950">Description {intent === "planned" ? "du parcours prévu" : "du parcours effectué"}</label><textarea id={`route-description-${intent}`} value={description} onChange={(event) => onDescriptionChange(event.target.value)} rows={compact ? 2 : 3} maxLength={2000} className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" placeholder="Décrivez les rues ou les étapes principales…" />{!compact && !canGenerate ? <p className="text-xs text-slate-600">Cette description ne crée aucune géométrie observée.</p> : null}</div> : null}
      {mode === "gpx" ? <div className="min-w-0">{gpxContent}</div> : null}
      {mode === "image" ? <div className="min-w-0">{imageContent}</div> : null}
      {mode === "generate" ? <div className="min-w-0" data-testid="planned-route-generator">{generatorContent}</div> : null}
    </section>
  );
}
