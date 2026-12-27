"use client";

import {
  ACTION_WASTE_CHARACTERIZATION_CATEGORIES,
  WASTE_CATEGORY_DEFINITIONS,
} from "@/lib/waste";
import {
  COLLECTION_TERRAIN_CATEGORIES,
  collectionMaterialCandidates,
} from "@/lib/environmental-impact-estimator/collection-science-adapter";
import {
  RESIDUAL_COMPOSITION_REFERENCE,
  type ResidualWasteDestination,
} from "@/lib/environmental-impact-estimator/collection-residual-composition";
import { collectionScenario } from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import type { useAiCollectionScenarioController } from "./ai-collection-scenario-controller";

type Fields = ReturnType<
  typeof useAiCollectionScenarioController
>["configurationFields"];
type Props = { fields: Fields };

export function AiCollectionScenarioMaterialFields({ fields }: Props) {
  const {
    fr,
    words,
    number,
    level,
    useReferenceComposition,
    householdDestination,
    setHouseholdDestination,
    householdRatioText,
    setHouseholdRatioText,
    householdShare,
    householdSafe,
    observedCategories,
    setObservedCategories,
    optimizationMode,
    composition,
    setComposition,
    compositionValid,
    metalMaterial,
    setMetalMaterial,
    recyclingFractions,
    setRecyclingFractions,
    treatmentFractions,
    setTreatmentFractions,
    incorporationYields,
    setIncorporationYields,
    destinationFractionsValid,
  } = fields;
  return (
    <>
      <fieldset className="rounded-lg border border-slate-200 p-3">
        <legend className="px-1 font-semibold">
          {fr
            ? "Catégories terrain observées (19 catégories canoniques)"
            : "Observed field categories (19 canonical categories)"}
        </legend>
        <p className="mb-2 text-xs text-slate-600">{words.unsafe}</p>
        {optimizationMode === "local" ? (
          <p className="mb-2 text-xs text-emerald-800">
            {fr
              ? "Cochez les catégories dans l’ordre de priorité locale souhaité."
              : "Check categories in your preferred local priority order."}
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {COLLECTION_TERRAIN_CATEGORIES.map((slug) => (
            <label key={slug} className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={observedCategories.includes(slug)}
                onChange={(event) =>
                  setObservedCategories((current) =>
                    event.target.checked
                      ? [...current, slug]
                      : current.filter((entry) => entry !== slug),
                  )
                }
                className="mt-1"
              />
              <span>
                {WASTE_CATEGORY_DEFINITIONS[slug].labels[fr ? "fr" : "en"]}{" "}
                <span className="text-xs text-slate-500">
                  ({WASTE_CATEGORY_DEFINITIONS[slug].pickupPolicy})
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset
        hidden={useReferenceComposition}
        className="rounded-lg border border-slate-200 p-3"
      >
        <legend className="px-1 font-semibold">
          {fr
            ? "Composition massique caractérisée"
            : "Characterized mass composition"}
        </legend>
        <p className="mb-3 text-xs text-slate-600">
          {fr
            ? "Saisissez des parts de masse hors ordures résiduelles ajoutées et hors mégots (au plus 100 %). Le reliquat reste non caractérisé; une observation seule ne remplit aucune part."
            : "Enter mass shares excluding additional residual waste and butts (at most 100%). The remainder stays uncharacterized; observation alone does not populate composition."}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {ACTION_WASTE_CHARACTERIZATION_CATEGORIES.map(
            ({ slug, label, examples }) => {
              const candidates = collectionMaterialCandidates(slug);
              const defaultFraction =
                recyclingFractions[slug] ??
                String(collectionScenario(level).recyclingFraction * 100);
              const defaultTreatment = treatmentFractions[slug] ?? "100";
              const defaultYield =
                incorporationYields[slug] ??
                String(collectionScenario(level).incorporationYield * 100);
              return (
                <div
                  key={slug}
                  className="grid gap-2 rounded-md border border-slate-100 p-3"
                >
                  <strong>{label}</strong>
                  <span className="text-xs text-slate-500">{examples}</span>
                  <label className="grid gap-1">
                    {fr ? "Part de la masse (%)" : "Mass share (%)"}
                    <input
                      inputMode="decimal"
                      value={composition[slug] ?? "0"}
                      onChange={(event) =>
                        setComposition((current) => ({
                          ...current,
                          [slug]: event.target.value,
                        }))
                      }
                      aria-invalid={!compositionValid}
                      className="rounded border px-2 py-1"
                    />
                  </label>
                  {slug === "metal" ? (
                    <label className="grid gap-1">
                      {fr ? "Matière déclarée" : "Declared material"}
                      <select
                        value={metalMaterial ?? ""}
                        onChange={(event) =>
                          setMetalMaterial(
                            event.target.value === ""
                              ? null
                              : (event.target.value as "STEEL" | "ALUMINIUM"),
                          )
                        }
                        className="rounded border px-2 py-1"
                      >
                        <option value="">
                          {fr
                            ? "Choisir acier/fonte ou aluminium"
                            : "Select steel/cast iron or aluminium"}
                        </option>
                        <option value="ALUMINIUM">Aluminium</option>
                        <option value="STEEL">
                          {fr ? "Acier / fonte" : "Steel / cast iron"}
                        </option>
                      </select>
                    </label>
                  ) : (
                    <span className="text-xs">
                      {fr
                        ? `Correspondance scientifique à confirmer : ${candidates.join(", ")}`
                        : `Confirm scientific mapping: ${candidates.join(", ")}`}
                    </span>
                  )}
                  <label className="grid gap-1">
                    {fr
                      ? "Part orientée vers le recyclage (%)"
                      : "Share routed to recycling (%)"}
                    <input
                      inputMode="decimal"
                      value={defaultFraction}
                      onChange={(event) =>
                        setRecyclingFractions((current) => ({
                          ...current,
                          [slug]: event.target.value,
                        }))
                      }
                      aria-invalid={!destinationFractionsValid}
                      className="rounded border px-2 py-1"
                    />
                  </label>
                  <label className="grid gap-1">
                    {fr
                      ? "Part traitée dans la filière (%)"
                      : "Share treated by the route (%)"}
                    <input
                      inputMode="decimal"
                      value={defaultTreatment}
                      onChange={(event) =>
                        setTreatmentFractions((current) => ({
                          ...current,
                          [slug]: event.target.value,
                        }))
                      }
                      aria-invalid={!destinationFractionsValid}
                      className="rounded border px-2 py-1"
                    />
                  </label>
                  <label className="grid gap-1">
                    {fr
                      ? "Rendement d’incorporation après traitement (%)"
                      : "Post-treatment incorporation yield (%)"}
                    <input
                      inputMode="decimal"
                      value={defaultYield}
                      onChange={(event) =>
                        setIncorporationYields((current) => ({
                          ...current,
                          [slug]: event.target.value,
                        }))
                      }
                      aria-invalid={!destinationFractionsValid}
                      className="rounded border px-2 py-1"
                    />
                  </label>
                </div>
              );
            },
          )}
        </div>
      </fieldset>
      <fieldset
        hidden={useReferenceComposition}
        className="rounded-lg border border-slate-200 p-3"
      >
        <legend className="px-1 font-semibold">
          {fr
            ? "Ordures résiduelles en plus du flux caractérisé"
            : "Residual waste in addition to the characterized stream"}
        </legend>
        <p className="text-xs text-slate-600">
          {fr
            ? "Hypothèse modifiable non mesurée : 50 kg d’ordures résiduelles pour 100 kg hors résidu supplémentaire et mégots. Ne pas compter deux fois les refus des matières déjà caractérisées. Un déchet ménager peut être recyclable; seul le flux résiduel supplémentaire est isolé ici."
            : "Editable, unmeasured assumption: 50 kg of residual waste per 100 kg excluding additional residual waste and butts. Do not double count rejects from already characterized materials. Household waste can be recyclable; only the additional residual stream is isolated here."}
        </p>
        <label className="mt-2 grid max-w-xl gap-1">
          {fr
            ? "Ordures résiduelles ajoutées (% de la masse hors résidu supplémentaire)"
            : "Additional residual waste (% of mass excluding additional residual waste)"}
          <input
            inputMode="decimal"
            value={householdRatioText}
            onChange={(event) => setHouseholdRatioText(event.target.value)}
            aria-invalid={householdShare === null}
            className="rounded border px-2 py-1"
          />
        </label>
        <p className="mt-1 text-xs text-slate-700">
          {fr
            ? "Part de ce flux dans la masse totale hors mégots"
            : "Share of this stream in total mass excluding butts"}{" "}
          : {number(householdShare === null ? null : householdShare * 100)} %.
        </p>
        {householdShare !== null && householdShare > 0 ? (
          <label className="mt-2 grid max-w-xl gap-1">
            {fr
              ? "Destination des ordures résiduelles ajoutées"
              : "Destination of additional residual waste"}
            <select
              value={householdDestination}
              onChange={(event) =>
                setHouseholdDestination(
                  event.target.value as ResidualWasteDestination,
                )
              }
              className="rounded border px-2 py-1"
            >
              <option value="NO_RECYCLING_CREDIT">
                {words.residualNoCredit}
              </option>
              <option value="UNKNOWN">{words.residualUnknown}</option>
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
        <p className="mt-2 text-xs text-slate-700">
          {fr
            ? "Sans recyclage, aucun crédit BNR. Le panneau de traitement estime séparément les émissions induites et la valorisation énergétique; le bilan net par rapport à l’abandon reste NA. Le rendement de ramassage reste exprimé par kg total hors mégots."
            : "No recycling means no BNR credit. The treatment panel separately estimates induced emissions and energy recovery; net benefit versus littering remains NA. Collection productivity is per total kg excluding butts."}
        </p>
        {!householdSafe ? (
          <p className="mt-2 text-xs font-medium text-amber-800">
            {fr
              ? "Sélectionnez « Déchet résiduel mélangé » parmi les catégories terrain si le flux est identifié et manipulable en sécurité, ou saisissez 0 %. Ne pas ouvrir un sac fermé ni manipuler un contenu inconnu."
              : "Select Mixed residual waste among observed categories if identified and safe to handle, or enter 0%. Never open a closed bag or handle unknown contents."}
          </p>
        ) : null}
        {householdShare === null ? (
          <p role="alert" className="mt-2 text-sm text-rose-800">
            {fr
              ? "Le pourcentage d’ordures résiduelles doit être renseigné, fini et positif ou nul."
              : "Additional residual percentage must be provided, finite and non-negative."}
          </p>
        ) : null}
        <p className="mt-2 text-xs text-slate-500">
          {RESIDUAL_COMPOSITION_REFERENCE.version} ·{" "}
          {RESIDUAL_COMPOSITION_REFERENCE.qualification}
        </p>
      </fieldset>
    </>
  );
}
