import type { ActionListItem } from "@/lib/actions/types";
import type { ActionEditorRecord } from "./http";
import {
  buildPostActionImpactMetrics,
  type PostActionImpactMetric,
} from "./post-action-summary-impact";
import { evaluateActionQuality } from "./quality/quality";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { resolveEffectiveVolunteerUnits } from "./volunteer-participation";
import { computeActionImpactKpis } from "./impact-calculators";
import { buildActionCollectionBalance, type ActionCollectionBalance, type CollectionAttribution } from "./action-collection-balance";
import type { ImpactTerrain2026StreetCleaningSavings } from "@/lib/impact/impact-terrain-2026";

export type PostActionSummary = {
  action: {
    id: string;
    status: ActionEditorRecord["status"];
    locationLabel: string;
    actionDate: string;
    wasteKg: number | null;
    cigaretteButts: number | null;
    cigaretteButtsCounted: number | null;
    cigaretteButtsEstimated: number | null;
    cigaretteButtsCountedShare: number | null;
    cigaretteButtsEstimatedShare: number | null;
    cigaretteButtsMassKg: number | null;
    cigaretteButtsMassProvenance: "measured" | "estimated" | "mixed" | "unknown" | null;
    cigaretteButtsConversionVersions: string[];
    cigaretteButtsRecalculationStatus: "recalculable" | "not_recalculable" | "not_applicable" | null;
    volunteersCount: number | null;
    effectiveVolunteerUnits: number | null;
    durationMinutes: number | null;
  };
  quality: {
    score: number;
    grade: "A" | "B" | "C";
    rulesVersion: string;
  };
  impact: PostActionImpactMetric[];
  collectionBalance: ActionCollectionBalance | null;
  streetCleaningSavings: ImpactTerrain2026StreetCleaningSavings | null;
  impactStatus: "validated" | "provisional";
  methodology: {
    version: string;
    label: string;
  };
};

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  const scaled = value * factor;
  return Number.isFinite(scaled) ? Math.round(scaled) / factor : value;
}

function roundNullable(value: number | null, digits = 1): number | null {
  return value === null ? null : round(value, digits);
}

function toNonNegativeNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
}

function toActionListItem(action: ActionEditorRecord): ActionListItem {
  return {
    id: action.id,
    created_at: action.createdAt,
    actor_name: action.actorName,
    action_date: action.actionDate,
    location_label: action.locationLabel,
    latitude: action.latitude,
    longitude: action.longitude,
    waste_kg: action.wasteKg,
    cigarette_butts: action.cigaretteButts,
    volunteers_count: action.volunteersCount,
    duration_minutes: action.durationMinutes,
    notes: action.notes,
    status: action.status,
    source: "actions",
    manual_drawing: action.manualDrawing ?? null,
  };
}

export function buildPostActionSummary(
  action: ActionEditorRecord,
  options: { attributions?: readonly CollectionAttribution[] } = {},
): PostActionSummary {
  const wasteKg = toNonNegativeNumber(action.wasteKg);
  const cigaretteButtsValue = toNonNegativeNumber(action.cigaretteButts);
  const cigaretteButts = cigaretteButtsValue === null ? null : Math.trunc(cigaretteButtsValue);
  const lotSummary = action.cigaretteButtsMeasurements?.cigaretteButtsLotsSummary;
  const impact = computeActionImpactKpis({
    metadata: {
      cigaretteButts: action.cigaretteButts,
      cigaretteButtsMeasurements: action.cigaretteButtsMeasurements,
      wasteKg: action.wasteKg,
      volunteersCount: action.volunteersCount,
      collectorsCount: action.collectorsCount,
      collectorsCountProvenance: action.collectorsCountProvenance,
      durationMinutes: action.durationMinutes,
    },
  });
  const volunteersValue = toNonNegativeNumber(action.volunteersCount);
  const volunteersCount =
    volunteersValue === null ? null : Math.trunc(volunteersValue);
  const effectiveVolunteerUnits = resolveEffectiveVolunteerUnits(
    action.volunteerParticipation,
  );
  const operationalVolunteerUnits = effectiveVolunteerUnits ?? volunteersCount;
  const durationValue = toNonNegativeNumber(action.durationMinutes);
  const durationMinutes = durationValue === null ? null : Math.trunc(durationValue);
  const quality = evaluateActionQuality(toActionListItem(action));
  const collectionBalance = buildActionCollectionBalance({
    wasteBreakdown: action.wasteBreakdown, wasteKg: action.wasteKg, cigaretteButts: action.cigaretteButts,
    collectorsCount: action.collectorsCount, collectorsCountProvenance: action.collectorsCountProvenance,
    durationMinutes: action.durationMinutes, attributions: options.attributions,
  });
  return {
    action: {
      id: action.id,
      status: action.status,
      locationLabel: action.locationLabel,
      actionDate: action.actionDate,
      wasteKg: roundNullable(wasteKg),
      cigaretteButts,
      cigaretteButtsCounted: lotSummary?.countedCount ?? null,
      cigaretteButtsEstimated: lotSummary?.estimatedCount ?? null,
      cigaretteButtsCountedShare: lotSummary?.countedShare ?? null,
      cigaretteButtsEstimatedShare: lotSummary?.estimatedShare ?? null,
      cigaretteButtsMassKg: impact.buttsMassKg,
      cigaretteButtsMassProvenance: impact.buttsMassProvenance,
      cigaretteButtsConversionVersions: impact.buttsMassConversionVersions,
      cigaretteButtsRecalculationStatus: impact.buttsRecalculationStatus,
      volunteersCount,
      effectiveVolunteerUnits,
      durationMinutes,
    },
    quality: {
      score: quality.score,
      grade: quality.grade,
      rulesVersion: quality.rulesVersion ?? "unknown",
    },
    impact: buildPostActionImpactMetrics({
      wasteKg,
      cigaretteButts,
      durationMinutes,
      operationalVolunteerUnits,
      qualityScore: quality.score,
      collectionBalance,
    }),
    collectionBalance,
    streetCleaningSavings: wasteKg !== null && durationMinutes !== null ? impact.streetCleaningSavings : null,
    impactStatus: action.status === "approved" ? "validated" : "provisional",
    methodology: {
      version: IMPACT_PROXY_CONFIG.version,
      label: "Proxys versionnés, non mesures instrumentales",
    },
  };
}
