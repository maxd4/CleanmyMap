import type { ActionDeclaredActivitySummarySource } from "@/lib/actions/preparation-contract";
import type { FormState } from "../model";

const SOURCE_OPTIONS: Array<{ value: ActionDeclaredActivitySummarySource; label: string }> = [
  { value: "unknown", label: "Provenance inconnue" },
  { value: "user_declared", label: "Déclarée par l’utilisateur" },
  { value: "coros_declared", label: "Déclarée depuis COROS" },
  { value: "strava_declared", label: "Déclarée depuis Strava" },
];

export function DeclaredActivitySummaryFields({
  form,
  updateField,
}: {
  form: FormState;
  updateField: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
}) {
  return (
    <fieldset className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
      <legend className="px-1 text-sm font-semibold text-slate-900">Résumé de séance déclaré</legend>
      <p className="mb-3 text-xs leading-5 text-slate-600">
        Ces valeurs sont déclarées et ne modifient pas la distance calculée depuis une trace GPX ou GPS.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor="declared-total-distance-meters" className="space-y-1">
          <span className="block text-xs font-semibold text-slate-800">Distance totale déclarée (m)</span>
          <input
            id="declared-total-distance-meters"
            type="number"
            min="0"
            max="1000000"
            step="any"
            inputMode="decimal"
            value={form.declaredTotalDistanceMeters}
            onChange={(event) => updateField("declaredTotalDistanceMeters", event.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
        </label>
        <label htmlFor="declared-step-count" className="space-y-1">
          <span className="block text-xs font-semibold text-slate-800">Pas déclarés</span>
          <input
            id="declared-step-count"
            type="number"
            min="0"
            max="10000000"
            step="1"
            inputMode="numeric"
            value={form.declaredStepCount}
            onChange={(event) => updateField("declaredStepCount", event.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
        </label>
        <label htmlFor="declared-activity-summary-source" className="space-y-1 sm:col-span-2">
          <span className="block text-xs font-semibold text-slate-800">Provenance déclarée</span>
          <select
            id="declared-activity-summary-source"
            value={form.declaredActivitySummarySource}
            onChange={(event) => updateField("declaredActivitySummarySource", event.target.value as ActionDeclaredActivitySummarySource)}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          >
            {SOURCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}
