"use client";
import { useUser } from "@clerk/nextjs";
import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { PersonalAiMethodTabs } from "./personal-ai-method-tabs";
export function PersonalAiReportsMethodTabs({ locale }: { locale: "fr" | "en" }) {
  const { isSignedIn, isLoaded } = useUser();
  return <PersonalAiMethodTabs isFrench={locale === "fr"} allowImports ecoContent={<PersonalAiDeclarationClient locale={locale} showQuickScenario={false}/>} quickContent={<PersonalAiQuickScenarioClient isSignedIn={isSignedIn === true} isLoaded={isLoaded} isFrench={locale === "fr"}/>}/>;
}
