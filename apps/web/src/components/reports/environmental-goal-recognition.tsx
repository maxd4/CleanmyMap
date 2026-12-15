"use client";
import { environmentalGoalRecognition, ENVIRONMENTAL_GOAL_STEPS, type GoalQuantities } from "@/lib/environmental-impact-estimator/environmental-goal-recognition";

export function EnvironmentalGoalRecognition({ targets, progress, locale }: {
  targets: GoalQuantities; progress: GoalQuantities | null; locale: "fr" | "en";
}) {
  const result = environmentalGoalRecognition(targets, progress);
  const fr = locale === "fr";
  if (!result.metrics.length) return null;
  return <div className="space-y-2" aria-label={fr ? "Jalons de progression" : "Progress milestones"}>
    {result.firstMobilization && <p className="text-sm">{fr ? "Première mobilisation" : "First allocation"}</p>}
    {result.metrics.map(({ metric, percent, steps, complete }) => {
      const label = metric === "wasteKg" ? (fr ? "Déchets" : "Waste") : (fr ? "Mégots" : "Cigarette butts");
      return <div key={metric} className="space-y-1">
        <p>{label} {complete && <strong>· {fr ? "Engagement réalisé" : "Commitment achieved"}</strong>}</p>
        {percent === null ? <p>NA</p> : <progress className="w-full" aria-label={label} max={100} value={percent} />}
        <ul className="flex flex-wrap gap-2 text-sm" aria-label={fr ? "Paliers atteints" : "Milestones reached"}>
          {ENVIRONMENTAL_GOAL_STEPS.map(step => <li key={step} className={steps.includes(step) ? "font-semibold" : "opacity-60"}>
            {step} % {steps.includes(step) ? (fr ? "atteint" : "reached") : (fr ? "à atteindre" : "pending")}
          </li>)}
        </ul>
      </div>;
    })}
    {result.complete && <p className="rounded border p-2 font-semibold">{fr ? "Toutes les cibles quantitatives admissibles du plan sont atteintes." : "All eligible quantitative plan targets have been reached."}</p>}
    <p className="text-sm">{fr ? "Jalons descriptifs sans XP ni badge. Ils évoluent avec les affectations et les cibles." : "Descriptive milestones without XP or badges. They change with allocations and targets."}</p>
  </div>;
}
