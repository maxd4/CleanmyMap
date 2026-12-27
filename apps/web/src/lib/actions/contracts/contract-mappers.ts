import {
  ActionMapItem,
  ActionListItem,
  LegacyActionRecordType,
  ActionQualityGrade,
  ActionQualityBreakdown,
  ActionImpactLevel,
  ActionDrawing,
} from "../types";
import { ActionDataContract, ActionEntityType } from "./contract-model";
import { toGeoJsonString, isRenderableDrawing } from "../geometry/derived-geometry";
import {
  computePollutionScoresRelativeToReferences,
  type PollutionScoreReferences,
} from "../pollution/pollution-score";

type ActionInsightsLike = {
  qualityScore: number;
  qualityGrade: ActionQualityGrade;
  qualityFlags: string[];
  qualityBreakdown: ActionQualityBreakdown;
  toFixPriority: boolean;
  impactLevel: ActionImpactLevel;
};

type ContractMetadataWithProvided = {
  provided?: string[];
};

type ContractMetadataWithObservedScore = {
  observedPollutionScore?: unknown;
};

export function buildActionLocationAndMeasuresFields(contract: ActionDataContract) {
  const observedDate = contract.type === "clean_place"
    ? contract.dates.observationDate ?? ""
    : contract.dates.observedAt;
  return {
    id: contract.id,
    action_date: observedDate,
    location_label: contract.location.label,
    latitude: contract.location.latitude,
    longitude: contract.location.longitude,
    waste_kg: contract.metadata.wasteKg,
    cigarette_butts: contract.metadata.cigaretteButts,
    volunteers_count: contract.metadata.volunteersCount,
    collectors_count: contract.metadata.collectorsCount ?? null,
    duration_minutes: contract.metadata.durationMinutes,
    status: contract.status,
    geometry_confidence: contract.geometry.confidence,
  };
}

function toLegacyRecordType(type: ActionEntityType): LegacyActionRecordType {
  if (type === "spot") {
    return "other";
  }
  return type;
}

function buildActionPollutionScores(
  contract: ActionDataContract,
  pollutionScoreReferences?: PollutionScoreReferences | null,
):
  | {
      wasteScore: number | null;
      buttsScore: number | null;
    }
  | null {
  if (!pollutionScoreReferences) {
    return null;
  }

  return computePollutionScoresRelativeToReferences(
    {
      wasteKg: contract.metadata.wasteKg,
      cigaretteButts: contract.metadata.cigaretteButts,
      volunteersCount: contract.metadata.volunteersCount,
      durationMinutes: contract.metadata.durationMinutes,
      actionType: contract.type,
      status: contract.status,
      actionPhase: contract.metadata.actionPhase,
    },
    pollutionScoreReferences.global,
  );
}

function getActionCreatedAt(contract: ActionDataContract): string {
  return (
    contract.dates.createdAt ??
    contract.dates.importedAt ??
    contract.dates.observedAt
  );
}

function getActionManualDrawingGeoJson(
  manualDrawing: ActionDataContract["metadata"]["manualDrawing"],
): string | null {
  return manualDrawing ? toGeoJsonString(manualDrawing) : null;
}

function buildActionQualityFields(
  contract: ActionDataContract,
  insights?: ActionInsightsLike,
) {
  return {
    geometry_source: contract.geometry.geometrySource,
    manual_drawing: contract.metadata.manualDrawing,
    manual_drawing_geojson: getActionManualDrawingGeoJson(
      contract.metadata.manualDrawing,
    ),
    submission_mode: contract.metadata.submissionMode,
    waste_breakdown: contract.metadata.wasteBreakdown,
    waste_categories: contract.metadata.wasteCategories ?? null,
    data_quality: contract.dataQuality,
    quality_score: insights?.qualityScore,
    quality_grade: insights?.qualityGrade,
    quality_flags: insights?.qualityFlags,
    quality_breakdown: insights?.qualityBreakdown,
    to_fix_priority: insights?.toFixPriority,
    impact_level: insights?.impactLevel,
    contract,
  };
}

/**
 * Transforme un contrat en ActionMapItem (format pour la carte).
 */
export function toActionMapItem(
  contract: ActionDataContract,
  insights?: ActionInsightsLike,
  pollutionScoreReferences?: PollutionScoreReferences | null,
): ActionMapItem {
  const pollutionScores = buildActionPollutionScores(
    contract,
    pollutionScoreReferences,
  );

  return {
    ...buildActionLocationAndMeasuresFields(contract),
    waste_pollution_score: pollutionScores?.wasteScore,
    cigarette_butts_pollution_score: pollutionScores?.buttsScore,
    post_action_pollution_score: contract.metadata.postActionPollutionScore ?? null,
    record_type: toLegacyRecordType(contract.type),
    source: contract.source,
    organizer_type: contract.metadata.organizerType,
    action_context: contract.metadata.actionContext,
    action_context_source: contract.metadata.actionContextSource,
    school_context_confirmed: contract.metadata.schoolContextConfirmed,
    source_status: contract.sourceStatus ?? contract.status,
    created_by_clerk_id: contract.createdByClerkId ?? null,
    ...buildActionQualityFields(contract, insights),
  };
}

/**
 * Transforme un contrat en ActionListItem (format pour les listes/tableaux).
 */
