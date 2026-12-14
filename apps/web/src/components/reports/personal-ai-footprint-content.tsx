"use client";
import { PersonalAiReportsMethodTabs } from "./personal-ai-reports-method-tabs";
import { TrainingImpactEducation } from "./training-impact-education";
import type { Locale } from "@/lib/ui/preferences";
import { useState } from "react";

/** Composition commune de l'estimateur depuis Reports et sa page dédiée. */
export function PersonalAiFootprintContent({ locale }: { locale: Locale }) {
  const [tab, setTab] = useState<"estimate" | "understand">("estimate");
  const fr = locale === "fr";
  return (
    <div className="grid gap-5">
      <div role="tablist" aria-label={fr ? "Estimateur IA" : "AI estimator"} className="flex flex-wrap gap-2 border-b border-slate-200">
        {([ ["estimate", fr ? "Estimer mon empreinte" : "Estimate my footprint"], ["understand", fr ? "Comprendre la démarche" : "Understand the approach"] ] as const).map(([id, label], index) => <button key={id} id={`personal-ai-tab-${id}`} type="button" role="tab" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} aria-controls={`personal-ai-panel-${id}`} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { const next = index === 0 ? "understand" : "estimate"; setTab(next); document.getElementById(`personal-ai-tab-${next}`)?.focus(); } }} onClick={() => setTab(id)} className={`min-h-11 border-b-2 px-4 py-2 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${tab === id ? "border-sky-700 text-sky-900 dark:text-sky-200" : "border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"}`}>{label}</button>)}
      </div>
      <section id="personal-ai-panel-estimate" role="tabpanel" aria-labelledby="personal-ai-tab-estimate" hidden={tab !== "estimate"}>
        <PersonalAiReportsMethodTabs locale={locale} />
      </section>
      <section id="personal-ai-panel-understand" role="tabpanel" aria-labelledby="personal-ai-tab-understand" hidden={tab !== "understand"}>
        <TrainingImpactEducation locale={locale} />
      </section>
    </div>
  );
}
