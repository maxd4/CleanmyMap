"use client";

import type { Dispatch, SetStateAction } from "react";
import {
  COLLECTION_ASSUMPTIONS,
  COLLECTION_ASSUMPTIONS_PROVENANCE,
  COLLECTION_PROFILES,
  COLLECTION_TIME_BUDGETS,
  resolveCollectionSchedule,
  type CollectionProfileId,
  type CollectionTimePeriod,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import type { AiCollectionScenarioCopy } from "./ai-collection-scenario-copy";

type Props = {
  fr: boolean;
  words: Pick<
    AiCollectionScenarioCopy,
    "low" | "central" | "high" | "butts" | "cap"
  >;
  optimizationMode: "effort" | "budget" | "local";
  setOptimizationMode: Dispatch<SetStateAction<"effort" | "budget" | "local">>;
  profileId: CollectionProfileId;
  setProfileId: Dispatch<SetStateAction<CollectionProfileId>>;
  customParameters: { buttTreatmentFraction: string };
  setCustomParameters: Dispatch<
    SetStateAction<{ buttTreatmentFraction: string }>
  >;
  baseParameters: ReturnType<
    typeof import("@/lib/environmental-impact-estimator/collection-scenario-parameters").collectionScenario
  >;
  buttsGoalText: string;
  setButtsGoalText: Dispatch<SetStateAction<string>>;
  buttsValid: boolean;
  availableMassText: string;
  setAvailableMassText: Dispatch<SetStateAction<string>>;
  availableButtsText: string;
  setAvailableButtsText: Dispatch<SetStateAction<string>>;
  availabilityValid: boolean;
  hoursCapText: string;
  setHoursCapText: Dispatch<SetStateAction<string>>;
  capValid: boolean;
  timePeriod: CollectionTimePeriod;
  setTimePeriod: Dispatch<SetStateAction<CollectionTimePeriod>>;
  deliveryHorizon: CollectionTimePeriod;
  setDeliveryHorizon: Dispatch<SetStateAction<CollectionTimePeriod>>;
  individualHoursText: string;
  setIndividualHoursText: Dispatch<SetStateAction<string>>;
  cleanwalkDurationText: string;
  setCleanwalkDurationText: Dispatch<SetStateAction<string>>;
  participantsText: string;
  setParticipantsText: Dispatch<SetStateAction<string>>;
  cleanwalkCountText: string;
  setCleanwalkCountText: Dispatch<SetStateAction<string>>;
  cumulativeAvailabilityText: string;
  setCumulativeAvailabilityText: Dispatch<SetStateAction<string>>;
  preparationHoursText: string;
  setPreparationHoursText: Dispatch<SetStateAction<string>>;
  diversificationThresholdText: string;
  setDiversificationThresholdText: Dispatch<SetStateAction<string>>;
  schedule: ReturnType<typeof resolveCollectionSchedule> | null;
  number: (value: number | null | undefined, digits?: number) => string;
};

export function AiCollectionScenarioSetupFields({
  fr,
  words,
  optimizationMode,
  setOptimizationMode,
  profileId,
  setProfileId,
  customParameters,
  setCustomParameters,
  baseParameters,
  buttsGoalText,
  setButtsGoalText,
  buttsValid,
  availableMassText,
  setAvailableMassText,
  availableButtsText,
  setAvailableButtsText,
  availabilityValid,
  hoursCapText,
  setHoursCapText,
  capValid,
  timePeriod,
  setTimePeriod,
  deliveryHorizon,
  setDeliveryHorizon,
  individualHoursText,
  setIndividualHoursText,
  cleanwalkDurationText,
  setCleanwalkDurationText,
  participantsText,
  setParticipantsText,
  cleanwalkCountText,
  setCleanwalkCountText,
  cumulativeAvailabilityText,
  setCumulativeAvailabilityText,
  preparationHoursText,
  setPreparationHoursText,
  diversificationThresholdText,
  setDiversificationThresholdText,
  schedule,
  number,
}: Props) {
  return (
    <details className="mt-4 rounded-xl border border-sky-200 bg-white/70 p-4 dark:border-sky-900 dark:bg-slate-950/30">
      <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">
        {fr
          ? "Personnaliser les objectifs, profils et contraintes"
          : "Customize goals, profiles, and constraints"}
      </summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-slate-800">
          {fr ? "Mode de planification" : "Planning mode"}
          <select
            aria-label={fr ? "Mode de planification" : "Planning mode"}
            value={optimizationMode}
            onChange={(event) =>
              setOptimizationMode(event.target.value as typeof optimizationMode)
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
          >
            <option value="effort">
              {fr
                ? "Minimiser l’effort nécessaire"
                : "Minimize required effort"}
            </option>
            <option value="budget">
              {fr
                ? "Maximiser le bénéfice carbone sous plafond horaire"
                : "Maximize carbon benefit under time cap"}
            </option>
            <option value="local">
              {fr
                ? "Prioriser les catégories écologiques locales admissibles"
                : "Prioritize eligible local ecological categories"}
            </option>
          </select>
        </label>
        <label className="grid gap-1 text-sm text-slate-800">
          {fr ? "Profil mixte hypothétique" : "Hypothetical mixed profile"}
          <select
            aria-label={
              fr ? "Profil mixte hypothétique" : "Hypothetical mixed profile"
            }
            value={profileId}
            onChange={(event) =>
              setProfileId(event.target.value as CollectionProfileId)
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
          >
            {COLLECTION_PROFILES.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {fr ? profile.label : profile.id.replaceAll("-", " ")} · 5 kg/h
                + {profile.buttsPerPersonHour} mégots/h
              </option>
            ))}
          </select>
        </label>
        <fieldset className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:col-span-2">
          <legend className="px-1 font-semibold">
            {fr
              ? "Hypothèses de rendement et paramètres personnalisés"
              : "Productivity assumptions and custom parameters"}
          </legend>
          <p className="text-xs text-slate-600">
            {fr
              ? `Valeurs non calibrées · ${COLLECTION_ASSUMPTIONS_PROVENANCE}. Les notes sont méthodologiques, ni probabilités ni scores de profil.`
              : `Uncalibrated values · ${COLLECTION_ASSUMPTIONS_PROVENANCE}. Scores are methodological, not probabilities or profile scores.`}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">
                {fr
                  ? "Valeurs bas, central et haut des hypothèses"
                  : "Low, central and high assumption values"}
              </caption>
              <thead>
                <tr>
                  <th>{fr ? "Hypothèse" : "Assumption"}</th>
                  <th>{words.low}</th>
                  <th>{words.central}</th>
                  <th>{words.high}</th>
                  <th>{fr ? "Solidité S/10" : "Solidity S/10"}</th>
                  <th>{fr ? "Note et sources" : "Notes and sources"}</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(COLLECTION_ASSUMPTIONS).map((assumption) => (
                  <tr key={assumption.id}>
                    <th>
                      {assumption.id} ({assumption.unit})
                    </th>
                    <td>{assumption.low}</td>
                    <td>{assumption.central}</td>
                    <td>{assumption.high}</td>
                    <td>{assumption.solidity}/10</td>
                    <td>
                      {assumption.scope}
                      {assumption.sources.length > 0 ? (
                        <ul>
                          {assumption.sources.map((source) => (
                            <li key={source}>{source}</li>
                          ))}
                        </ul>
                      ) : (
                        <span>
                          {" "}
                          ·{" "}
                          {fr
                            ? "Aucune source associée dans le registre"
                            : "No source linked in the registry"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm">
              {fr
                ? "Traitement spécialisé personnalisé (%)"
                : "Custom specialized treatment (%)"}
              <input
                aria-label={
                  fr
                    ? "Traitement spécialisé personnalisé"
                    : "Custom specialized treatment"
                }
                inputMode="decimal"
                value={customParameters.buttTreatmentFraction}
                onChange={(event) =>
                  setCustomParameters((current) => ({
                    ...current,
                    buttTreatmentFraction: event.target.value,
                  }))
                }
                placeholder={String(baseParameters.buttTreatmentFraction * 100)}
                className="rounded border px-2 py-1"
              />
            </label>
          </div>
          <button
            type="button"
            className="w-fit text-xs underline"
            onClick={() => setCustomParameters({ buttTreatmentFraction: "" })}
          >
            {fr
              ? "Rétablir le traitement du scénario"
              : "Reset scenario treatment"}
          </button>
        </fieldset>
        <label className="grid gap-1 text-sm text-slate-800">
          {words.butts}
          <input
            inputMode="numeric"
            value={buttsGoalText}
            onChange={(event) => setButtsGoalText(event.target.value)}
            aria-invalid={!buttsValid}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
          />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">
          {fr
            ? "Masse totale maximale accessible (kg, facultatif)"
            : "Maximum accessible total mass (kg, optional)"}
          <input
            value={availableMassText}
            onChange={(event) => setAvailableMassText(event.target.value)}
            inputMode="decimal"
            aria-invalid={!availabilityValid}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
          />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">
          {fr
            ? "Mégots entiers accessibles (renseignement requis pour valider la faisabilité)"
            : "Accessible whole butts (required to verify feasibility)"}
          <input
            value={availableButtsText}
            onChange={(event) => setAvailableButtsText(event.target.value)}
            inputMode="numeric"
            aria-invalid={!availabilityValid}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
          />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">
          {words.cap}
          <input
            inputMode="decimal"
            value={hoursCapText}
            onChange={(event) => setHoursCapText(event.target.value)}
            aria-invalid={!capValid}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"
          />
        </label>
        <fieldset className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:col-span-2">
          <legend className="px-1 font-semibold">
            {fr
              ? "Temps de consommation IA et réalisation"
              : "AI consumption and delivery time"}
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              {fr ? "Période IA" : "AI period"}
              <select
                value={timePeriod}
                onChange={(event) => {
                  const next = event.target.value as CollectionTimePeriod;
                  setTimePeriod(next);
                  setIndividualHoursText(String(COLLECTION_TIME_BUDGETS[next]));
                }}
                className="ml-2 rounded border px-2 py-1"
              >
                {Object.entries(COLLECTION_TIME_BUDGETS).map(
                  ([period, hours]) => (
                    <option key={period} value={period}>
                      {fr
                        ? (
                            {
                              day: "Jour",
                              week: "Semaine",
                              month: "Mois",
                              quarter: "Trimestre",
                              halfYear: "Semestre",
                              year: "Année",
                            } as Record<string, string>
                          )[period]
                        : period}{" "}
                      · {hours} h
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              {fr ? "Horizon" : "Delivery horizon"}
              <select
                value={deliveryHorizon}
                onChange={(event) =>
                  setDeliveryHorizon(event.target.value as CollectionTimePeriod)
                }
                className="ml-2 rounded border px-2 py-1"
              >
                {Object.keys(COLLECTION_TIME_BUDGETS).map((period) => (
                  <option key={period} value={period}>
                    {period}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid">
              {fr
                ? "Disponibilité par participant (h)"
                : "Availability per participant (h)"}
              <input
                value={individualHoursText}
                onChange={(event) => setIndividualHoursText(event.target.value)}
                inputMode="decimal"
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid">
              {fr ? "Durée d’une cleanwalk (h)" : "Cleanwalk duration (h)"}
              <input
                value={cleanwalkDurationText}
                onChange={(event) =>
                  setCleanwalkDurationText(event.target.value)
                }
                inputMode="decimal"
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid">
              {"Participants"}
              <input
                value={participantsText}
                onChange={(event) => setParticipantsText(event.target.value)}
                inputMode="numeric"
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid">
              {fr ? "Nombre de cleanwalks" : "Number of cleanwalks"}
              <input
                value={cleanwalkCountText}
                onChange={(event) => setCleanwalkCountText(event.target.value)}
                inputMode="numeric"
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid">
              {fr
                ? "Disponibilité cumulée vérifiée (h-personnes, nécessaire si plusieurs événements)"
                : "Verified cumulative availability (person-hours, required for multiple events)"}
              <input
                value={cumulativeAvailabilityText}
                onChange={(event) =>
                  setCumulativeAvailabilityText(event.target.value)
                }
                inputMode="decimal"
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid">
              {fr
                ? "Préparation et démarches (h, hors collecte)"
                : "Preparation and administration (h, outside collection)"}
              <input
                value={preparationHoursText}
                onChange={(event) =>
                  setPreparationHoursText(event.target.value)
                }
                inputMode="decimal"
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid">
              {fr
                ? "Seuil indicatif de diversification (h-personnes, modifiable)"
                : "Indicative diversification threshold (person-hours, editable)"}
              <input
                value={diversificationThresholdText}
                onChange={(event) =>
                  setDiversificationThresholdText(event.target.value)
                }
                inputMode="decimal"
                className="rounded border px-2 py-1"
              />
            </label>
          </div>
          <p className="text-xs text-slate-600">
            {schedule?.maxPersonHours == null
              ? fr
                ? "Disponibilité cumulée inconnue : les événements multiples ne sont pas additionnés."
                : "Cumulative availability is unknown: multiple events are not added."
              : fr
                ? `Collecte : ${number(schedule.oneEventPersonHours)} h-personnes par événement; ${number(schedule.scheduledPersonHours)} h-personnes programmées; plafond calculable : ${number(schedule.maxPersonHours)} h-personnes. Préparation exclue.`
                : `Collection: ${number(schedule.oneEventPersonHours)} person-hours per event; ${number(schedule.scheduledPersonHours)} person-hours scheduled; calculable cap: ${number(schedule.maxPersonHours)} person-hours. Preparation excluded.`}{" "}
            {fr
              ? "Le seuil de diversification n'est pas un plafond collectif."
              : "The diversification threshold is not a collective cap."}
          </p>
        </fieldset>
      </div>
    </details>
  );
}
