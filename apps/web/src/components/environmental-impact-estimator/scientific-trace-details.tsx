import type { ReactNode } from "react";

type TraceValue = null | undefined | string | number | boolean | TraceValue[] | { readonly [key: string]: TraceValue };

function renderValue(value: TraceValue, key: string, depth: number, isFrench: boolean): ReactNode {
  if (value == null) return <span className="text-slate-500">{isFrench ? "Indisponible (NA)" : "Unavailable (NA)"}</span>;
  if (typeof value === "string") {
    if (isValidHttpUrl(value)) return <a className="break-all text-rose-800 underline" href={value} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{value}</a>;
    const translated: Record<string, [string, string]> = {
      MEASURED_QUALIFIED: ["Mesure énergétique qualifiée", "Qualified energy measurement"],
      ECOLOGITS_DOCUMENTED_ARCHITECTURE: ["EcoLogits sur architecture documentée", "EcoLogits on documented architecture"],
      ECOLOGITS_ESTIMATED_ARCHITECTURE: ["EcoLogits sur architecture estimée", "EcoLogits on estimated architecture"],
      ECOLOGITS_GEOMETRIC_SENSITIVITY: ["Sensibilité géométrique EcoLogits", "EcoLogits geometric sensitivity"],
      CLEANMYMAP_EQUIVALENCE: ["Équivalence CleanMyMap", "CleanMyMap equivalence"], VALIDATED_EQUIVALENCE: ["Équivalence CleanMyMap", "CleanMyMap equivalence"], GENERIC_FALLBACK: ["Repli générique CleanMyMap", "CleanMyMap generic fallback"],
      AGGREGATED_MIXED: ["Agrégation de méthodes mixtes", "Mixed-method aggregation"], MEASURED: ["Mesure", "Measurement"], UNAVAILABLE: ["Indisponible", "Unavailable"],
      OBSERVED: ["Observé", "Observed"], DECLARED: ["Déclaré", "Declared"], DERIVED: ["Dérivé", "Derived"], ASSUMPTION: ["Hypothèse", "Assumption"], PROXY: ["Proxy", "Proxy"], MIXED: ["Mixte", "Mixed"],
      DOCUMENTED: ["Documenté", "Documented"], ESTIMATED: ["Estimé", "Estimated"], HYPOTHETICAL: ["Hypothétique", "Hypothetical"],
      NA: ["Indisponible (NA)", "Unavailable (NA)"],
    };
    return translated[value] ? translated[value][isFrench ? 0 : 1] : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-slate-500">—</span>;
    return <ul className="mt-1 list-disc space-y-1 pl-5">{value.map((item, index) => <li key={`${key}-${index}`}>{renderValue(item, `${key}-${index}`, depth + 1, isFrench)}</li>)}</ul>;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return <span className="text-slate-500">—</span>;
  return <dl className={`grid gap-x-4 gap-y-2 ${depth === 0 ? "sm:grid-cols-2" : "grid-cols-1"}`}>
    {entries.map(([childKey, child]) => <div key={childKey} className="min-w-0 rounded-md bg-slate-50 p-2">
      <dt className="text-xs font-semibold text-slate-600">{labelFor(childKey, isFrench)}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{renderValue(child as TraceValue, childKey, depth + 1, isFrench)}</dd>
    </div>)}
  </dl>;
}

function labelFor(key: string, isFrench: boolean): string {
  const labels: Record<string, [string, string]> = {
    method: ["Méthode", "Method"], qualification: ["Qualification", "Qualification"], indicators: ["Indicateurs", "Indicators"],
    itEnergyKwh: ["Électricité IT (kWh)", "IT electricity (kWh)"], facilityEnergyKwh: ["Électricité totale (kWh)", "Total electricity (kWh)"],
    localWallEnergyKwh: ["Énergie mesurée à la prise (kWh)", "Wall-metered electricity (kWh)"], partialLcaKgCo2e: ["ACV partielle (kg CO₂e)", "Partial LCA (kg CO₂e)"],
    operationalKgCo2e: ["Émissions opérationnelles (kg CO₂e)", "Operational emissions (kg CO₂e)"], embodiedKgCo2e: ["Émissions incorporées (kg CO₂e)", "Embodied emissions (kg CO₂e)"],
    directWaterLiters: ["Eau directe (L)", "Direct water (L)"], indirectWaterLiters: ["Eau indirecte (L)", "Indirect water (L)"], totalWaterLiters: ["Eau totale (L)", "Total water (L)"],
    primaryEnergyMj: ["Énergie primaire (MJ)", "Primary energy (MJ)"], abioticDepletionKgSbEq: ["Épuisement des ressources (kg Sb-éq.)", "Resource depletion (kg Sb-eq.)"],
    source: ["Source", "Source"], sources: ["Sources", "Sources"], formula: ["Formule", "Formula"], unit: ["Unité", "Unit"], value: ["Valeur", "Value"],
    version: ["Version", "Version"], model: ["Modèle", "Model"], architecture: ["Architecture", "Architecture"], assumptions: ["Hypothèses", "Assumptions"],
    limits: ["Limites", "Limitations"], scenario: ["Scénario", "Scenario"], methodVersion: ["Version de méthode", "Method version"], evidence: ["Niveau de preuve", "Evidence level"],
    sensitivityEndpoints: ["Traces des bornes de sensibilité", "Sensitivity endpoint traces"],
    lower: ["Borne basse", "Lower bound"], upper: ["Borne haute", "Upper bound"],
  };
  return labels[key]?.[isFrench ? 0 : 1] ?? key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, (letter) => letter.toLocaleUpperCase(isFrench ? "fr-FR" : "en-US"));
}

function isValidHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value) || /\s/.test(value)) return false;
  try { const url = new URL(value); return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname); } catch { return false; }
}

export function ScientificTraceDetails({ trace, isFrench = true }: { trace: unknown; isFrench?: boolean }) {
  if (!trace || typeof trace !== "object") return null;
  return <div className="mt-3 space-y-3">
    <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
      {renderValue(trace as TraceValue, "trace", 0, isFrench)}
    </div>
    <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-semibold">{isFrench ? "Trace structurée complète" : "Complete structured trace"}</summary>
      <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-700">{JSON.stringify(trace, null, 2)}</pre>
    </details>
  </div>;
}
