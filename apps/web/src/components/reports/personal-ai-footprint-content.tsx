import { PersonalAiReportsMethodTabs } from "./personal-ai-reports-method-tabs";
import { TrainingImpactEducation } from "./training-impact-education";
import type { Locale } from "@/lib/ui/preferences";

/** Composition commune de l'estimateur depuis Reports et sa page dédiée. */
export function PersonalAiFootprintContent({ locale }: { locale: Locale }) {
  return (
    <div className="grid gap-6">
      <PersonalAiReportsMethodTabs locale={locale} />
      <TrainingImpactEducation locale={locale} />
    </div>
  );
}
