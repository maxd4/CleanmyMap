"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type AiEstimatorMode = "tokens" | "weekly" | "invoice";
const modes = [
  { id: "tokens", fr: "Nombre de tokens", en: "Token count" },
  { id: "weekly", fr: "Utilisation hebdomadaire", en: "Weekly usage" },
  { id: "invoice", fr: "Import d’une facture", en: "Import an invoice" },
] as const;

const WorkspaceContext = createContext<{ target: HTMLElement | null; active: boolean } | null>(null);
const OutputPlacementContext = createContext(false);

export function useAiEstimatorWorkspace() {
  return useContext(WorkspaceContext) !== null;
}

/** Keep each calculation owner mounted while displaying only the active result. */
export function AiWorkspaceOutput({ children }: { children: ReactNode }) {
  const workspace = useContext(WorkspaceContext);
  const placed = useContext(OutputPlacementContext);
  if (!workspace || placed) return <>{children}</>;
  return workspace.active && workspace.target ? createPortal(<OutputPlacementContext.Provider value>{children}</OutputPlacementContext.Provider>, workspace.target) : null;
}

export function PersonalAiEstimatorWorkspace({ mode, onModeChange, panels, isFrench }: {
  mode: AiEstimatorMode;
  onModeChange: (mode: AiEstimatorMode) => void;
  panels: Readonly<Record<AiEstimatorMode, ReactNode>>;
  isFrench: boolean;
}) {
  const id = useId();
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return <div className="space-y-5" data-testid="personal-ai-estimator-workspace">
    <fieldset className="min-w-0">
      <legend className="mb-2 text-base font-semibold">{isFrench ? "Comment souhaitez-vous estimer votre empreinte ?" : "How would you like to estimate your footprint?"}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {modes.map(({ id: value, fr, en }) => <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${mode === value ? "border-sky-600 font-semibold" : "border-slate-400/40"}`}>
          <input type="radio" name={id} value={value} checked={mode === value} onChange={() => onModeChange(value)} />
          {isFrench ? fr : en}
        </label>)}
      </div>
    </fieldset>
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
      <div className="min-w-0">
        {modes.map(({ id: value }) => <WorkspaceContext.Provider key={value} value={{ target, active: mode === value }}>
          <div hidden={mode !== value}>{panels[value]}</div>
        </WorkspaceContext.Provider>)}
      </div>
      <section className="min-w-0" aria-label={isFrench ? "Résultats" : "Results"}>
        <div ref={setTarget} className="peer space-y-3" />
        <p className="rounded-xl border border-slate-400/40 p-4 text-sm text-slate-600 peer-empty:block hidden dark:text-slate-300">
          {isFrench ? "Les résultats apparaîtront ici après le calcul." : "Your results will appear here after calculation."}
        </p>
      </section>
    </div>
  </div>;
}
