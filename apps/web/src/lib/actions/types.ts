export const ACTION_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

export type ActionStatus = (typeof ACTION_STATUSES)[number];

/** Server-selected creation channel persisted independently from scientific provenance. */
export type ActionCreationOrigin = "native_cleanmymap" | "admin_import" | "external_sync";

export type ActionMapViewportQuery = {
  south: number;
  west: number;
  north: number;
  east: number;
  zoom: number | null;
};

export const ACTION_ENTITY_TYPES = ["action", "clean_place", "spot"] as const;
export type ActionSourceName = "actions" | "spots" | "local";

import type { ActionDataQualitySummary } from "./quality/data-quality-types";
import type { ActionQualityGrade } from "./quality/quality-rules";
import type { WasteCategorySlug } from "@/lib/waste/types";
import type {
  ActionWasteMeasurementMethod,
  CanonicalWasteBreakdown,
} from "@/lib/waste/measurement";
import type { ActionWasteCharacterization } from "@/lib/waste/characterization";
import type {
  ActionCigaretteButtsMeasurements,
  RawCigaretteButtsMeasurementInput,
} from "@/lib/waste/cigarette-butts";
import type { ActionVolunteerParticipation, CollectorsCountProvenance } from "./volunteer-participation";
import type { OrganizerType } from "./organizer-type";
import type { ActionContext, ActionContextSource } from "./action-context";
import type { ActionFieldRoleCode } from "./field-roles";
import type { RouteCalibrationContext } from "@/lib/route/route-calibration";
import type {
  OperationalRoute,
  LegacyOperationalRoute,
} from "@/lib/route/route-operational";
import type { RoutePlannerProof } from "@/lib/route/route-planner-proof-contract";
import type { AdministrativeRequirements } from "./administrative-requirements";
import type { SupportNeed } from "./formalities/accompaniment";
import type { ActionFormalitiesFacts } from "./formalities/qualification";
import type { ActionFormalitiesWorkflowState } from "./formalities/workflow";
import type { RouteGeometryMode, RouteGeometryProvider } from "@/lib/route/route-contract";
import type { ActionRouteVersioning } from "@/lib/route/route-active-version";
import type {
  ActionAccessibilityStatus,
  ActionAccessibilityObservedMeasure,
  ActionEquipmentInventory,
  ActionMaterialSuggestion,
  ActionPreparationChecklistItem,
  ActionOrganizationalRelations,
  ActionRefreshmentsProvided, ActionDeclaredSessionSummary,
} from "./preparation-contract";
import type { ActionInterventionModeSelection } from "./intervention-mode";

export type ActionRecordType = (typeof ACTION_ENTITY_TYPES)[number];
export type LegacyActionRecordType = "action" | "clean_place" | "other";
export type ActionGeometryKind = "point" | "polyline" | "polygon" | "multiline";
const ACTION_GEOMETRY_SOURCES = [
  "manual",
  "gpx_import",
  "gps_tracking",
  "reference",
  "routed",
  "estimated_route",
  "estimated_area",
  "fallback_point",
] as const;
// The runtime literal remains the single source for this derived public type;
// keep an explicit value reference because ESLint cannot see typeof usage.
void ACTION_GEOMETRY_SOURCES;
export type ActionGeometryOrigin = (typeof ACTION_GEOMETRY_SOURCES)[number];
export type ActionGeometrySource = ActionGeometryOrigin;
export type ActionRouteTopology = "loop" | "point_to_point";
export type ActionGeometryMethod =
  | "automatic"
  | "generator"
  | "manual"
  | "gpx_import"
  | "location_only";
