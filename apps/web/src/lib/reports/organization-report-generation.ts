import "server-only";
import type { OrganizationReportScope } from "@/lib/organizations/contracts";
import { OrganizationServiceError, readOrganization } from "@/lib/organizations/service";
import { loadOrganizationReport } from "@/lib/organizations/report";
import { summarizeOrganizationReport } from "@/lib/organizations/report-summary";
import { normalizeReportAdvancedFilters } from "./report-advanced-filters";
import { buildReportGenerationSnapshotMetadata, REPORT_SNAPSHOT_SCHEMA_VERSION } from "./report-generation-snapshot";
import type { ReportGenerationHistoryInput } from "./report-generation-history-contract";
import type { DetailLevelId, ModuleState } from "./report-pdf-data";
import { syncGoalBalance } from "@/lib/environmental-impact-estimator/environmental-goals.server";
import { buildOrganizationEngagementChapter, unavailableEngagementChapter } from "./organization-engagement-chapter";

function metricDetail(metric: { value: number | null; known: number; total: number; coverage: number | null }) {
  const coverage = metric.coverage === null ? "couverture inconnue" : `${Math.round(metric.coverage * 100)} %`;
  return `${metric.known}/${metric.total} actions renseignées; ${coverage}`;
}

function stat(label: string, metric: { value: number | null; known: number; total: number; coverage: number | null }) {
  return { label, value: metric.value, detail: metricDetail(metric) };
}

function assertRoleScope(scope: OrganizationReportScope, role: string, siteId: string | null) {
  if (role === "member") throw new OrganizationServiceError(403);
  if (role === "site_manager" && ((scope.siteId && scope.siteId !== siteId) || scope.campaignId)) {
    throw new OrganizationServiceError(403);
  }
}

