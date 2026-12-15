import { AiWorkspaceOutput, useAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";
import { PersonalAiImpactFlow } from "./personal-ai-impact-flow";

type FootprintMethod = "ecologits" | "cleanmymap" | "measured" | "mixed" | "generic" | "unknown";

function indicatorTone(method: string | undefined): "slate" | "emerald" | "sky" {
  if (method?.startsWith("ECOLOGITS")) return "emerald";
  if (method === "CLEANMYMAP_EQUIVALENCE" || method === "CLEANMYMAP_CACHE_HYBRID" || method === "GENERIC_FALLBACK") return "sky";
  return "slate";
}

function amount(value: number | null | undefined, locale: "fr" | "en", unit: string) {
  if (value == null || !Number.isFinite(value)) return locale === "fr" ? "NA" : "N/A";
  return `${new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }).format(value)} ${unit}`;
}

const colors: Record<FootprintMethod, string> = {
  ecologits: "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40",
  cleanmymap: "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/40",
  measured: "border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900",
  mixed: "border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900",
  generic: "border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900",
  unknown: "border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900",
};

export function PersonalAiResultCards({ locale, energyKwh, carbonKg, waterLiters, method, methodLabel, fallbackReason, indicators }: {
  locale: "fr" | "en";
  energyKwh: number | null;
  carbonKg: number | null;
  waterLiters: number | null;
  method: FootprintMethod;
  methodLabel: string;
  fallbackReason?: string | null;
  indicators?: Partial<Record<"facilityEnergyKwh" | "operationalKgCo2e" | "totalWaterLiters", { method: string }>>;
}) {
  const fr = locale === "fr";
  const workspace = useAiEstimatorWorkspace();
  if (workspace) return <AiWorkspaceOutput><PersonalAiImpactFlow isFrench={fr}
    totals={{ facilityEnergyKwh: energyKwh, operationalKgCo2e: carbonKg, totalWaterLiters: waterLiters }}
    tone={method === "ecologits" ? "emerald" : method === "cleanmymap" || method === "generic" ? "sky" : "slate"}
    sectionTones={indicators ? {
      electricity: indicatorTone(indicators.facilityEnergyKwh?.method),
      carbon: indicatorTone(indicators.operationalKgCo2e?.method),
      water: indicatorTone(indicators.totalWaterLiters?.method),
    } : undefined}
    methodLabel={method === "measured" ? (fr ? "Mesure qualifiée" : "Qualified measurement")
      : method === "mixed" ? (fr ? "Résultat à sources multiples" : "Mixed-source result")
      : method === "generic" ? (fr ? "Scénario générique CleanMyMap" : "Generic CleanMyMap scenario")
      : methodLabel}
    warning={fallbackReason ?? (method === "unknown" ? (fr ? "Données insuffisantes pour un calcul qualifié." : "Insufficient data for a qualified calculation.") : null)} /></AiWorkspaceOutput>;
  const cards = [
    [fr ? "Électricité" : "Electricity", energyKwh, "kWh"],
    [fr ? "Empreinte carbone" : "Carbon footprint", carbonKg, "kgCO₂e"],
    [fr ? "Eau" : "Water", waterLiters, "L"],
  ] as const;
  return <section aria-label={fr ? "Résultats environnementaux" : "Environmental results"} data-testid="personal-ai-result-summary">
    <div className="grid gap-3 md:grid-cols-3">{cards.map(([label, value, unit]) => <article key={label} className={`min-w-0 rounded-xl border p-4 ${colors[method]}`}><h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</h3><p className="mt-1 break-words text-2xl font-black tabular-nums text-slate-950 dark:text-white">{amount(value, locale, unit)}</p></article>)}</div>
    <p className="mt-3 text-sm text-slate-700">{fr ? "Méthode : " : "Method: "}<span className="font-semibold">{methodLabel}</span>{fallbackReason ? ` · ${fr ? "Repli : " : "Fallback: "}${fallbackReason}` : ""}</p>
  </section>;
}