type ActionGpxImportIntent = "planned" | "observed";
type ActionGpxImportSegment = {
  /** UI candidate identity; older persisted segments may omit it. */
  fileId?: string;
  fileName: string;
  traceIndex: number;
  segmentIndex: number;
  coordinates: [number, number][];
  distanceKm: number;
  pointCount: number;
  topology: ActionRouteTopology;
  sourceFingerprint: string;
};
export type ActionGpxImportFile = {
  /** Stable identity of this candidate across draft persistence and retries. */
  fileId?: string;
  fileName: string;
  provenance: "planned" | "unknown";
  segments: ActionGpxImportSegment[];
  error?: string;
};
export type ActionLocationCoordinates = {
  latitude: number;
  longitude: number;
};
export type ActionGpxImportMetadata = {
  source: "gpx_import";
  observedDistanceKm: number;
  pointCount: number;
  inferredTopology: ActionRouteTopology;
  /** A multi-segment file never gets one synthetic topology; this is per segment. */
  segmentTopologies?: ActionRouteTopology[];
  segmentDistancesKm?: number[];
  segmentPointCounts?: number[];
  segmentCount?: number;
  traceCount?: number;
  /** Explicit marker written by the CleanMyMap planner export. */
  provenance?: "planned" | "unknown";
  /** Explicit user intent. A planned file is never an observed contribution. */
  intent?: ActionGpxImportIntent;
  /** Sanitized public projection of the GPX provenance. */
  gpxImportProvenance?: "planned" | "unknown";
  /** Bounded, independent file/segment candidates kept for persistence and retries. */
  files?: ActionGpxImportFile[];
  fileName?: string;
};
export type ActionGpxImportRemovalTarget =
  | { kind: "file"; fileId?: string; fileIndex: number }
  | { kind: "segment"; fileId?: string; fileIndex: number; sourceFingerprint: string };
export type ActionObservedCoverage = {
  type: "MultiLineString";
  coordinates: [number, number][][];
  traceCount: number;
  individualDistancesKm: number[];
  sources?: ActionGeometrySource[];
  coverageDistanceKm: null;
  coverageVersion: string;
};
export type ActionSimulatedRouteCoverage = {
  type: "MultiLineString";
  /** Leaflet order: [latitude, longitude]. These are estimated, not observed traces. */
  coordinates: [number, number][][];
  groupCount: number;
  /** Preferred 5–8 grouping, or a bounded explicit exception such as [5,4]. */
  groupSizePolicy?: "preferred_5_to_8" | "explicit_exception";
  groupParticipantCounts: number[];
  durationMinutes: number;
  /** Target distance for each hypothetical group, never an observed distance. */
  targetDistanceKm: number;
  /** Provider-reported lengths of the hypothetical routes, one per group. */
  individualSimulatedDistancesKm?: number[];
  /** Sum of the hypothetical route lengths; not a unique covered-network length. */
  totalSimulatedDistanceKm?: number;
  /** Requires a defensible spatial union, which is not computed by this version. */
  uniqueNetworkDistanceKm?: null;
  /** Never populated by reconstruction; requires a field observation. */
  observedDistanceKm?: null;
  speedKmPerHour: 1 | 3;
  geometrySource: "estimated_route";
  provenance: "estimated";
  status: "hypothetical";
  coverageVersion: "simulated-routes-v1" | "simulated-routes-v2" | "simulated-routes-v3";
};
export type ActionSubmissionMode = "quick" | "complete";
export type ActionPhase =
  | "pre_action"
  | "post_action_draft"
  | "post_action_complete";
export type ActionAccessMode = "public" | "invite_link" | "internal";
export type { ActionQualityGrade } from "./quality/quality-rules";
export type ActionImpactLevel = "faible" | "moyen" | "fort" | "critique";
export type ActionVisionSource = "heuristic" | "hybrid" | "vision";
export type ActionVisionDensity = "sec" | "humide_dense" | "mouille";

