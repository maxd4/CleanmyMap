import { AiWorkspaceOutput, useAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";
import { PersonalAiImpactFlow } from "./personal-ai-impact-flow";

type FootprintMethod = "ecologits" | "cleanmymap" | "measured" | "mixed" | "generic" | "unknown";

function indicatorTone(method: string | undefined): "emerald" | "sky" | undefined {
  if (method?.startsWith("ECOLOGITS")) return "emerald";
  if (method === "CLEANMYMAP_EQUIVALENCE" || method === "CLEANMYMAP_CACHE_HYBRID" || method === "GENERIC_FALLBACK") return "sky";
  return undefined;
}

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
  return <PersonalAiImpactFlow isFrench={fr}
    totals={{ facilityEnergyKwh: energyKwh, operationalKgCo2e: carbonKg, totalWaterLiters: waterLiters }}
    methodLabel={`${fr ? "Méthode" : "Method"} · ${methodLabel}`}
    sectionTones={indicators ? { electricity: indicatorTone(indicators.facilityEnergyKwh?.method),
      carbon: indicatorTone(indicators.operationalKgCo2e?.method), water: indicatorTone(indicators.totalWaterLiters?.method) } : undefined}
    warning={fallbackReason} />;
}
