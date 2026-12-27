import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import type {
  Position,
  Metric,
} from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import { solveAiCleanwalkGoalsV2 } from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import {
  COLLECTION_PROFILES,
  type CollectionProfileId,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import type { analyzeCollectionSensitivity } from "@/lib/environmental-impact-estimator/collection-sensitivity-analysis";
import { AiCollectionPositionDetails } from "./ai-collection-position-details";
import type { AiCollectionScenarioCopy } from "./ai-collection-scenario-copy";

type ScenarioResult = {
  selected: Position;
  optimal: Position | null;
  independent: ReturnType<typeof solveAiCleanwalkGoalsV2>["independent"];
  overallStatus: string;
  scientificTrace: ReturnType<
    typeof solveAiCleanwalkGoalsV2
  >["scientificTrace"];
};
type Props = {
  fr: boolean;
  words: AiCollectionScenarioCopy;
  result: ScenarioResult | null;
  statusLabel: (status: string, isFrench: boolean) => string;
  profileDisplayName: (profileId: CollectionProfileId) => string;
  profileId: CollectionProfileId;
  independentStatus: (metric: Metric, status: string | undefined) => string;
  sensitivity: ReturnType<typeof analyzeCollectionSensitivity> | null;
  sensitivityLabels: Record<string, string>;
  sensitivityReasonLabel: (reason: string | null) => string;
  number: (value: number | null | undefined, digits?: number) => string;
  optimizationMode: "effort" | "budget" | "local";
  parsedCap: number | null | undefined;
};

export function AiCollectionScenarioResults({
  fr,
  words,
  result,
  statusLabel,
  profileDisplayName,
  profileId,
  independentStatus,
  sensitivity,
  sensitivityLabels,
  sensitivityReasonLabel,
  number,
  optimizationMode,
  parsedCap,
}: Props) {
  return (
    <>
      {result ? (
        <>
          <p role="status" className="mt-4 font-semibold text-slate-900">
            {words.status} :{" "}
            {statusLabel(result.selected?.status ?? result.overallStatus, fr)}
          </p>
          <dl className="mt-2 grid gap-2 text-xs text-slate-700 sm:grid-cols-4">
            <div>
              <dt className="font-semibold">
                {fr ? "Contrainte carbone" : "Carbon constraint"}
              </dt>
              <dd>
                {statusLabel(
                  result.selected?.constraints.carbon ?? "UNKNOWN",
                  fr,
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">
                {fr ? "Contrainte eau ACV" : "LCA water constraint"}
              </dt>
              <dd>
                {statusLabel(
                  result.selected?.constraints.water ?? "UNKNOWN",
                  fr,
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">
                {fr ? "Contrainte mégots" : "Butt constraint"}
              </dt>
              <dd>
                {statusLabel(
                  result.selected?.constraints.butts ?? "UNKNOWN",
                  fr,
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">
                {fr ? "Disponibilité locale" : "Local availability"}
              </dt>
              <dd>
                {fr
                  ? "Aucune quantité mesurée fournie"
                  : "No measured availability supplied"}
              </dd>
            </div>
          </dl>
          <h4 className="mt-3 font-bold text-slate-900">
            {words.selected} · {profileDisplayName(profileId)}
          </h4>
          <AiCollectionPositionDetails
            position={result.selected}
            isFrench={fr}
            words={words}
            number={number}
          />
          {result.selected.climateBalance ? (
            <section className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
              <h4 className="font-semibold">
                {fr
                  ? "Solde climatique exploratoire signé"
                  : "Signed exploratory climate balance"}
              </h4>
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                {(
                  [
                    [
                      fr
                        ? "Bénéfice de recyclage connu"
                        : "Known recycling benefit",
                      result.selected.climateBalance
                        .referenceRecyclingBenefitKnownKgCo2e,
                    ],
                    [
                      fr
                        ? "Émissions de traitement connues"
                        : "Known treatment emissions",
                      result.selected.climateBalance.inducedDisposalKnownKgCo2e,
                    ],
                    [
                      fr
                        ? "Charges supplémentaires connues"
                        : "Known additional charges",
                      result.selected.climateBalance.additionalKnownKgCo2e,
                    ],
                    [
                      fr
                        ? "Sous-total signé partiel"
                        : "Partial signed subtotal",
                      result.selected.climateBalance.partialSignedKgCo2e,
                    ],
                    [
                      fr
                        ? "Solde conventionnel complet"
                        : "Complete conventional balance",
                      result.selected.climateBalance.conventionalSignedKgCo2e,
                    ],
                    [
                      fr
                        ? "Bénéfice net contre absence d’action"
                        : "Net benefit versus no action",
                      result.selected.climateBalance.netCleanupBenefitKgCo2e,
                    ],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="font-semibold">{number(value)} kgCO₂e</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-slate-600">
                {fr
                  ? "Le verre BNR reste contesté (0,948 contre 1,948). Le sous-total est conditionnel et ne qualifie aucun objectif. Les postes inconnus et le scénario sans action empêchent de conclure à un bénéfice net."
                  : "The BNR glass factor remains disputed (0.948 versus 1.948). The subtotal is conditional and cannot qualify a target. Missing charges and the counterfactual prevent a net-benefit claim."}
              </p>
              <p className="text-xs text-slate-600">
                {result.selected.climateBalance.missing.join(" · ")}
              </p>
            </section>
          ) : null}
          {result.optimal ? (
            <>
              <h4 className="mt-4 font-bold text-slate-900">
                {words.optimal} ·{" "}
                {profileDisplayName(
                  COLLECTION_PROFILES.find(
                    (profile) => profile.ratio === result.optimal?.percent,
                  )?.id ?? "central",
                )}
              </h4>
              <AiCollectionPositionDetails
                position={result.optimal}
                isFrench={fr}
                words={words}
                number={number}
              />
            </>
          ) : null}
          <dl className="mt-4 grid gap-2 text-sm text-slate-700 sm:grid-cols-3">
            <div>
              <dt className="font-semibold">CO₂e indépendant</dt>
              <dd>
                {independentStatus("carbon", result.independent.carbon?.status)}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Eau indépendante</dt>
              <dd>
                {independentStatus("water", result.independent.water?.status)}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Mégots indépendants</dt>
              <dd>
                {independentStatus("butts", result.independent.butts?.status)}
              </dd>
            </div>
          </dl>
          {sensitivity ? (
            <details className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer font-semibold text-slate-900">
                {fr
                  ? "Sensibilités reproductibles et priorité de recherche"
                  : "Reproducible sensitivities and research priority"}
              </summary>
              <p className="mt-2 text-xs text-slate-600">
                {fr
                  ? "Calculées par analyse univariée du même moteur V2, au pourcentage d’effort préféré. Les notes S/I/P sur 10 sont des indicateurs méthodologiques locaux, pas des probabilités ou des scores de profil."
                  : "Computed by one-at-a-time analysis through the same V2 engine at the preferred effort share. S/I/P scores out of 10 are local methodological indicators, not probabilities or profile scores."}
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr>
                      <th>{fr ? "Indicateur" : "Output"}</th>
                      <th>{fr ? "Solidité pondérée" : "Weighted solidity"}</th>
                      <th>{fr ? "Hypothèse" : "Assumption"}</th>
                      <th>S/10</th>
                      <th>I/10</th>
                      <th>P/10</th>
                      <th>
                        {fr ? "Variation de faisabilité" : "Feasibility change"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(sensitivity).flatMap(([metric, analysis]) =>
                      analysis.assumptions.map((assumption) => (
                        <tr key={`${metric}-${assumption.id}`}>
                          <th>{sensitivityLabels[metric]}</th>
                          <td>
                            {analysis.weightedSolidity.value === null
                              ? `NA · ${sensitivityReasonLabel(analysis.weightedSolidity.reason)}`
                              : `${number(analysis.weightedSolidity.value, 1)}/10`}
                          </td>
                          <td>{assumption.id}</td>
                          <td>{assumption.solidity}/10</td>
                          <td>
                            {assumption.influence === null
                              ? `NA · ${sensitivityReasonLabel(assumption.reason)}`
                              : `${number(assumption.influence, 1)}/10`}
                          </td>
                          <td>
                            {assumption.priority === null
                              ? `NA · ${sensitivityReasonLabel(assumption.reason)}`
                              : `${number(assumption.priority, 1)}/10`}
                          </td>
                          <td>
                            {assumption.feasibilityChanged
                              ? fr
                                ? "Oui · frontière de faisabilité changée"
                                : "Yes · feasibility boundary changed"
                              : fr
                                ? "Non"
                                : "No"}
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-slate-700">
                <strong>
                  {fr ? "Hypothèses dominantes" : "Dominant assumptions"} :
                </strong>{" "}
                {Object.entries(sensitivity)
                  .map(([metric, analysis]) => {
                    const dominant = analysis.assumptions
                      .filter((item) => item.priority !== null)
                      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0];
                    return `${sensitivityLabels[metric]} : ${dominant ? `${dominant.id} (P ${number(dominant.priority, 1)}/10)` : fr ? "NA (frontière scientifique ou résultat inconnu)" : "NA (scientific boundary or unknown output)"}`;
                  })
                  .join(" · ")}
              </p>
            </details>
          ) : null}
        </>
      ) : null}
      {result ? (
        <>
          <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">
            {result.scientificTrace.warning[fr ? "fr" : "en"]}
          </p>
          <p className="mt-2 text-xs text-slate-600">{words.sensitivity}</p>
          <details className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer font-semibold text-slate-900">
              {fr
                ? "Hypothèses et méthode de calcul"
                : "Assumptions and calculation method"}
            </summary>
            <p className="mt-2 text-xs text-slate-600">
              {fr
                ? "Les hypothèses générées par l’IA figurent dans les champs assumptions; les facteurs environnementaux sourcés sont séparés dans factors. Les entrées reflètent exactement ce calcul."
                : "AI-generated assumptions appear under assumptions; sourced environmental factors are separate under factors. Inputs match this exact calculation."}
            </p>
            <ScientificTraceDetails
              isFrench={fr}
              trace={result.scientificTrace}
            />
          </details>
        </>
      ) : null}
      {optimizationMode === "budget" && parsedCap === null ? (
        <p role="status" className="mt-4 text-sm text-amber-800">
          {fr
            ? "Saisissez un plafond horaire pour calculer ce mode."
            : "Enter a time cap to calculate this mode."}
        </p>
      ) : null}
      <p className="mt-4 text-xs text-slate-600">{words.caveat}</p>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <a
          className="font-semibold text-rose-800 underline underline-offset-4"
          href="/methodologie"
        >
          {fr ? "Consulter la méthodologie" : "Read the methodology"}
        </a>
        <a
          className="font-semibold text-rose-800 underline underline-offset-4"
          href="/sections/rejoindre-une-action"
        >
          {fr ? "Trouver une action à rejoindre" : "Find an action to join"}
        </a>
        <a
          className="font-semibold text-rose-800 underline underline-offset-4"
          href="/actions/map"
        >
          {fr
            ? "Découvrir les actions sur la carte"
            : "Discover actions on the map"}
        </a>
        <a
          className="font-semibold text-rose-800 underline underline-offset-4"
          href="/actions/new"
        >
          {fr ? "Proposer une action volontaire" : "Suggest a voluntary action"}
        </a>
      </div>
      <p className="mt-3 text-xs text-slate-600">
        {fr
          ? "Les enjeux humains, sociaux, géopolitiques et territoriaux de l’IA ne sont pas commensurables avec les indicateurs calculés ici."
          : "Human, social, geopolitical and territorial impacts of AI are not commensurable with the indicators calculated here."}{" "}
        <a className="underline" href="/learn/comprendre">
          {fr
            ? "Explorer les ressources pédagogiques"
            : "Explore learning resources"}
        </a>
      </p>
    </>
  );
}