export type ActionPreparationData = {
  /** Provenance of the primary organizer display name; absent on historical actions. */
  organizerReferenceStatus?: import("./organizer-type").OrganizerReferenceStatus;
  /** Declared organizational relationships; they confer no account or permission. */
  organizationalRelations?: ActionOrganizationalRelations;
  /** Optional, versioned organizer choice; absent on historical actions. */
  interventionMode?: ActionInterventionModeSelection;
  /** Organizer-declared sports collection practice; absent on historical actions. */
  plogging?: boolean;
  actionTitle?: string;
  shortDescription?: string;
  communeZoneLabel?: string;
  /** Explicit country selection for the action location; absent on legacy actions. */
  actionCountryCode?: string;
  pointDeRendezVous?: string;
  zoneCiblePrevue?: string;
  actionDate?: string;
  meetingTime?: string;
  departureTime?: string;
  /** Explicitly distinguishes an entered duration from the SQL compatibility value 0. */
  durationMinutesDeclared?: boolean;
  /** Legacy compatibility only; read older planner data when present. */
  estimatedDurationMinutes?: number;
  plannedObjective?: "repérage" | "nettoyage" | "collecte_mégots" | "action_mixte" | "sensibilisation" | "autre";
  placeType?: string;
  estimatedDifficulty?: "facile" | "moderee" | "soutenue";
  accessibility?: string;
  /** Structured observation state; this is not a PMR certification. */
  accessibilityStatus?: ActionAccessibilityStatus;
  /** Persisted route version reference; stores no geometry. */
  accessibilityAlternativeRouteVersionId?: string;
  /** Organizer instructions; these are plans, not proof that support was delivered. */
  accessibilityPausePlan?: string;
  accessibilityEarlyDeparturePlan?: string;
  accessibilityAlternativeMissions?: string[];
  accessibilityConditionsSource?: string;
  accessibilityConditionsVerifiedAt?: string;
  /** Organizer/participant attestations stay separate from declarations and private requests. */
  accessibilityObservedMeasures?: ActionAccessibilityObservedMeasure[];
  safetyInstructions?: string;
  recommendedMaterials?: string;
  /** Organizer-provided equipment, kept separate from volunteer suggestions. */
  materialsProvided?: string;
  /** Quick suggestions only; never interpreted as universal requirements. */
  suggestedMaterials?: ActionMaterialSuggestion[];
  /** Structured equipment availability; omitted fields remain unknown. */
  equipmentInventory?: ActionEquipmentInventory;
  /** Quantified equipment requested from volunteers; promises are stored separately. */
  equipmentNeeds?: import("./preparation-contract").ActionEquipmentNeed[];
  /** Independent refreshment announcements; omitted fields remain unknown. */
  refreshmentsProvided?: ActionRefreshmentsProvided;
  participantMessage?: string;
  /** Legacy read only; never accepted on new writes or mapped to FormState. */
  creatorRole?: "organisateur" | "benevole" | "association" | "etudiant" | "autre";
  /** Legacy read compatibility only; never accepted from new write payloads. */
  preparationState?: "brouillon" | "pret_a_partager" | "action_en_cours" | "a_completer_apres_action";
  /** Dedicated administrative validation state, independent from the legacy preparationState. */
  administrativeRequirements?: AdministrativeRequirements;
  /** User-supplied legal facts used by the separately persisted qualification workflow. */
  formalitiesContext?: ActionFormalitiesFacts;
  /** Optional organizer preferences, not administrative evidence. */
  formalitiesSupportNeeds?: SupportNeed[];
  /** Server-managed qualification trace and per-formality user progress. */
  formalitiesWorkflow?: ActionFormalitiesWorkflowState;
  logisticsNotes?: string;
  /** Structured checklist for the organizer; items are never auto-checked. */
  preparationChecklist?: ActionPreparationChecklistItem[];
  /** Legacy free-text checklist kept for historical compatibility. */
  checklistBeforeDeparture?: string;
  volunteersExpected?: number;
  volunteerParticipation?: ActionVolunteerParticipation | null;
  /** Optional explicit context selection kept with drafts and pre-actions. */
  actionContextSelection?: ActionContext | null;
  /** Explicit school confirmation is traceable without children identities. */
  schoolContextConfirmed?: boolean;
  groupJoinEnabled?: boolean;
  /** User-selected role intentions; never an active assignment before confirmation. */
  fieldRoleIntentions?: ActionFieldRoleIntention[];
  expectedWasteCategories?: WasteCategorySlug[];
  midRouteLocationLabel?: string;
  /** Canonical route topology; legacy payloads are normalized before persistence. */
  routeTopology?: ActionRouteTopology;
  /** Explicit creation source selected in the canonical form. */
  geometryMethod?: ActionGeometryMethod;
  /** Publicly safe GPX provenance marker; never implies an accepted contribution. */
  gpxImportProvenance?: "planned" | "unknown";
  /** Immutable route evidence captured before this action was created. */
  routeCalibrationContext?: RouteCalibrationContext;
  /** Mutable operational copy planned from the planner, kept separate from the snapshot. */
  operationalRoute?: OperationalRoute;
  /** Server-managed active route version and applied-version history. */
  routeVersioning?: ActionRouteVersioning;
  /** Public projection of a server-attested active route version. */
  routeGeometryProvenance?: "server_verified";
  /** @deprecated Read compatibility only; normalize to operationalRoute. */
  actualRoute?: LegacyOperationalRoute;
  /** User target only; never treated as the measured provider distance. */
  routeTargetDistanceKm?: number;
  /** Provenance of the target value; absent means legacy and therefore derived. */
  routeTargetDistanceSource?: "derived" | "manual";
  /** Version of the policy used for a derived target. */
  routeTargetDistancePolicyVersion?: string;
  /** Coordinates selected for route endpoints; avoids a second server geocode. */
  midRouteCoordinates?: ActionLocationCoordinates;
  arrivalCoordinates?: ActionLocationCoordinates;
  /** Measured length of an observed route (GPS tracking or GPX), kept separate from the target. */
  routeObservedDistanceKm?: number;
  /** Human description of the intended route; text never creates geometry. */
  plannedRouteDescription?: string;
  /** Human description of the route actually observed; text never creates geometry. */
  observedRouteDescription?: string;
  /** Validated planned GPX, persisted separately from observed GPX evidence. */
  plannedRouteGpx?: ActionGpxImportMetadata;
  /** ID of a private action_media route reference image; binary data is never in action JSON. */
  routeReferenceImageMediaId?: string | null;
  /** Canonical metadata for a validated user-provided GPX trace. */
  gpxImport?: ActionGpxImportMetadata;
  /** Official SPOGOMI route reference; never an observed ground trace. */
  spogomiOfficialReference?: {
    source: "official_reference";
    fileName: string;
    pointCount: number;
    referenceDistanceKm: number;
    note: string;
  };
  /** Server-managed SPOGOMI creation correlation; never public action content. */
  spogomiCreationKey?: string;
  /** Server-managed fingerprint paired with spogomiCreationKey. */
  spogomiCreationFingerprint?: string;
  /** Server-managed environmental projection from certified SPOGOMI results. */
  spogomiConsolidation?: {
    consolidationKey: string;
    projectionVersion: string;
    sourceHash: string;
    projectionRevision: number;
    teamsIncluded: number;
    participantsPresent: number;
    totalWasteMassGrams: number | null;
    cigaretteButtsMassGrams: number | null;
    cigaretteButtsCount: number | null;
    categoriesWithoutMapping: string[];
    excludedMeasures: string[];
    officialReferenceOnly: boolean;
  };
  /** Recomputable multi-trace coverage; never an itinerary or summed distance. */
  observedCoverage?: ActionObservedCoverage;
  /** Hypothetical multi-group coverage; never an observed surface or distance. */
  simulatedRouteCoverage?: ActionSimulatedRouteCoverage;
  /** Measured or estimated result of the server-side route provider. */
  routeNetworkDistanceKm?: number;
  routeGeometryMode?: RouteGeometryMode;
  routeGeometryProvider?: RouteGeometryProvider;
  referenceAreaProvenance?: {
    kind: "official_park";
    source: "ville_de_paris";
    attribution: string;
    license: "ODbL";
    sourceUrl: string;
  };
} & ActionDeclaredSessionSummary;

