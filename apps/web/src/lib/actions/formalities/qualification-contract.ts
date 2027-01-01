export const ACTION_FORMALITIES_SCHEMA_VERSION = "action-formalities-qualification-v1" as const;
export const FORMALITIES_RULE_VERIFIED_ON = "2027-01-01" as const;

export type FormalityRuleScope =
  | {
      kind: "national";
      countryCode: "FR";
    }
  | {
      kind: "department";
      countryCode: "FR";
      departmentCode: string;
    }
  | {
      kind: "commune";
      countryCode: "FR";
      codeInsee: string;
    }
  | {
      kind: "epci";
      countryCode: "FR";
      epciCode: string;
    }
  | {
      kind: "arrondissement";
      countryCode: "FR";
      communeCode: string;
      arrondissementCode: string;
    }
  | {
      kind: "special_territory";
      countryCode: "FR";
      code: string;
    };

export type FormalityRequirementStatus =
  | "required"
  | "recommended"
  | "not_required"
  | "unknown";
export type FormalityProcedureKind =
  | "city_aot"
  | "police_declaration"
  | "police_authorization"
  | "other_manager"
  | "information_only"
  | "none"
  | "unknown";

export type FormalitiesAuthorityKind =
  | "paris_city"
  | "police_prefecture"
  | "other_manager"
  | "unknown";

export type FormalitiesTerritory = {
  /** Null means that no action-specific jurisdiction has been established. */
  countryCode: string | null;
  locationStatus?: "unknown" | "country_selected" | "administrative_area_resolved" | "uncertain";
  administrativeAreas?: Array<{
    source: "organizer_selected" | "geo.api.gouv.fr" | "persisted_department";
    type: "country" | "region" | "department" | "commune" | "epci" | "arrondissement";
    code: string;
    label: string;
    parentCode: string | null;
  }>;
  /** Evidence derived server-side from a resolved metropolitan point, never user-declared. */
  jurisdictionEvidence?: "metropolitan_point";
  code: string;
  label: string;
  commune?: {
    codeInsee: string;
    label: string;
  } | null;
  department?: {
    code: string;
    label: string;
  } | null;
  region?: {
    code: string;
    label: string;
  } | null;
  specialTerritory?: {
    code: string;
    label: string;
  } | null;
  epci?: { code: string; label: string } | null;
  arrondissement?: {
    code: string;
    label: string;
  } | null;
};

export type FormalitiesOfficialSource = {
  id: string;
  title: string;
  authorityLevel: "municipal" | "police" | "national";
  url: string;
  verifiedOn: string;
  scope: string;
};

export type FormalitiesOfficialChannel = {
  kind: "official_page" | "official_platform" | "official_email" | "manager_to_confirm";
  label: string;
  url: string | null;
  /** Only populated when the source explicitly proves an official email channel. */
  emailAddress?: string | null;
};

type FormalitiesDeadline = {
  minimumValue: number;
  unit: "days" | "months";
  note: string;
};

export type ActionFormality = {
  id: string;
  ruleId?: string | null;
  ruleScope?: FormalityRuleScope | null;
  requirementStatus: FormalityRequirementStatus;
  procedureKind: FormalityProcedureKind;
  competentAuthority: {
    kind: FormalitiesAuthorityKind;
    label: string;
  };
  recipient: string | null;
  source: FormalitiesOfficialSource | null;
  supportingSources: FormalitiesOfficialSource[];
  scope: string;
  justification: string;
  deadline: FormalitiesDeadline | null;
  officialChannel: FormalitiesOfficialChannel | null;
  requestedInformation: string[];
  requestedDocuments: string[];
};

export type FormalitiesBoolean = boolean | "unknown";

export type ActionFormalitiesFacts = {
  territory: FormalitiesTerritory;
  publicSpace: "public_domain" | "private_domain" | "unknown";
  manager: {
    kind:
      | "paris_city"
      | "state"
      | "sncf"
      | "haropa"
      | "other_public"
      | "private"
      | "unknown";
    label: string | null;
  };
  isCleanwalk: boolean;
  isPublicRoadwayActivity: FormalitiesBoolean;
  /** Explicit access fact for a non-road venue; absent legacy snapshots stay unknown. */
  isOpenToPublicSpace?: FormalitiesBoolean;
  isCortegeOrGathering: FormalitiesBoolean;
  isItinerant: FormalitiesBoolean;
  isClaiming: FormalitiesBoolean;
  hasInstallations: FormalitiesBoolean;
  requiresPhysicalOccupation: FormalitiesBoolean;
  localCustomaryUse: FormalitiesBoolean;
  largeCrowdOrComplexInstallations: FormalitiesBoolean;
};

export type ActionFormalitiesQualification = {
  schemaVersion: typeof ACTION_FORMALITIES_SCHEMA_VERSION;
  rulesetVersion: string | null;
  territory: FormalitiesTerritory;
  formalities: ActionFormality[];
  unresolvedQuestions: string[];
};
