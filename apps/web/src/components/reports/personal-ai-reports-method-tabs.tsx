"use client";

import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { PersonalAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";

export function PersonalAiReportsMethodTabs({ locale }: { locale: "fr" | "en" }) {
  return <PersonalAiEstimatorWorkspace isFrench={locale === "fr"} panels={{
    tokens: { form: <PersonalAiDeclarationClient locale={locale} showQuickScenario={false} unifiedAction /> },
  }} />;
}
