import { toFrOptionalNumber } from "@/lib/reports/report-model/formatters";
import type { ReportModel } from "@/lib/reports/report-model/types";
import { formatScorePercent } from "@/lib/formatters/score";
import {
  buildReportDataAvailabilityNotices,
  type ReportDataAvailability,
} from "@/lib/reports/data-availability";
import {
  buildConciseChapter,
  buildExhaustiveSupplementalChapters,
} from "@/lib/reports/report-detail-level";
import type { ReportGenerationPeriodSelection } from "@/lib/reports/generation-period";

export const DETAIL_LEVEL_OPTIONS = [
  {
    id: "concis",
    label: "Concis",
    description: "Résultats principaux, périmètre et limites essentielles.",
  },
  {
    id: "default",
    label: "Par défaut",
    description: "Composition de référence avec méthode, résultats et détails disponibles.",
  },
  {
    id: "exhaustif",
    label: "Exhaustif",
    description: "Sources, limites et données complémentaires disponibles dans les modules activés.",
  },
] as const;

export type DetailLevelId = (typeof DETAIL_LEVEL_OPTIONS)[number]["id"];
export type PeriodId =
  | "thirty_days"
  | "three_months"
  | "six_months"
  | "twelve_months"
  | "current_year"
  | "full_history"
  | "calendar_week_v2"
  | "calendar_month_v2"
  | "first_half_year_v2"
  | "calendar_year_v2"
  | "all_time_v2"
  | "custom_range"
  | "custom_range_v2";
export type SelectedPeriodId = PeriodId;

export const DEFAULT_REPORT_GENERATION_PERIOD: SelectedPeriodId = "first_half_year_v2";
export const DEFAULT_REPORT_DETAIL_LEVEL: DetailLevelId = "default";

export type ReportModuleId =
  | "dataAndCartography"
  | "transparencyAndMethods"
  | "rawData"
  | "detailedFiles";

export type ModuleState = {
  dataAndCartography: boolean;
  transparencyAndMethods: boolean;
  rawData: boolean;
  detailedFiles: boolean;
};

export const DEFAULT_REPORT_MODULES: ModuleState = {
  dataAndCartography: true,
  transparencyAndMethods: true,
  rawData: false,
  detailedFiles: true,
};

export const REPORT_MODULE_DEFINITIONS = [
  {
    id: "dataAndCartography",
    label: "Données & cartographie",
    description: "Carte, zones traitées et mesures géographiques.",
    chapterIds: ["cartographie-impact", "contexte-local"],
  },
  {
    id: "transparencyAndMethods",
    label: "Transparence & méthodes",
    description: "Impacts/proxies, qualité, hypothèses et limites.",
    chapterIds: [
      "indicateurs-environnementaux",
      "methodologie-fiabilite",
      "gouvernance-transparence",
    ],
  },
  {
    id: "rawData",
    label: "Données brutes",
    description: "Listes détaillées et données brutes disponibles.",
    chapterIds: ["communaute-mobilisation", "calendrier-previsionnel"],
  },
  {
    id: "detailedFiles",
    label: "Fichiers détaillés",
    description: "Annexes, glossaire et pièces techniques.",
    chapterIds: ["glossaire-simplifie", "annexes"],
  },
] as const satisfies ReadonlyArray<{
  id: ReportModuleId;
  label: string;
  description: string;
  chapterIds: readonly string[];
}>;

export const REQUIRED_CORE_CHAPTER_IDS = [
  "synthese-executive",
  "resultats-terrain",
  "perimetre-rapport",
] as const;

const ALWAYS_INCLUDED_CHAPTER_IDS = [...REQUIRED_CORE_CHAPTER_IDS] as const;

const REPORT_CHAPTER_ORDER = [
  "synthese-executive",
  "resultats-terrain",
  "perimetre-rapport",
  "indicateurs-environnementaux",
  "cartographie-impact",
  "contexte-local",
  "gouvernance-transparence",
  "methodologie-fiabilite",
  "sources-et-limites",
  "communaute-mobilisation",
  "details-spatiaux",
  "tendance-mensuelle-detaillee",
  "actions-mises-en-avant",
  "calendrier-previsionnel",
  "glossaire-simplifie",
  "annexes",
] as const;

function getEnabledReportModules(modules: ModuleState) {
  return REPORT_MODULE_DEFINITIONS.filter((definition) => modules[definition.id]);
}

