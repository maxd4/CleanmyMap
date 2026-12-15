"use client";

import { useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import type { Locale } from "@/lib/ui/preferences";
import { PersonalAiReportsMethodTabs } from "./personal-ai-reports-method-tabs";
import { TrainingImpactEducation } from "./training-impact-education";

/** Shared composition for the estimator route and Reports. */
export function PersonalAiFootprintContent({ locale }: { locale: Locale }) {
  const [tab, setTab] = useState<"estimate" | "understand">("estimate");
  const fr = locale === "fr";
  return <div className="flex flex-col gap-4">
    <div role="tablist" aria-label={fr ? "Estimateur IA" : "AI estimator"}
      className="order-last flex flex-wrap gap-2 md:order-first">
      {([["estimate", fr ? "Estimer mon empreinte" : "Estimate my footprint"],
        ["understand", fr ? "Comprendre la démarche" : "Understand the approach"]] as const).map(([id, label], index) =>
        <CmmButton key={id} id={`personal-ai-tab-${id}`} role="tab" tone="critical" size="sm"
          tabIndex={tab === id ? 0 : -1} ariaSelected={tab === id} ariaControls={`personal-ai-panel-${id}`}
          className={tab === id ? "ring-2 ring-offset-2 ring-amber-600" : "opacity-85"}
          onClick={() => setTab(id)} onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              const next = index === 0 ? "understand" : "estimate";
              setTab(next);
              document.getElementById(`personal-ai-tab-${next}`)?.focus();
            }
          }}>{label}</CmmButton>)}
    </div>
    <section id="personal-ai-panel-estimate" role="tabpanel" aria-labelledby="personal-ai-tab-estimate" hidden={tab !== "estimate"}>
      <PersonalAiReportsMethodTabs locale={locale} />
    </section>
    <section id="personal-ai-panel-understand" role="tabpanel" aria-labelledby="personal-ai-tab-understand" hidden={tab !== "understand"}>
      <TrainingImpactEducation locale={locale} />
    </section>
  </div>;
}