export type ActionFieldRoleIntention = {
  userId: string;
  roleCodes: ActionFieldRoleCode[];
  status: "pending";
};

export type ActionPhotoAsset = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  dataUrl: string;
};

type ActionVisionConfidence<T> = {
  value: T;
  confidence: number;
  interval?: [number, number] | null;
};

export type ActionVisionEstimate = {
  modelVersion: string;
  source: ActionVisionSource;
  provisional: boolean;
  bagsCount: ActionVisionConfidence<number>;
  fillLevel: ActionVisionConfidence<number>;
  density: ActionVisionConfidence<ActionVisionDensity>;
  wasteKg: ActionVisionConfidence<number>;
};

export type ActionMegotsCondition = "propre" | "humide" | "mouille";

export type ActionWasteBreakdown = CanonicalWasteBreakdown & {
  collectionDeclaration?: import("@/lib/waste/collection-declaration").CollectionDeclaration;
  /** Optional partial post-action characterization keyed by canonical slug. */
  characterizationKg?: ActionWasteCharacterization;
  /** Legacy read compatibility only; new writes use the canonical fields. */
  megotsKg?: number;
  megotsCondition?: ActionMegotsCondition;
  /** Legacy read compatibility only; new writes use recyclablesKg. */
  plastiqueKg?: number;
  /** Legacy read compatibility only; use glassKg for new writes. */
  verreKg?: number;
  /** Legacy read compatibility only; use recyclablesKg for new writes. */
  metalKg?: number;
  /** Legacy read compatibility only; use householdWasteKg or otherWasteKg. */
  mixteKg?: number;
  triQuality?: "faible" | "moyenne" | "elevee";
};