function getVisibleReportChapterIds(modules: ModuleState): Set<string> {
  const chapterIds = new Set<string>(ALWAYS_INCLUDED_CHAPTER_IDS);
  for (const definition of getEnabledReportModules(modules)) {
    for (const chapterId of definition.chapterIds) {
      chapterIds.add(chapterId);
    }
  }
  return chapterIds;
}

export function buildModuleSelectionLabel(modules: ModuleState): string {
  const labels = getEnabledReportModules(modules).map((module) => module.label);
  return labels.length > 0 ? labels.join(", ") : "aucun module optionnel";
}

export function periodLabel(period: PeriodId): string {
  switch (period) {
    case "thirty_days":
      return "30 jours";
    case "three_months":
      return "3 mois";
    case "six_months":
      return "Du 1er janvier au 30 juin";
    case "twelve_months":
      return "12 mois";
    case "current_year":
      return "Année en cours";
    case "full_history":
      return "Historique complet";
    case "custom_range":
    case "custom_range_v2":
      return "Intervalle personnalisé";
    case "calendar_week_v2":
      return "Semaine civile courante";
    case "calendar_month_v2":
      return "Mois civil courant";
    case "first_half_year_v2":
      return "Du 1er janvier au 30 juin";
    case "calendar_year_v2":
      return "Année civile courante";
    case "all_time_v2":
      return "Tout temps";
  }
}

export function reportPeriodLabel(
  period: PeriodId,
  _isTruncated = false,
  periodRange?: Pick<Extract<ReportGenerationPeriodSelection, { id: "custom_range" | "custom_range_v2" }>, "from" | "to">,
): string {
  void _isTruncated;
  if ((period === "custom_range" || period === "custom_range_v2") && periodRange) {
    return `${periodLabel(period)} (${periodRange.from} → ${periodRange.to})`;
  }
  return periodLabel(period);
}

export function detailLevelLabel(id: DetailLevelId): string {
  return DETAIL_LEVEL_OPTIONS.find((entry) => entry.id === id)?.label ?? "";
}

export function detailLevelDescription(id: DetailLevelId): string {
  return DETAIL_LEVEL_OPTIONS.find((entry) => entry.id === id)?.description ?? "";
}

function detailLevelShortLabel(id: DetailLevelId): string {
  return detailLevelLabel(id);
}

export function buildReportTitle(scopeLabel: string, detailLevel: DetailLevelId): string {
  return `Rapport d'impact - ${scopeLabel} - ${detailLevelShortLabel(detailLevel)}`;
}

type ReportsWebDocumentModelLike = {
  report: ReportModel;
  wasteProfile: {
    dominantLabel: string;
    coveragePercent: number;
    categories: Array<{
      key: string;
      label: string;
      kg: number;
      actions: number;
    }>;
  };
  accountScopeCoverage: {
    coveragePercent: number;
  };
  exportRows: Array<Record<string, string | number | null>>;
  dataAvailability?: ReportDataAvailability;
  accessibilitySummary?: {
    actionCount: number;
    informationDeclared: number;
    conditionsReported: number;
    obstaclesIdentified: number;
    toConfirm: number;
    notEvaluated: number;
    declaredPlanMeasures: number;
    observedMeasures: number;
    observedByOrganizer: number;
    observedByParticipantFeedback: number;
  };
};

export type ReportPdfDataOptions = {
  reportTitle: string;
  scopeLabel: string;
  period: PeriodId;
  detailLevel: DetailLevelId;
  modules: ModuleState;
  model: ReportsWebDocumentModelLike;
  surfaceProxy: number | null;
  generatedAt?: string;
  periodRange?: {
    from: string;
    to: string;
    timeZone: string;
  };
  provenance?: {
    type: "single_action";
    actionId: string;
    source: "public.actions";
    resolvedAt: string;
  };
};

function knownOrUnknown(value: number, known: boolean): string | number {
  return known ? value : "n/a";
}