export async function buildOrganizationReportGenerationInput(params: {
  actorUserId: string;
  scope: OrganizationReportScope;
  detailLevel: DetailLevelId;
  modules: ModuleState;
  includeEngagements?: boolean;
  generationId: string;
  now: Date;
}): Promise<ReportGenerationHistoryInput> {
  const initialAuthorization = await readOrganization(params.actorUserId, params.scope.organizationId, 0);
  assertRoleScope(params.scope, initialAuthorization.role, initialAuthorization.site_id);
  const effectiveScope = initialAuthorization.role === "site_manager" && !params.scope.siteId
    ? { ...params.scope, siteId: initialAuthorization.site_id }
    : params.scope;
  const site = effectiveScope.siteId ? initialAuthorization.sites.find((item) => item.id === effectiveScope.siteId) : null;
  const campaign = effectiveScope.campaignId ? initialAuthorization.campaigns.find((item) => item.id === effectiveScope.campaignId) : null;
  if ((effectiveScope.siteId && !site) || (effectiveScope.campaignId && !campaign)) throw new OrganizationServiceError(403);

  const rows = await loadOrganizationReport(params.actorUserId, effectiveScope);
  // Goals have organization ownership. A site or campaign does not establish
  // an association to those goals, so it cannot receive this projection.
  let engagements;
  if (params.includeEngagements && !effectiveScope.siteId && !effectiveScope.campaignId &&
    (initialAuthorization.role === "owner" || initialAuthorization.role === "manager")) {
    try {
      engagements = buildOrganizationEngagementChapter(
        await syncGoalBalance({ kind: "organization", id: effectiveScope.organizationId }, params.actorUserId),
      );
    } catch {
      engagements = unavailableEngagementChapter();
    }
  }
  const finalAuthorization = await readOrganization(params.actorUserId, params.scope.organizationId, 0);
  if (initialAuthorization.role !== finalAuthorization.role || initialAuthorization.site_id !== finalAuthorization.site_id) {
    throw new OrganizationServiceError(409);
  }
  assertRoleScope(effectiveScope, finalAuthorization.role, finalAuthorization.site_id);

  const summary = summarizeOrganizationReport(rows);
  const scopeLabel = [initialAuthorization.name, site?.name, campaign?.title].filter(Boolean).join(" · ");
  const generatedAt = params.now.toISOString();
  const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
  const unknown = "Inconnu";
  const stats = [
    stat("Masse déclarée (kg)", summary.massDeclaredKg),
    stat("Masse calculée distincte (kg)", summary.massCalculatedKg),
    stat("Mégots déclarés", summary.butts),
    stat("Participations cumulées", summary.participationsCumulative),
    stat("Ramasseurs déclarés", summary.collectors),
    stat("Durées des actions (minutes)", summary.actionDurationMinutes),
    { label: "Personnes uniques", value: null, detail: unknown },
    { label: "Heures individuelles démontrées", value: null, detail: unknown },
  ];
  const rowsForPdf = rows.map((row) => ({
    date: row.date,
    massDeclaredKg: row.massKg,
    cigaretteButts: row.butts,
    participations: row.participations,
    actionDurationMinutes: row.durationMinutes,
    collectorsReported: row.collectorsCountProvenance && row.collectorsCountProvenance !== "historical_unknown" ? row.collectorsCount : null,
    wasteCategories: row.wasteCategories?.join("; ") ?? null,
    placeType: row.placeType,
  }));
  const filters = normalizeReportAdvancedFilters(undefined);
  const payload = {
    title: `Bilan RSE privé — ${scopeLabel}`,
    rubrique: "reporting" as const,
    periode: "custom_range" as const,
    organizationType: "organization",
    organizationName: initialAuthorization.name,
    snapshotSchemaVersion: REPORT_SNAPSHOT_SCHEMA_VERSION,
    snapshotMetadata: buildReportGenerationSnapshotMetadata({
      generationId: params.generationId,
      generatedAt,
      period: { id: "custom_range", from: effectiveScope.from, to: effectiveScope.to, timeZone: "UTC" },
      scope: { kind: "organization", value: effectiveScope.organizationId, label: scopeLabel },
      organizationScope: effectiveScope,
      detailLevel: params.detailLevel,
      modules: params.modules,
      provenance: {
        type: "organization",
        source: "organization_report_action_ids",
        resolvedAt: generatedAt,
        actionCount: rows.length,
      },
      methodology: { proxyVersion: "not_used", qualityRulesVersion: "organization-report-projection-v1" },
      filters,
      dataAvailability: {
        isTruncated: false,
        sourceHealth: { partial: false, failedSources: [], availableSources: ["actions"], warnings: [] },
        communityEventsAvailability: "unavailable",
      },
    }),
    data: {
      title: `Bilan RSE privé — ${scopeLabel}`,
      generatedAt,
      periodRange: { from: effectiveScope.from, to: effectiveScope.to, timeZone: "UTC" as const },
      summary: [
        `${rows.length} collectes admissibles; les participations sont cumulées et ne sont pas des personnes uniques.`,
        `Masse calculée distincte : ${unknown}; aucune formule indépendante n'est actuellement démontrée.`,
        `Durées d'action : ${summary.actionDurationMinutes.value === null ? unknown : `${number.format(summary.actionDurationMinutes.value)} minutes`} sur ${summary.actionDurationMinutes.known}/${summary.actionDurationMinutes.total}; les heures individuelles restent inconnues.`,
      ],
      stats,
      chapters: [
        ...(engagements ? [engagements] : []),
        { id: "organization-coverage", title: "Couverture et provenance", lines: [
          `Masse déclarée : ${summary.massDeclaredKg.known}/${summary.massDeclaredKg.total}; sources ${Object.keys(summary.provenance.massDeclaredKg.counts).join(", ") || unknown}.`,
          `Mégots : ${summary.butts.known}/${summary.butts.total}; provenance de projection canonique.`,
          `Participations : ${summary.participationsCumulative.known}/${summary.participationsCumulative.total}; observations cumulées, sans déduplication de personnes.`,
          `Ramasseurs : ${summary.collectors.known}/${summary.collectors.total}; seules les valeurs avec provenance sont retenues.`,
          `Typologies de déchets renseignées : ${summary.wasteCategories.known}/${summary.wasteCategories.total}.`,
          `La destination finale des déchets n'est pas fournie par la source.`,
        ] },
      ],
      rows: rowsForPdf,
      columns: [
        { key: "date", label: "Date" }, { key: "massDeclaredKg", label: "Masse déclarée (kg)" },
        { key: "cigaretteButts", label: "Mégots" }, { key: "participations", label: "Participations" },
        { key: "actionDurationMinutes", label: "Durée de l'action (min)" }, { key: "collectorsReported", label: "Ramasseurs" },
        { key: "wasteCategories", label: "Typologies" }, { key: "placeType", label: "Type de lieu" },
      ],
    },
  };

  return {
    payload,
    scopeKind: "organization",
    scopeValue: effectiveScope.organizationId,
    scopeLabel,
    detailLevel: params.detailLevel,
    modules: params.modules,
  };
}
