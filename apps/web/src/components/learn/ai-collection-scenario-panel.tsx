"use client";

import { CmmCard } from "@/components/ui/cmm-card";
import { PersonalAiCollectionImpact } from "@/components/reports/personal-ai-impact-flow";
import { CollectionTerritorialContext } from "./collection-territorial-context";
import { CollectionResidualImpact } from "./collection-residual-impact";
import { CollectionBiodiversityPressures } from "./collection-biodiversity-pressures";
import { CollectionRecyclingVisualization } from "./collection-recycling-visualization";
import { AiCollectionScenarioConfigurationFields } from "./ai-collection-scenario-configuration-fields";
import { AiCollectionScenarioResults } from "./ai-collection-scenario-results";
import { AiCollectionScenarioSetupFields } from "./ai-collection-scenario-setup-fields";
import { useAiCollectionScenarioController } from "./ai-collection-scenario-controller";
import type { ContributionEstimate } from "@/lib/environmental-impact-estimator/ai-climate-contributions";

type Props = {
  carbonTargetKgCo2e: number | null;
  cloudEstimate?: ContributionEstimate;
  sourceLabel: string;
  isFrench: boolean;
};

export function AiCollectionScenarioPanel({
  carbonTargetKgCo2e,
  cloudEstimate,
  sourceLabel,
  isFrench,
  compact = false,
}: Props & { compact?: boolean }) {
  const {
    fr,
    words,
    number,
    statusLabel,
    setupFields,
    configurationFields,
    resultFields,
    input,
    recyclingSettings,
    recyclingEnabled,
    carbonEnabled,
    franceCarbonTarget,
    householdDestination,
    result,
    illustrativePosition,
  } = useAiCollectionScenarioController({
    carbonTargetKgCo2e,
    cloudEstimate,
    isFrench,
    compact,
  });
  const details = (
    <CmmCard
      as="section"
      tone="slate"
      variant="glass"
      size="lg"
      aria-labelledby="ai-collection-scenario-title"
    >
      <h3
        id="ai-collection-scenario-title"
        className="text-xl font-black text-slate-950"
      >
        {words.title}
      </h3>
      <p className="mt-2 text-sm text-slate-700">{words.explanation}</p>
      <p className="mt-2 text-xs text-slate-600">
        {words.source} : {sourceLabel} · CO₂e IA : {number(carbonTargetKgCo2e)}{" "}
        kg · eau ACV comparable : NA
      </p>
      {carbonTargetKgCo2e === null ? (
        <p className="mt-2 text-sm text-amber-800">{words.noTarget}</p>
      ) : null}
      <AiCollectionScenarioSetupFields {...setupFields} />

      <AiCollectionScenarioConfigurationFields fields={configurationFields} />
      <details className="mt-4 rounded-xl border border-slate-200 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-950/30">
        <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">
          {fr
            ? "Contexte, traitement et limites de la comparaison"
            : "Context, treatment, and comparison limits"}
        </summary>
        <div className="mt-3">
          <CollectionRecyclingVisualization
            settings={recyclingSettings}
            recyclingEnabled={recyclingEnabled}
            input={input}
            currentTarget={carbonEnabled ? carbonTargetKgCo2e : null}
            franceTarget={franceCarbonTarget}
            isFrench={fr}
          />
          <CollectionTerritorialContext isFrench={fr} />
          <CollectionResidualImpact
            input={input}
            position={result?.selected}
            destination={householdDestination}
            isFrench={fr}
          />
          <CollectionBiodiversityPressures isFrench={fr} />
          <p className="mt-3 text-sm text-slate-700">{words.unknownWater}</p>
        </div>
      </details>
      <AiCollectionScenarioResults {...resultFields} />
    </CmmCard>
  );
  if (!compact) return details;
  const position = illustrativePosition ?? result?.selected ?? null;
  return (
    <div className="space-y-2">
      <PersonalAiCollectionImpact
        position={position}
        isFrench={fr}
        statusLabel={
          illustrativePosition
            ? fr
              ? "Projection hypothétique du profil central. Disponibilité et sécurité locales non vérifiées."
              : "Hypothetical central-profile projection. Local availability and safety are unverified."
            : position
              ? statusLabel(position.status, fr)
              : fr
                ? "Données insuffisantes. Ouvrez les profils et contraintes pour qualifier les déchets et leur manipulation."
                : "Insufficient data. Open profiles and constraints to qualify waste and safe handling."
        }
      />
      <details>
        <summary className="cursor-pointer text-sm">
          {fr ? "Profils et contraintes" : "Profiles and constraints"}
        </summary>
        {illustrativePosition && (
          <p className="mt-2 text-sm">
            {fr
              ? "La projection utilise le mélange illustratif central, les rendements hypothétiques et aucun crédit pour les mégots. Modifiez les paramètres pour établir un scénario local."
              : "The projection uses the central illustrative mix, hypothetical yields and no credit for butts. Edit the parameters to establish a local scenario."}
          </p>
        )}
        {details}
      </details>
    </div>
  );
}