export function buildPdfData(params: ReportPdfDataOptions) {
  const {
    model,
    detailLevel,
    modules,
    period,
    reportTitle,
    scopeLabel,
    surfaceProxy,
    periodRange,
  } = params;
  const report = model.report;
  const dataAvailabilityNotices = buildReportDataAvailabilityNotices(
    model.dataAvailability ?? {},
  );
  const executive = report.executive;
  const wasteKnown = report.totals.knownWasteActions === undefined
    ? true
    : report.totals.knownWasteActions > 0;
  const buttsKnown = report.totals.buttsKnownActions === undefined
    ? true
    : report.totals.buttsKnownActions > 0;
  const volunteersKnown = (report.totals.volunteersKnownActions ?? 0) > 0;
  const communityEventsUnavailable = model.dataAvailability?.communityEventsAvailability === "unavailable" ||
    model.dataAvailability?.communityEventsAvailability === "partial";
  const totalEvents = communityEventsUnavailable
    ? "n/a"
    : report.community.totalEvents;
  const participationRate = communityEventsUnavailable
    ? "n/a"
    : `${report.community.participationRate.toFixed(1)}%`;

  const allChapters = [
    {
      id: "synthese-executive",
      title: "Synthèse exécutive",
      subtitle: "Vue d’ensemble du rapport",
      lines: [
        ...dataAvailabilityNotices,
        executive.summary,
        `Lecture: ${executive.readinessLabel}.`,
        `Période: ${reportPeriodLabel(period, model.dataAvailability?.isTruncated, periodRange)} · ${detailLevelLabel(detailLevel)}.`,
        ...(periodRange ? [`Bornes civiles: ${periodRange.from} → ${periodRange.to} (${periodRange.timeZone}).`] : []),
      ],
      stats: [
        { label: "Actions validées", value: report.totals.actions },
        { label: "Volume collecte", value: knownOrUnknown(report.totals.kg, wasteKnown) === "n/a" ? "n/a" : `${report.totals.kg.toFixed(1)} kg` },
        { label: "Crédibilité data", value: formatScorePercent(executive.readinessScore, 1) },
        { label: "Géolocalisation", value: `${report.map.geoCoverage.toFixed(1)}%` },
      ],
    },
    {
      id: "perimetre-rapport",
      title: "Périmètre du rapport",
      subtitle: "Période analysée, territoire couvert et sources des données",
      lines: [
        `Période analysée: ${reportPeriodLabel(period, model.dataAvailability?.isTruncated, periodRange)}.`,
        ...(params.provenance?.type === "single_action"
          ? [
              `Action canonique: ${params.provenance.actionId}.`,
              `Titre de l'action: ${scopeLabel}.`,
            ]
          : [`Territoire couvert: ${scopeLabel}.`]),
        `Organisation ou collectif concerné: ${scopeLabel === "Global" ? "Collectif CleanMyMap" : scopeLabel}.`,
        `Sources des données: ${Object.keys(report.impactMethodology.sources ?? {}).join(", ")}.`,
      ],
    },
    {
      id: "resultats-terrain",
      title: "Résultats terrain",
      subtitle: "Actions, déchets, bénévoles et zones traitées",
      lines: [
        `Zones traitées: ${report.areas.length}.`,
        `Couverture GPS: ${report.map.geoCoverage.toFixed(1)}% · traces exploitables: ${report.map.traceCoverage.toFixed(1)}%.`,
      ],
      stats: [
        { label: "Actions recensées", value: report.totals.actions },
        { label: "Déchets collectés", value: wasteKnown ? `${report.totals.kg.toFixed(1)} kg` : "n/a" },
        { label: "Déchets signalés", value: report.terrain.spotCount },
        { label: "Participation bénévole", value: volunteersKnown ? report.totals.volunteers : "n/a" },
      ],
    },
    {
      id: "cartographie-impact",
      title: "Cartographie d’impact",
      subtitle: "Lecture spatiale et évolution des signalements",
      lines: [
        `Couverture GPS: ${report.map.geoCoverage.toFixed(1)}%.`,
        `Taux de traces: ${report.map.traceCoverage.toFixed(1)}%.`,
        `Évolution: ${report.trendPercent >= 0 ? "+" : ""}${report.trendPercent.toFixed(1)}%.`,
      ],
      stats: [
        { label: "Zones couvertes", value: report.areas.length },
        { label: "Signalements", value: report.terrain.spotCount },
        { label: "Points cartographiés", value: report.map.points },
      ],
      rows: report.areas.slice(0, 6).map((row) => ({
        Zone: row.area,
        Actions: row.actions,
        Kg: wasteKnown ? row.kg.toFixed(1) : "n/a",
        Recurrence: row.recurrence,
        Score: row.score.toFixed(1),
      })),
      columns: [
        { key: "Zone", label: "Zone" },
        { key: "Actions", label: "Actions" },
        { key: "Kg", label: "Kg" },
        { key: "Recurrence", label: "Récurrence" },
        { key: "Score", label: "Score" },
      ],
    },
    {
      id: "indicateurs-environnementaux",
      title: "Impacts et proxys qualifiés",
      subtitle: "Valeurs calculées, proxys et unités disponibles",
      stats: [
        { label: "Masse d’impact (calculée)", value: wasteKnown ? `${report.totals.kg.toFixed(1)} kg` : "n/a" },
        { label: "Émissions évitées (proxy)", value: wasteKnown ? `${report.climate.co2AvoidedKg.toFixed(1)} kg` : "n/a" },
        { label: "Eau estimée (proxy)", value: buttsKnown ? `${report.climate.waterProtectedLiters.toFixed(0)} L` : "n/a" },
        { label: "Économie de voirie (proxy)", value: wasteKnown && report.climate.streetCleaningSavings
          ? `${report.climate.streetCleaningSavings.lowerBoundEuros.toFixed(0)}–${report.climate.streetCleaningSavings.upperBoundEuros.toFixed(0)} €`
          : "n/a" },
        { label: "Indice de pollution", value: formatScorePercent(report.impactMethodology.pollutionScoreAverage, 1) },
      ],
      lines: [
        `Surface d’action (proxy): ${surfaceProxy === null ? "n/a" : `${surfaceProxy.toFixed(1)} m²`}.`,
        `Indice de tri propre: ${formatScorePercent(report.recycling.triIndex, 1)}.`,
        "Les valeurs CO2e, eau, voirie et surface sont des proxys ; elles ne constituent pas des mesures physiques directes.",
      ],
    },
    {
      id: "contexte-local",
      title: "Analyse du contexte local",
      subtitle: "Typologie des déchets et contraintes du territoire",
      lines: [
        `Typologie dominante: ${model.wasteProfile.dominantLabel}.`,
        `Couverture des déchets typés: ${model.wasteProfile.coveragePercent.toFixed(1)}%.`,
      ],
      rows: model.wasteProfile.categories.map((category) => ({
        Déchet: category.label,
        Kg: category.kg.toFixed(1),
        Actions: category.actions,
      })),
      columns: [
        { key: "Déchet", label: "Déchet" },
        { key: "Kg", label: "Kg" },
        { key: "Actions", label: "Actions concernées" },
      ],
    },
    {
      id: "communaute-mobilisation",
      title: "Communauté et mobilisation",
      subtitle: "Bénévoles, partenaires et contribution citoyenne",
      stats: [
        { label: "Événements", value: totalEvents },
        { label: "RSVP « oui » parmi les réponses", value: participationRate },
        { label: "Bénévoles", value: volunteersKnown ? report.totals.volunteers : "n/a" },
      ],
      lines: [
        `La valeur RSVP décrit des réponses déclarées et ne constitue pas un taux de présence constatée.`,
        ...(model.accessibilitySummary ? [
          `Accueil et accessibilité déclarés : ${model.accessibilitySummary.informationDeclared}/${model.accessibilitySummary.actionCount} action(s) avec information; ${model.accessibilitySummary.conditionsReported} conditions renseignées, ${model.accessibilitySummary.obstaclesIdentified} avec obstacles identifiés, ${model.accessibilitySummary.toConfirm} à confirmer et ${model.accessibilitySummary.notEvaluated} non évaluées.`,
          `Mesures d’inclusion : DECLARED ${model.accessibilitySummary.declaredPlanMeasures} mesure(s) prévues; OBSERVED ${model.accessibilitySummary.observedMeasures} attestation(s) documentée(s) (${model.accessibilitySummary.observedByOrganizer} observation(s) organisateur, ${model.accessibilitySummary.observedByParticipantFeedback} retour(s) participant). Les attestations ne certifient ni accessibilité ni présence.`,
          "Les mesures effectivement réalisées ne sont pas établies par cette projection; aucune certification ni preuve de présence n'en est déduite.",
        ] : []),
      ],
    },
    {
      id: "methodologie-fiabilite",
      title: "Méthodologie et fiabilité",
      subtitle: "Mode de calcul, qualité et limites",
      lines: [
        `Version proxy: ${report.impactMethodology.proxyVersion}.`,
        `Règles qualité: ${report.impactMethodology.qualityRulesVersion}.`,
        `Complétude: ${report.quality.completenessScore.toFixed(1)}%. Cohérence: ${report.quality.coherenceScore.toFixed(1)}%.`,
        `Sources de référence: ${Object.keys(report.impactMethodology.sources ?? {}).join(", ") || "n/a"}.`,
        "Les valeurs absentes restent n/a ; les proxys ne remplacent pas une mesure instrumentale.",
      ],
      rows: report.impactMethodology.formulas.map((formula) => ({
        Formule: formula.label,
        Lecture: formula.formula,
        Interprétation: formula.interpretation,
      })),
      columns: [
        { key: "Formule", label: "Formule" },
        { key: "Lecture", label: "Lecture" },
        { key: "Interprétation", label: "Interprétation" },
      ],
    },
    {
      id: "gouvernance-transparence",
      title: "Qualité, couverture et transparence",
      subtitle: "Validation, modération et traçabilité",
      lines: [
        `Couverture compte: ${model.accountScopeCoverage.coveragePercent.toFixed(1)}%.`,
        `Modération: ${report.moderation.approved} approuvés / ${report.moderation.rejected === null ? "indisponible" : `${report.moderation.rejected} rejetés`}.`,
        `Délai moyen: ${toFrOptionalNumber(report.moderation.delayDays)} jours.`,
      ],
    },
    {
      id: "calendrier-previsionnel",
      title: "Calendrier prévisionnel",
      subtitle: "Prochaines actions et échéances recommandées",
      rows: report.calendar.map(([sprint, periode, objectif, responsable]) => ({
        Sprint: sprint,
        Période: periode,
        Objectif: objectif,
        Responsable: responsable,
      })),
      columns: [
        { key: "Sprint", label: "Sprint" },
        { key: "Période", label: "Période" },
        { key: "Objectif", label: "Objectif" },
        { key: "Responsable", label: "Responsable" },
      ],
    },
    {
      id: "glossaire-simplifie",
      title: "Glossaire simplifié",
      subtitle: "Définitions clés et méthodes de calcul",
      rows: [
        ["Action", "Intervention de nettoyage effectuée sur le terrain et enregistrée dans la plateforme."],
        ["KPI", "Indicateur chiffré utilisé pour suivre l'évolution des résultats."],
        ["Geocouverture", "Part des actions avec coordonnées valides et exploitables sur carte."],
        ["Proxy d'impact", "Estimation utile pour décider, sans remplacer une mesure instrumentale."],
      ].map(([terme, definition]) => ({
        Terme: terme,
        Définition: definition,
      })),
      columns: [
        { key: "Terme", label: "Terme" },
        { key: "Définition", label: "Définition" },
      ],
    },
    {
      id: "annexes",
      title: "Annexes",
      subtitle: "Données détaillées et exports techniques",
      rows: report.areas.slice(0, 8).map((row) => ({
        Zone: row.area,
        Actions: row.actions,
        Kg: wasteKnown ? row.kg.toFixed(1) : "n/a",
        Score: row.score.toFixed(1),
      })),
      columns: [
        { key: "Zone", label: "Zone" },
        { key: "Actions", label: "Actions" },
        { key: "Kg", label: "Kg" },
        { key: "Score", label: "Score" },
      ],
    },
  ];
  const supplementalChapters = detailLevel === "exhaustif"
    ? buildExhaustiveSupplementalChapters({
        report,
        modules,
      })
    : [];
  const relevantSupplementalChapters = supplementalChapters.filter((chapter) =>
    !["details-spatiaux", "tendance-mensuelle-detaillee", "actions-mises-en-avant"].includes(chapter.id ?? "") ||
    Boolean(chapter.rows?.length),
  );
  const visibleChapterIds = new Set([
    ...getVisibleReportChapterIds(modules),
    ...relevantSupplementalChapters.map((chapter) => chapter.id).filter((id): id is string => Boolean(id)),
  ]);
  const chaptersForDetail = detailLevel === "concis"
    ? allChapters.map(buildConciseChapter)
    : [...allChapters, ...relevantSupplementalChapters];
  const chapterOrder = new Map<string, number>(REPORT_CHAPTER_ORDER.map((id, index) => [id, index]));
  const chapters = chaptersForDetail
    .sort((left, right) => (chapterOrder.get(left.id ?? "") ?? Number.MAX_SAFE_INTEGER) - (chapterOrder.get(right.id ?? "") ?? Number.MAX_SAFE_INTEGER))
    .map((chapter) => ({
      id: chapter.id ?? "",
      title: chapter.title,
      subtitle: chapter.subtitle,
      lines: chapter.lines,
      stats: "stats" in chapter ? chapter.stats : undefined,
      rows: "rows" in chapter ? chapter.rows : undefined,
      columns: "columns" in chapter ? chapter.columns : undefined,
      locked: false,
      requiredDetailLevelLabel: undefined,
    }))
    .filter((chapter) => visibleChapterIds.has(chapter.id))
    .filter((chapter) => {
      if (chapter.id !== "annexes" && chapter.id !== "calendrier-previsionnel") return true;
      return Boolean(allChapters.find((candidate) => candidate.id === chapter.id)?.rows?.length);
    });

  return {
    title: reportTitle,
    summary: [
      `Périmètre: ${scopeLabel}`,
      `Niveau de détail: ${detailLevelLabel(detailLevel)}.`,
      `Chapitres cœur inclus: Synthèse exécutive, Résultats terrain, Périmètre du rapport.`,
      `Modules optionnels inclus: ${buildModuleSelectionLabel(modules)}.`,
      `Actions consolidées: ${report.totals.actions}`,
      ...(detailLevel === "concis"
        ? ["Les indicateurs prioritaires sont conservés ; les détails tabulaires sont omis."]
        : detailLevel === "exhaustif"
          ? ["Les sources, limites et données complémentaires disponibles sont détaillées dans les modules activés."]
          : []),
      ...(modules.transparencyAndMethods
        ? [`Qualité de données: ${report.quality.completenessScore.toFixed(0)}% de complétude, ${report.quality.coherenceScore.toFixed(0)}% de cohérence.`]
        : []),
    ],
    stats: (detailLevel === "concis" ? [
      { label: "Actions", value: report.totals.actions },
      { label: "Masse impact (calculée)", value: wasteKnown ? `${report.totals.kg.toFixed(1)} kg` : "n/a" },
      { label: "Mégots", value: buttsKnown ? report.totals.butts : "n/a" },
      { label: "Bénévoles", value: volunteersKnown ? report.totals.volunteers : "n/a" },
    ] : [
      { label: "Actions", value: report.totals.actions },
      { label: "Masse impact (calculée)", value: wasteKnown ? `${report.totals.kg.toFixed(1)} kg` : "n/a" },
      { label: "Mégots", value: buttsKnown ? report.totals.butts : "n/a" },
      { label: "Bénévoles", value: volunteersKnown ? report.totals.volunteers : "n/a" },
      ...(modules.dataAndCartography ? [{ label: "Couverture géographique", value: `${report.map.geoCoverage.toFixed(1)}%` }] : []),
      { label: "Événements communauté", value: totalEvents },
    ]),
    chapters,
    rows: detailLevel === "concis" ? [] : modules.rawData ? model.exportRows : [],
    columns: detailLevel === "concis" ? [] : modules.rawData
      ? [
          { key: "Date", label: "Date" },
          { key: "Lieu", label: "Lieu" },
          { key: "Compte", label: "Compte" },
          { key: "Association", label: "Association" },
          { key: "Masse_Kg", label: "Masse déclarée historique (kg)" },
          { key: "Masse_Kg_Declaree", label: "Masse déclarée (kg)" },
          { key: "Masse_Kg_Impact", label: "Masse impact (kg)" },
          { key: "Origine_Masse", label: "Origine masse" },
          { key: "Megots", label: "Mégots" },
          { key: "Bénévoles", label: "Bénévoles" },
          { key: "CO2e_Proxy_Kg", label: "CO2e proxy (kg)" },
          { key: "Eau_Proxy_L", label: "Eau proxy (L)" },
          { key: "Economie_Voirie_Proxy_EUR", label: "Économie voirie proxy (€)" },
          { key: "Durée_Min", label: "Durée (min)" },
          { key: "Type", label: "Type" },
          { key: "Source", label: "Source" },
        ]
      : [],
    generatedAt: params.generatedAt ?? report.generatedAt,
    ...(periodRange ? { periodRange } : {}),
    provenance: params.provenance,
  };
}
