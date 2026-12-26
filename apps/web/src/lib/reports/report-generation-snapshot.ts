import type { ReportDataAvailability } from "@/lib/reports/data-availability";
import type { OrganizationReportScope } from "@/lib/organizations/contracts";
import type { DetailLevelId, ModuleState, PeriodId } from "@/lib/reports/report-pdf-data";
import { REPORT_GENERATION_FILTERS_VERSION } from "@/lib/reports/generation-period";
import {
  REPORT_ADVANCED_FILTERS_VERSION,
  type ReportAdvancedFilters,
} from "@/lib/reports/report-advanced-filters";
import type { ReportSelection } from "@/lib/reports/report-selection";

export const REPORT_SNAPSHOT_SCHEMA_VERSION = 2 as const;
export const REPORT_TEMPLATE_VERSION = "reports-template-v1" as const;
export const REPORT_RENDERER_VERSION = "official-report-html-v1" as const;

export function isReportModuleState(value: unknown): value is ModuleState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return [
    "dataAndCartography",
    "transparencyAndMethods",
    "rawData",
    "detailedFiles",
  ].every((key) => typeof candidate[key] === "boolean");
}

type ReportGenerationSnapshotScopeKind =
  | "global"
  | "account"
  | "association"
  | "arrondissement"
  | "single_action"
  | "organization";

export type ReportGenerationSnapshotProvenance =
  | {
      type: "single_action";
      actionId: string;
      source: "public.actions";
      resolvedAt: string;
    }
  | {
      type: "multi_action";
      source: "public.actions";
      resolvedAt: string;
      actionCount: number;
    }
  | {
      type: "organization";
      source: "organization_report_action_ids";
      resolvedAt: string;
      actionCount: number;
    };

export type ReportGenerationSnapshotMetadata = {
  snapshotSchemaVersion: typeof REPORT_SNAPSHOT_SCHEMA_VERSION;
  templateVersion: string;
  rendererVersion: string;
  /** Optional on historical v2 rows created before generation identities were added. */
  generationId?: string;
  /** Null for a direct generation; set to the immediate source for a derivation. */
  sourceGenerationId?: string | null;
  /** Optional on historical v2 rows created before filter versioning was added. */
  filtersVersion?: string;
  /** Present on versioned multi-action generations; absent on older snapshots. */
  advancedFiltersVersion?: string;
  /** The exact advanced selection applied to the canonical action corpus. */
  filters?: ReportAdvancedFilters;
  selection?: ReportSelection;
  generatedAt: string;
  period: {
    id: PeriodId;
    from: string | null;
    to: string;
    timeZone: "UTC" | "Europe/Paris";
  };
  scope: {
    kind: ReportGenerationSnapshotScopeKind;
    value: string;
    label: string;
  };
  detailLevel: DetailLevelId;
  modules: ModuleState;
  provenance: ReportGenerationSnapshotProvenance;
  methodology: {
    proxyVersion: string;
    qualityRulesVersion: string;
  };
  dataAvailability: {
    truncated: boolean;
    availableSources: string[];
    failedSources: string[];
    communityEvents: NonNullable<ReportDataAvailability["communityEventsAvailability"]>;
  };
  /** Exact private filters required to authorize a shared historical snapshot. */
  organizationScope?: OrganizationReportScope;
};

export function buildReportGenerationSnapshotMetadata(params: {
  generationId: string;
  sourceGenerationId?: string | null;
  generatedAt: string;
  period: ReportGenerationSnapshotMetadata["period"];
  scope: ReportGenerationSnapshotMetadata["scope"];
  detailLevel: DetailLevelId;
  modules: ModuleState;
  provenance: ReportGenerationSnapshotProvenance;
  methodology: ReportGenerationSnapshotMetadata["methodology"];
  filters: ReportAdvancedFilters;
  selection?: ReportSelection;
  dataAvailability: ReportDataAvailability & {
    communityEventsAvailability: NonNullable<ReportDataAvailability["communityEventsAvailability"]>;
    sourceHealth: NonNullable<ReportDataAvailability["sourceHealth"]>;
  };
  organizationScope?: OrganizationReportScope;
}): ReportGenerationSnapshotMetadata {
  return {
    snapshotSchemaVersion: REPORT_SNAPSHOT_SCHEMA_VERSION,
    templateVersion: REPORT_TEMPLATE_VERSION,
    rendererVersion: REPORT_RENDERER_VERSION,
    generationId: params.generationId,
    sourceGenerationId: params.sourceGenerationId ?? null,
    filtersVersion: REPORT_GENERATION_FILTERS_VERSION,
    advancedFiltersVersion: REPORT_ADVANCED_FILTERS_VERSION,
    filters: params.filters,
    ...(params.selection ? { selection: params.selection } : {}),
    generatedAt: params.generatedAt,
    period: params.period,
    scope: params.scope,
    detailLevel: params.detailLevel,
    modules: params.modules,
    provenance: params.provenance,
    methodology: params.methodology,
    dataAvailability: {
      truncated: params.dataAvailability.isTruncated === true,
      availableSources: [...(params.dataAvailability.sourceHealth?.availableSources ?? [])],
      failedSources: [...(params.dataAvailability.sourceHealth?.failedSources ?? [])],
      communityEvents: params.dataAvailability.communityEventsAvailability,
    },
    ...(params.organizationScope ? { organizationScope: params.organizationScope } : {}),
  };
}
