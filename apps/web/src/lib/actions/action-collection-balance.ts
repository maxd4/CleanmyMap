import { projectCollectionEnvironment } from "@/lib/environmental-impact-estimator/collection-environment-projection";
import { collectionDeclarationSchema } from "@/lib/validation/action-measurements";
import type { ActionParticipantImpactAttribution } from "./participation/individual-impact";

export type CollectionAttribution = Pick<ActionParticipantImpactAttribution, "wasteKind" | "cigaretteButtsKind"
  | "wasteInconsistent" | "cigaretteButtsInconsistent"> &
  Partial<Pick<ActionParticipantImpactAttribution, "wasteKg" | "cigaretteButts">>;

function quoteRange(values: number[]) {
  if (!values.length) return null;
  return values.reduce((range, value) => ({ min: Math.min(range.min, value), max: Math.max(range.max, value) }),
    { min: values[0], max: values[0] });
}

export function summarizeCollectionAttributions(attributions?: readonly CollectionAttribution[]) {
  const wasteQuotes = attributions?.flatMap(a => !a.wasteInconsistent && a.wasteKind === "quote_part"
    && a.wasteKg != null && Number.isFinite(a.wasteKg) && a.wasteKg >= 0 ? [a.wasteKg] : []) ?? [];
  const buttQuotes = attributions?.flatMap(a => !a.cigaretteButtsInconsistent && a.cigaretteButtsKind === "quote_part"
    && a.cigaretteButts != null && Number.isFinite(a.cigaretteButts) && a.cigaretteButts >= 0 ? [a.cigaretteButts] : []) ?? [];
  return {
    assignedWasteRange: quoteRange(wasteQuotes), assignedButtsRange: quoteRange(buttQuotes),
    assignedWasteCount: attributions?.filter(a => !a.wasteInconsistent && a.wasteKind === "quote_part").length ?? null,
    assignedButtsCount: attributions?.filter(a => !a.cigaretteButtsInconsistent && a.cigaretteButtsKind === "quote_part").length ?? null,
    individualWasteCount: attributions?.filter(a => !a.wasteInconsistent && a.wasteKind === "individual").length ?? null,
    individualButtsCount: attributions?.filter(a => !a.cigaretteButtsInconsistent && a.cigaretteButtsKind === "individual").length ?? null,
  };
}

export function buildActionCollectionBalance(input: {
  wasteBreakdown?: unknown; wasteKg?: number | null; cigaretteButts?: number | null;
  collectorsCount?: number | null; collectorsCountProvenance?: string | null; durationMinutes?: number | null;
  attributions?: readonly CollectionAttribution[];
}) {
  const breakdown = input.wasteBreakdown;
  if (!breakdown || typeof breakdown !== "object" || !("collectionDeclaration" in breakdown)) return null;
  const parsed = collectionDeclarationSchema.safeParse(breakdown.collectionDeclaration);
  const projection = projectCollectionEnvironment({
    declaration: parsed.success ? parsed.data : null, wasteKg: input.wasteKg, butts: input.cigaretteButts,
    // The scenario is displayed as conditional. No territorial or material measurements are inferred.
    scenario: "central",
  });
  const count = input.collectorsCountProvenance === "user_confirmed" && Number.isSafeInteger(input.collectorsCount)
    && input.collectorsCount != null && input.collectorsCount > 0 ? input.collectorsCount : null;
  const hours = count !== null && input.durationMinutes != null && Number.isFinite(input.durationMinutes)
    && input.durationMinutes > 0 ? count * input.durationMinutes / 60 : null;
  return {
    ...projection,
    inputStatus: parsed.success && projection.physical.wasteKg !== null ? "valid" as const : "incomplete" as const,
    shares: {
      indicativeDenominator: count,
      ...summarizeCollectionAttributions(input.attributions),
    },
    collectionEfficiency: {
      // Indicative productivity assumes each confirmed collector took part for the full duration.
      collectorHours: hours,
      kgPerCollectorHour: hours !== null && projection.physical.wasteKg !== null ? projection.physical.wasteKg / hours : null,
      buttsPerCollectorHour: hours !== null && projection.waterRisk.liters !== null && input.cigaretteButts != null
        ? input.cigaretteButts / hours : null,
      qualification: "indicative_full_duration" as const,
    },
  };
}
export type ActionCollectionBalance = NonNullable<ReturnType<typeof buildActionCollectionBalance>>;