export type { ActionWasteMeasurementMethod };

export type ActionQualityBreakdown = {
  completeness: number;
  coherence: number;
  geoloc: number;
  traceability: number;
  freshness: number;
};

export type ActionListItem = {
  id: string;
  created_at: string;
  created_by_clerk_id?: string | null;
  actor_name: string | null;
  association_name?: string | null;
  organizer_type?: OrganizerType | null;
  action_context?: ActionContext | null;
  action_context_source?: ActionContextSource | null;
  school_context_confirmed?: boolean | null;
  action_date: string;
  location_label: string;
  latitude: number | null;
  longitude: number | null;
  waste_kg: number | null;
  cigarette_butts: number | null;
  waste_pollution_score?: number | null;
  cigarette_butts_pollution_score?: number | null;
  post_action_pollution_score?: number | null;
  volunteers_count: number | null;
  collectors_count?: number | null;
  duration_minutes: number;
  notes: string | null;
  status: ActionStatus;
  published_at?: string | null;
  record_type?: LegacyActionRecordType;
  source?: string;
  source_status?: string | null;
  notes_plain?: string | null;
  observed_at?: string;
  geometry_kind?: ActionGeometryKind | null;
  geometry_geojson?: string | null;
  geometry_confidence?: number | null;
  geometry_source?: ActionGeometrySource | null;
  manual_drawing?: ActionDrawing | null;
  manual_drawing_geojson?: string | null;
  submission_mode?: ActionSubmissionMode | null;
  quality_score?: number;
  quality_grade?: ActionQualityGrade;
  quality_flags?: string[];
  quality_breakdown?: ActionQualityBreakdown;
  to_fix_priority?: boolean;
  impact_level?: ActionImpactLevel;
  waste_breakdown?: ActionWasteBreakdown | null;
  waste_categories?: WasteCategorySlug[] | null;
  data_quality?: ActionDataQualitySummary;
  contract?: {
    id: string;
    type: ActionRecordType;
    status: ActionStatus;
    source: string;
    location: {
      label: string;
      latitude: number | null;
      longitude: number | null;
      departmentCode?: string | null;
      departmentName?: string | null;
      regionCountryCode?: string | null;
      regionCode?: string | null;
      regionName?: string | null;
    };
    geometry: {
      kind: ActionGeometryKind;
      coordinates: [number, number][];
      geojson: string | null;
      confidence: number | null;
      geometrySource: ActionGeometrySource;
      origin: ActionGeometryOrigin;
    };
    dates: {
      observedAt: string;
      createdAt: string | null;
      importedAt: string | null;
      validatedAt: string | null;
      eventStartTime?: string | null;
      eventEndTime?: string | null;
      actionTimezone?: string | null;
      eventStartAt?: string | null;
      eventEndAt?: string | null;
    };
    metadata: {
      actorName: string | null;
      associationName?: string | null;
      organizerType?: OrganizerType | null;
      organizerId?: string | null;
      organizerName?: string | null;
      actionContext?: ActionContext | null;
      actionContextSource?: ActionContextSource | null;
      schoolContextConfirmed?: boolean | null;
      notes: string | null;
      notesPlain: string | null;
      groupJoinEnabled: boolean | null;
      actionPhase?: ActionPhase | null;
      preparationData?: ActionPreparationData | null;
      wasteKg: number | null;
      cigaretteButtsMeasurements?: ActionCigaretteButtsMeasurements | null;
      volunteerParticipation?: ActionVolunteerParticipation | null;
      cigaretteButtsKg?: number | null;
      cigaretteButts: number | null;
      postActionPollutionScore?: number | null;
      volunteersCount: number | null;
      collectorsCount?: number | null;
      collectionAttributionVersion?: "collectors-v1" | null;
      durationMinutes: number;
      manualDrawing: ActionDrawing | null;
      wasteBreakdown?: ActionWasteBreakdown | null;
      wasteMeasurementMethod?: ActionWasteMeasurementMethod | null;
      placeType?: string | null;
      submissionMode?: ActionSubmissionMode | null;
      departureLocationLabel?: string | null;
      arrivalLocationLabel?: string | null;
      routeStyle?: "direct" | "souple" | null;
      routeTargetDistanceKm?: number;
      routeAdjustmentMessage?: string | null;
      photos?: ActionPhotoAsset[] | null;
      visionEstimate?: ActionVisionEstimate | null;
    };
    dataQuality?: ActionDataQualitySummary;
  };
};

