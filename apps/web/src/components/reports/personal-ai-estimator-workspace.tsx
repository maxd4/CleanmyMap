"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CmmCard } from "@/components/ui/cmm-card";

export type AiEstimatorMode = "tokens" | "weekly" | "invoice";
const modes = [
  { id: "tokens", available: true, fr: "Nombre de tokens", en: "Token count" },
  { id: "weekly", available: false, fr: "Utilisation hebdomadaire", en: "Weekly usage" },
  { id: "invoice", available: false, fr: "Import d’une facture", en: "Invoice import" },
] as const;
type ModePanel = Readonly<{ form: ReactNode; results?: ReactNode }>;

const WorkspaceContext = createContext<{ target: HTMLElement | null; active: boolean } | null>(null);
const OutputPlacementContext = createContext(false);

export function useAiEstimatorWorkspace() {
  return useContext(WorkspaceContext) !== null;
}

/** Place the calculation owner's output beside its form. */
export function AiWorkspaceOutput({ children }: { children: ReactNode }) {
  const workspace = useContext(WorkspaceContext);
  const placed = useContext(OutputPlacementContext);
  if (!workspace || placed) return <>{children}</>;
  return workspace.active && workspace.target ? createPortal(<OutputPlacementContext.Provider value>{children}</OutputPlacementContext.Provider>, workspace.target) : null;
}

export function PersonalAiEstimatorWorkspace({ onModeChange, panels, isFrench }: {
  mode?: AiEstimatorMode;
  onModeChange?: (mode: AiEstimatorMode) => void;
  panels: Readonly<{ tokens: ModePanel } & Partial<Record<Exclude<AiEstimatorMode, "tokens">, ModePanel>>>;
  isFrench: boolean;
}) {
  const id = useId();
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2" data-testid="personal-ai-estimator-workspace">
      <div className="min-w-0 space-y-4">
        <CmmCard size="md" variant="outlined">
          <fieldset className="min-w-0 space-y-2">
            <legend className="mb-2 text-base font-semibold">{isFrench ? "Comment estimer votre empreinte ?" : "How would you like to estimate your footprint?"}</legend>
            {modes.map(({ id: value, available, fr, en }) => <label key={value} className="flex min-w-0 items-center gap-3 rounded-lg border border-current/20 px-3 py-2 text-sm has-[:checked]:font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
              <input type="radio" name={id} value={value} checked={value === "tokens"} disabled={!available} onChange={() => { if (available) onModeChange?.(value); }} className="shrink-0" />
              <span className="min-w-0 flex-1">{isFrench ? fr : en}</span>
              {!available && <span className="text-xs text-slate-500 dark:text-slate-400">{isFrench ? "Indisponible" : "Unavailable"}</span>}
            </label>)}
          </fieldset>
        </CmmCard>
        <WorkspaceContext.Provider value={{ target, active: true }}>{panels.tokens.form}</WorkspaceContext.Provider>
      </div>
      <section className="min-w-0" aria-label={isFrench ? "Résultats" : "Results"}>
        <div ref={setTarget} className="peer space-y-3" />
        {panels.tokens.results}
        <p className="rounded-xl border border-slate-400/40 p-4 text-sm text-slate-600 peer-empty:block hidden dark:text-slate-300">
          {isFrench ? "Les résultats apparaîtront ici après le calcul." : "Your results will appear here after calculation."}
        </p>
      </section>
  </div>;
}
