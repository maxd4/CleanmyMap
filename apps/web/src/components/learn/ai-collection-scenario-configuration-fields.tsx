"use client";

import { WASTE_CATEGORY_DEFINITIONS } from "@/lib/waste";
import type { ResidualWasteDestination } from "@/lib/environmental-impact-estimator/collection-residual-composition";
import type { useAiCollectionScenarioController } from "./ai-collection-scenario-controller";
import { AiCollectionScenarioMaterialFields } from "./ai-collection-scenario-material-fields";

type Fields = ReturnType<
  typeof useAiCollectionScenarioController
>["configurationFields"];
type Props = { fields: Fields };

export function AiCollectionScenarioConfigurationFields({ fields }: Props) {
  const {
    fr,
    words,
    number,
    level,
    carbonEnabled,
    setCarbonEnabled,
    recyclingEnabled,
    setRecyclingEnabled,
    residualDestination,
    setResidualDestination,
    useReferenceComposition,
    setUseReferenceComposition,
    householdDestination,
    setHouseholdDestination,
    plasticSensitivity,
    setPlasticSensitivity,
    rejectBoundary,
    setRejectBoundary,
    lossBoundary,
    setLossBoundary,
    additionalClimate,
    setAdditionalClimate,
    safeHandlingConfirmed,
    setSafeHandlingConfirmed,
    safeCategories,
    scenarioParameters,
    specializedButtShareText,
    setSpecializedButtShareText,
    buttRouteSharesValid,
    parsedSpecializedButtShare,
    buttResidualDestination,
    setButtResidualDestination,
    providerCarbonComparabilityAccepted,
    setProviderCarbonComparabilityAccepted,
    optimizationMode,
    invalidConfiguration,
    invalidAdditionalClimate,
    unsafeConfiguration,
  } = fields;
  return (
    <>
      <details className="mt-4 rounded-xl border border-sky-200 bg-white/70 p-4 dark:border-sky-900 dark:bg-slate-950/30">
        <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">
          {fr
            ? "Personnaliser la composition et le traitement des déchets"
            : "Customize waste composition and treatment"}
        </summary>
        <div className="mt-4 grid gap-3 text-sm text-slate-800">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={carbonEnabled}
              onChange={(event) => setCarbonEnabled(event.target.checked)}
              className="mt-1"
            />
            {words.carbon}
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={recyclingEnabled}
              onChange={(event) => {
                setRecyclingEnabled(event.target.checked);
                if (!event.target.checked) setUseReferenceComposition(false);
              }}
              className="mt-1"
            />
            {words.recycle}
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={useReferenceComposition}
              onChange={(event) => {
                setUseReferenceComposition(event.target.checked);
                if (event.target.checked) setRecyclingEnabled(true);
              }}
            />
            {fr
              ? "Utiliser la composition exploratoire non mesurée"
              : "Use the unmeasured exploratory composition"}
          </label>
          {useReferenceComposition ? (
            <p className="text-xs text-slate-600">
              {fr
                ? "Hypothèse massique hors mégots : 50 % recyclables hors verre (70 % plastique, 20 % aluminium, 10 % acier), 1/6 verre, 1/3 résidus. Sélectionnez les catégories manipulables en sécurité. Utilisez les masses caractérisées dès qu’elles sont disponibles."
                : "Hypothetical mass excluding butts: 50% non-glass recyclables (70% plastic, 20% aluminium, 10% steel), 1/6 glass, 1/3 residuals. Select safely handled categories. Use characterized masses when available."}
            </p>
          ) : null}
          {useReferenceComposition ? (
            <label className="grid max-w-xl gap-1">
              {fr
                ? "Destination hypothétique des résidus initiaux"
                : "Hypothetical route for initial residuals"}
              <select
                value={householdDestination}
                onChange={(event) =>
                  setHouseholdDestination(
                    event.target.value as ResidualWasteDestination,
                  )
                }
                className="rounded border px-3 py-2"
              >
                <option value="UNKNOWN">{words.residualUnknown}</option>
                <option value="NO_RECYCLING_CREDIT">
                  {words.residualNoCredit}
                </option>
                <option value="INCINERATION_WITH_RECOVERY">
                  {words.residualRecovery}
                </option>
                <option value="INCINERATION_NO_RECOVERY">
                  {words.residualIncineration}
                </option>
                <option value="LANDFILL">{words.residualLandfill}</option>
              </select>
            </label>
          ) : null}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={plasticSensitivity}
              onChange={(event) => setPlasticSensitivity(event.target.checked)}
            />
            {fr
              ? "Sensibilité OCDE pour les refus plastiques incinérés (2,3 kgCO₂e/kg)"
              : "OECD sensitivity for incinerated plastic rejects (2.3 kgCO₂e/kg)"}
          </label>
          <label className="grid gap-1">
            {fr
              ? "Frontière supposée des refus avant admission"
              : "Assumed pre-admission reject boundary"}
            <select
              value={rejectBoundary}
              onChange={(event) =>
                setRejectBoundary(event.target.value as typeof rejectBoundary)
              }
              className="rounded border px-3 py-2"
            >
              <option value="UNKNOWN">{fr ? "Inconnue" : "Unknown"}</option>
              <option value="ADDITIONAL_TO_BNR">
                {fr
                  ? "Traitement supplémentaire au BNR"
                  : "Treatment additional to BNR"}
              </option>
              <option value="INCLUDED_IN_BNR">
                {fr
                  ? "Traitement inclus dans le BNR"
                  : "Treatment included in BNR"}
              </option>
            </select>
          </label>
          <label className="grid gap-1">
            {fr
              ? "Frontière supposée des pertes après traitement"
              : "Assumed post-treatment loss boundary"}
            <select
              value={lossBoundary}
              onChange={(event) =>
                setLossBoundary(event.target.value as typeof lossBoundary)
              }
              className="rounded border px-3 py-2"
            >
              <option value="UNKNOWN">{fr ? "Inconnue" : "Unknown"}</option>
              <option value="INCLUDED_IN_BNR">
                {fr
                  ? "Incluses dans le BNR selon le scénario"
                  : "Included in BNR under this scenario"}
              </option>
            </select>
          </label>
          <fieldset className="rounded-lg border border-slate-200 p-3">
            <legend className="px-1 font-semibold">
              {fr
                ? "Charges supplémentaires hors périmètre BNR/OMR"
                : "Additional charges outside BNR/OMR boundaries"}
            </legend>
            <p className="text-xs text-slate-600">
              {fr
                ? "Valeurs modélisées en kgCO₂e. Laisser vide si inconnu. Ne pas répéter les charges déjà incluses."
                : "Modeled values in kgCO₂e. Leave blank if unknown. Exclude charges already included."}
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["travel", fr ? "Déplacements" : "Travel"],
                  ["logistics", fr ? "Logistique" : "Logistics"],
                  ["equipment", fr ? "Matériel" : "Equipment"],
                  ["other", fr ? "Autres traitements" : "Other treatments"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="grid gap-1">
                  {label}
                  <input
                    inputMode="decimal"
                    value={additionalClimate[key]}
                    onChange={(event) =>
                      setAdditionalClimate((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                    className="rounded border px-2 py-1"
                  />
                </label>
              ))}
            </div>
          </fieldset>
          {recyclingEnabled ? (
            <label className="grid max-w-xl gap-1">
              {words.residual}
              <select
                value={residualDestination}
                onChange={(event) =>
                  setResidualDestination(
                    event.target.value as typeof residualDestination,
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
              >
                <option value="UNKNOWN">{words.residualUnknown}</option>
                <option value="NO_RECYCLING_CREDIT">
                  {words.residualNoCredit}
                </option>
                <option value="INCINERATION_WITH_RECOVERY">
                  {words.residualRecovery}
                </option>
                <option value="INCINERATION_NO_RECOVERY">
                  {words.residualIncineration}
                </option>
                <option value="LANDFILL">{words.residualLandfill}</option>
              </select>
            </label>
          ) : null}
          <AiCollectionScenarioMaterialFields fields={fields} />
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={safeHandlingConfirmed}
              onChange={(event) =>
                setSafeHandlingConfirmed(event.target.checked)
              }
              className="mt-1"
            />
            {words.safe}
          </label>
          <label className="grid max-w-xl gap-1 text-sm">
            {words.buttRouteShare}
            <input
              inputMode="decimal"
              value={specializedButtShareText}
              onChange={(event) =>
                setSpecializedButtShareText(event.target.value)
              }
              aria-invalid={!buttRouteSharesValid}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
            />
          </label>
          <label className="grid max-w-xl gap-1 text-sm">
            {words.buttResidual}
            <select
              value={buttResidualDestination}
              onChange={(event) =>
                setButtResidualDestination(
                  event.target.value as typeof buttResidualDestination,
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
            >
              <option value="UNKNOWN">{words.residualUnknown}</option>
              <option value="NO_RECYCLING_CREDIT">
                {words.residualNoCredit}
              </option>
              <option value="INCINERATION_WITH_RECOVERY">
                {words.residualRecovery}
              </option>
              <option value="INCINERATION_NO_RECOVERY">
                {words.residualIncineration}
              </option>
              <option value="LANDFILL">{words.residualLandfill}</option>
            </select>
          </label>
          <p className="text-xs text-slate-600">
            {words.treatment} :{" "}
            {number(scenarioParameters.buttTreatmentFraction * 100, 0)} % (
            {level === "low"
              ? words.low
              : level === "high"
                ? words.high
                : words.central}
            ); ces scénarios sont exploratoires.
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={providerCarbonComparabilityAccepted}
              disabled={
                !buttRouteSharesValid ||
                parsedSpecializedButtShare == null ||
                parsedSpecializedButtShare <= 0
              }
              onChange={(event) =>
                setProviderCarbonComparabilityAccepted(event.target.checked)
              }
              className="mt-1"
            />
            {words.provider}
          </label>
          {optimizationMode === "budget" ? (
            <p className="text-xs text-slate-600">
              {fr
                ? "Le plafond horaire est requis pour ce mode; les contraintes de disponibilité et inconnues restent visibles."
                : "A time cap is required for this mode; availability limits and unknown quantities remain visible."}
            </p>
          ) : null}
          {optimizationMode === "local" ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <p className="font-semibold">
                {fr
                  ? "Priorité locale déclarée, sans score de toxicité"
                  : "Declared local priority, without a toxicity score"}
              </p>
              <p className="text-xs">
                {fr
                  ? "Les catégories admissibles suivent l’ordre de sélection. Les catégories dangereuses ou à collecte spécialisée sont signalées à part selon les règles de sécurité du catalogue. Cet ordre guide la préparation terrain; il ne modifie pas les équations ni les facteurs du solveur."
                  : "Eligible categories follow selection order. Hazardous or specialist-only categories are shown separately under the catalog safety rules. This order guides field preparation; it does not change solver equations or factors."}
              </p>
              <ol className="mt-2 list-inside list-decimal">
                {safeCategories.eligible.map((slug) => (
                  <li key={slug}>
                    {WASTE_CATEGORY_DEFINITIONS[slug].labels[fr ? "fr" : "en"]}
                  </li>
                ))}
              </ol>
              <p className="mt-2 text-xs">
                {fr
                  ? "À signaler ou confier à une filière spécialisée"
                  : "Report or use a specialist route"}
                :{" "}
                {safeCategories.specializedOrReport
                  .map(
                    (slug) =>
                      WASTE_CATEGORY_DEFINITIONS[slug].labels[fr ? "fr" : "en"],
                  )
                  .join(", ") ||
                  (fr ? "aucune catégorie observée" : "no observed categories")}
              </p>
            </div>
          ) : null}
        </div>
      </details>
      {invalidConfiguration ? (
        <p role="alert" className="mt-3 text-sm text-rose-800">
          {words.invalid}
        </p>
      ) : null}
      {invalidAdditionalClimate ? (
        <p role="alert" className="mt-3 text-sm text-rose-800">
          {fr
            ? "Les charges supplémentaires doivent être positives ou nulles, ou rester vides si inconnues."
            : "Additional charges must be nonnegative or blank if unknown."}
        </p>
      ) : null}
      {unsafeConfiguration ? (
        <p role="status" className="mt-3 text-sm text-amber-800">
          {words.unsafe}
        </p>
      ) : null}
    </>
  );
}