export type ActionListResponse = {
  status: "ok";
  count: number;
  items: ActionListItem[];
  isTruncated?: boolean;
  partialSource?: boolean;
  sourceHealth?: {
    partial: boolean;
    failedSources: ActionSourceName[];
    availableSources: ActionSourceName[];
    warnings: string[];
  };
};

type ActionDrawingKind = "polyline" | "polygon";

export type ActionDrawing = {
  kind: ActionDrawingKind;
  coordinates: [number, number][];
};

export type CreateActionPayload = {
  /** Enterprise link request carried only to the atomic create RPC. */
  personalAiDeclarationId?: string;
  collectiveEnvironmentalLink?: { reportId: string; publishAggregate: boolean };
  organizationLink?: { organizationId: string; siteId: string | null };
  actorName?: string;
  associationName?: string;
  organizerType?: OrganizerType | null;
  organizerId?: string | null;
  organizerName?: string | null;
  /** Explicit context selection; null/omission keeps automatic resolution. */
  actionContext?: ActionContext | null;
  schoolContextConfirmed?: boolean;
  organizerAccounts?: string[];
  participantAccounts?: string[];
  groupJoinEnabled?: boolean;
  cleanmymapCollaborationDeclared?: boolean;
  accessMode?: ActionAccessMode;
  actionPhase?: ActionPhase;
  preparationData?: ActionPreparationData | null;
  /** Canonical itinerary → action handoff; persisted inside preparationData. */
  routeCalibrationContext?: RouteCalibrationContext | null;
  /** Ephemeral HMAC proof; consumed by the server and never persisted. */
  plannerSnapshotProof?: RoutePlannerProof | null;
  actionDate: string;
  actionTimezone?: string | null;
  locationLabel: string;
  departmentCode?: string | null;
  departmentName?: string | null;
  regionCountryCode?: string | null;
  regionCode?: string | null;
  regionName?: string | null;
  departureLocationLabel?: string;
  arrivalLocationLabel?: string;
  routeTopology?: ActionRouteTopology;
  routeStyle?: "direct" | "souple";
  routeTargetDistanceKm?: number;
  routeAdjustmentMessage?: string;
  latitude?: number;
  longitude?: number;
  wasteKg: number | null;
  cigaretteButtsMeasurements?: RawCigaretteButtsMeasurementInput | null;
  /** Explicit multi-lot input; when present it is the sole cigarette-butt source. */
  cigaretteButtsLots?: RawCigaretteButtsMeasurementInput["cigaretteButtsLots"];
  volunteerParticipation?: ActionVolunteerParticipation | null;
  cigaretteButtsMassKg?: number | null;
  cigaretteButtsVolumeLiters?: number | null;
  cigaretteButtsCondition?: ActionMegotsCondition | null;
  cigaretteButtsKg?: number | null;
  cigaretteButts: number | null;
  cigaretteButtsCount?: number | null;
  volunteersCount: number;
  /** Number of physically present people who collected; null means unknown. */
  collectorsCount?: number | null;
  collectorsCountProvenance?: Exclude<CollectorsCountProvenance, "historical_unknown" | null>;
  durationMinutes: number;
  eventStartTime?: string | null;
  eventEndTime?: string | null;
  notes?: string;
  placeType?: string;
  manualDrawing?: ActionDrawing;
  /** Provenance of the final geometry represented by manualDrawing. */
  geometrySource?: ActionGeometrySource | null;
  submissionMode?: ActionSubmissionMode;
  wasteBreakdown?: ActionWasteBreakdown;
  wasteMeasurementMethod?: ActionWasteMeasurementMethod | null;
  recordType?: ActionRecordType;
  photos?: ActionPhotoAsset[];
  visionEstimate?: ActionVisionEstimate | null;
  // Données utilisateur automatiques
  userMetadata?: {
    userId: string;
    handle?: string;
    username?: string;
    displayName?: string;
    email?: string;
  };
};

