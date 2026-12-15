"use client";

import { useState } from "react";
import { useUser } from "@clerk/nextjs";
import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { PersonalAiEstimatorWorkspace, type AiEstimatorMode } from "./personal-ai-estimator-workspace";
import { PersonalAiUnifiedImport } from "./personal-ai-unified-import";

export function PersonalAiReportsMethodTabs({ locale }: { locale: "fr" | "en" }) {
  const { isSignedIn, isLoaded } = useUser();
  const [mode, setMode] = useState<AiEstimatorMode>("tokens");
  return <PersonalAiEstimatorWorkspace mode={mode} onModeChange={setMode} isFrench={locale === "fr"} panels={{
    tokens: <PersonalAiDeclarationClient locale={locale} showQuickScenario={false} unifiedAction />,
    weekly: <PersonalAiQuickScenarioClient isSignedIn={isSignedIn === true} isLoaded={isLoaded} isFrench={locale === "fr"} unifiedAction />,
    invoice: <PersonalAiUnifiedImport isFrench={locale === "fr"} />,
  }} />;
}
