"use client";
import { useUser } from "@clerk/nextjs";
import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { PersonalAiCleanMyMapPanel } from "./personal-ai-cleanmymap-panel";
import { useState } from "react";
export function PersonalAiReportsMethodTabs({ locale }: { locale: "fr" | "en" }) {
  const { isSignedIn, isLoaded } = useUser();
  const fr = locale === "fr";
  const [mode, setMode] = useState<"usage" | "tokens" | "file">("usage");
  const choices = [
    { id: "usage" as const, label: fr ? "Je connais mon utilisation" : "I know my usage", description: fr ? "Fréquence et type d’usage." : "Frequency and usage type." },
    { id: "tokens" as const, label: fr ? "Je connais mes tokens" : "I know my tokens", description: fr ? "Volumes totaux ou détaillés." : "Total or detailed counts." },
    { id: "file" as const, label: fr ? "J’ai un fichier de consommation" : "I have a usage file", description: fr ? "Import agrégé ou par requête." : "Aggregate or per-request import." },
  ];
  return <section className="space-y-5" aria-label={fr ? "Estimateur IA" : "AI estimator"}>
    <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 font-semibold">{fr ? "Choisir le mode de saisie" : "Choose how to enter usage"}</legend>{choices.map(choice => <label key={choice.id} className={`cursor-pointer rounded-xl border p-3 ${mode === choice.id ? "border-sky-700 bg-sky-50" : "border-slate-300 bg-white"}`}><input className="mr-2" type="radio" name="personal-ai-input-mode" value={choice.id} checked={mode === choice.id} onChange={() => setMode(choice.id)}/><span className="font-semibold">{choice.label}</span><span className="mt-1 block text-sm text-slate-700">{choice.description}</span></label>)}</fieldset>
    <div hidden={mode !== "usage"} aria-hidden={mode !== "usage"}><PersonalAiQuickScenarioClient isSignedIn={isSignedIn === true} isLoaded={isLoaded} isFrench={fr} unifiedAction/></div>
    <div hidden={mode !== "tokens"} aria-hidden={mode !== "tokens"}><PersonalAiDeclarationClient locale={locale} showQuickScenario={false} unifiedAction/></div>
    <div hidden={mode !== "file"} aria-hidden={mode !== "file"}><PersonalAiCleanMyMapPanel isFrench={fr} allowImports importsOnly/></div>
  </section>;
}