export function toActionListItem(
  contract: ActionDataContract,
  insights?: ActionInsightsLike,
  pollutionScoreReferences?: PollutionScoreReferences | null,
): ActionListItem {
  const pollutionScores = buildActionPollutionScores(
    contract,
    pollutionScoreReferences,
  );
  const observedDate = contract.type === "clean_place"
    ? contract.dates.observationDate ?? ""
    : contract.dates.observedAt;

  return {
    id: contract.id,
    created_at: getActionCreatedAt(contract),
    actor_name: contract.metadata.actorName,
    association_name: contract.metadata.associationName,
    organizer_type: contract.metadata.organizerType,
    action_context: contract.metadata.actionContext,
    action_context_source: contract.metadata.actionContextSource,
    school_context_confirmed: contract.metadata.schoolContextConfirmed,
    action_date: observedDate,
    location_label: contract.location.label,
    latitude: contract.location.latitude,
    longitude: contract.location.longitude,
    waste_kg: contract.metadata.wasteKg,
    cigarette_butts: contract.metadata.cigaretteButts,
    waste_pollution_score: pollutionScores?.wasteScore,
    cigarette_butts_pollution_score: pollutionScores?.buttsScore,
    post_action_pollution_score: contract.metadata.postActionPollutionScore ?? null,
    volunteers_count: contract.metadata.volunteersCount,
    collectors_count: contract.metadata.collectorsCount ?? null,
    duration_minutes: contract.metadata.durationMinutes,
    notes: contract.metadata.notes,
    status: contract.status,
    published_at: contract.publishedAt ?? null,
    record_type: toLegacyRecordType(contract.type),
    source: contract.source,
    source_status: contract.sourceStatus ?? contract.status,
    created_by_clerk_id: contract.createdByClerkId ?? null,
    notes_plain: contract.metadata.notesPlain,
    observed_at: observedDate,
    geometry_kind: contract.geometry.kind,
    geometry_geojson: contract.geometry.geojson,
    geometry_confidence: contract.geometry.confidence,
    ...buildActionQualityFields(contract, insights),
  };
}

export function mapItemType(item: ActionMapItem): ActionEntityType {
  if (item.contract) {
    return item.contract.type;
  }
  if (item.record_type === "clean_place") {
    return "clean_place";
  }
  if (item.record_type === "other") {
    return "spot";
  }
  return "action";
}

export function mapItemWasteKg(item: ActionMapItem): number | null {
  const contract = item.contract;
  const rawValue = item.waste_kg ?? null;

  if (contract) {
    const provided = (contract.metadata as ContractMetadataWithProvided).provided;
    if (provided && !provided.includes("waste_kg")) {
      return null;
    }
    return contract.metadata.wasteKg;
  }

  return rawValue;
}

export function mapItemCigaretteButts(item: ActionMapItem): number | null {
  const contract = item.contract;
  const rawValue = item.cigarette_butts ?? null;

  if (contract) {
    const provided = (contract.metadata as ContractMetadataWithProvided).provided;
    if (provided && !provided.includes("cigarette_butts")) {
      return null;
    }
    return contract.metadata.cigaretteButts;
  }

  return rawValue;
}

export function mapItemVolunteersCount(item: ActionMapItem): number | null {
  const value = item.contract
    ? item.contract.metadata.volunteersCount
    : item.volunteers_count;

  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function mapItemLocationLabel(item: ActionMapItem): string {
  return item.contract?.location.label ?? item.location_label;
}

export function mapItemCoordinates(item: ActionMapItem): {
  latitude: number | null;
  longitude: number | null;
} {
  return {
    latitude: item.contract?.location.latitude ?? item.latitude,
    longitude: item.contract?.location.longitude ?? item.longitude,
  };
}

export function mapItemObservedAt(item: ActionMapItem): string | null {
  if (item.contract?.type === "clean_place") {
    return (item.contract.dates as { observationDate?: string | null }).observationDate ?? null;
  }
  return item.contract?.dates.observedAt ?? item.action_date;
}

export function mapItemPostActionPollutionScore(
  item: ActionMapItem,
): number | null {
  const candidates = [
    item.post_action_pollution_score,
    item.contract?.metadata.postActionPollutionScore,
  ];

  const measured = candidates.find(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value),
  );

  return measured ?? null;
}

export function mapItemObservedPollutionScore(
  item: ActionMapItem,
): number | null {
  const value = (
    item.contract?.metadata as ContractMetadataWithObservedScore | undefined
  )?.observedPollutionScore;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function mapItemDrawing(item: ActionMapItem): ActionDrawing | null {
  const contractGeometry = item.contract?.geometry;
  if (
    contractGeometry &&
    (contractGeometry.kind === "polyline" || contractGeometry.kind === "polygon") &&
    isRenderableDrawing({
      kind: contractGeometry.kind,
      coordinates: contractGeometry.coordinates,
    })
  ) {
    return {
      kind: contractGeometry.kind,
      coordinates: contractGeometry.coordinates,
    };
  }

  if (isRenderableDrawing(item.manual_drawing)) {
    return item.manual_drawing;
  }

  return null;
}

export function mapItemShouldRenderPoint(item: ActionMapItem): boolean {
  const { latitude, longitude } = mapItemCoordinates(item);
  if (latitude === null || longitude === null) {
    return false;
  }

  return mapItemDrawing(item) === null;
}