type OptionalActionMapFields = Partial<
  Pick<
    ActionListItem,
    | "source_status"
    | "volunteers_count"
    | "duration_minutes"
    | "notes_plain"
    | "source"
    | "organizer_type"
    | "action_context"
    | "action_context_source"
    | "school_context_confirmed"
    | "geometry_kind"
    | "geometry_geojson"
    | "geometry_confidence"
    | "geometry_source"
    | "manual_drawing"
    | "manual_drawing_geojson"
    | "submission_mode"
    | "quality_score"
    | "quality_grade"
    | "quality_flags"
    | "quality_breakdown"
    | "to_fix_priority"
    | "impact_level"
    | "waste_breakdown"
    | "waste_categories"
    | "data_quality"
  >
>;

export type ActionMapItem = Pick<
  ActionListItem,
  | "id"
  | "action_date"
  | "location_label"
  | "latitude"
  | "longitude"
  | "waste_kg"
  | "cigarette_butts"
  | "waste_pollution_score"
  | "cigarette_butts_pollution_score"
  | "post_action_pollution_score"
  | "collectors_count"
  | "status"
  | "created_by_clerk_id"
> &
  OptionalActionMapFields & {
    record_type?: ActionRecordType | LegacyActionRecordType;
    contract?: ActionListItem["contract"];
  };

export type ActionMapResponse = {
  status: "ok";
  count: number;
  daysWindow: number | null;
  items: ActionMapItem[];
  /** The bounded source window was exhausted before the public filters ran. */
  isTruncated?: boolean;
  partialSource?: boolean;
  sourceHealth?: {
    partial: boolean;
    failedSources: ActionSourceName[];
    availableSources: ActionSourceName[];
    warnings: string[];
  };
};
