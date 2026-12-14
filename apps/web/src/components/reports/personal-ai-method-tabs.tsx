"use client";
import type { ReactNode } from "react";
import { PersonalAiMethodTabStrip } from "./personal-ai-method-tab-strip";
import { PersonalAiCleanMyMapPanel } from "./personal-ai-cleanmymap-panel";
export function PersonalAiMethodTabs({ isFrench, ecoContent, allowImports = false, quickContent }: { isFrench: boolean; ecoContent: ReactNode; allowImports?: boolean; quickContent?: ReactNode }) {
  return <PersonalAiMethodTabStrip activateOnQuickEdit={quickContent ? "cleanmymap" : undefined} label={isFrench ? "Méthode d’estimation IA" : "AI estimation method"} tabs={[
    {id:"ecologits",label:"EcoLogits",content:<div className="space-y-2"><p className="text-xs text-slate-700">{isFrench ? "Moteur EcoLogits inchangé : dans la version intégrée, l’énergie GPU active dépend des tokens générés, pas explicitement des tokens d’entrée ou du cache. Les mesures, replis génériques et hypothèses d’architecture restent identifiés par la méthode de chaque résultat." : "Unchanged EcoLogits engine: in the integrated version, active GPU energy depends on generated tokens, not explicitly on input or cache. Measurements, generic fallbacks and architecture assumptions remain identified by each result’s method."} <a className="underline" href="https://ecologits.ai/latest/tutorial/text_generation/" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">EcoLogits</a></p>{ecoContent}</div>},
    {id:"cleanmymap",label:"CleanMyMap",content:<PersonalAiCleanMyMapPanel isFrench={isFrench} allowImports={allowImports} quickContent={quickContent}/>},
  ]}/>;
}
