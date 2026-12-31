import type { ActionDataContract, ActionEntityType } from "../actions/data-contract";
import type { UnifiedSourceHealth } from "../actions/unified-source/types";
import type { PilotageComparisonResult } from "./metrics";
import type { OperationalPriority, ZoneComparisonRow } from "./prioritization";
import type { PilotageOverviewScope } from "./scope";
import type { EnvironmentalComparisonAssessment, EnvironmentalComparisonEvidence } from "@/lib/reports/environmental-comparability";

export type MethodDefinition = {
  id: string;
  kpi: string;
  formula: string;
  source: string;
  recalc: string;
  limits: string;
};

type DecisionSummaryKpi = {
  id: "impact" | "mobilization" | "quality";
  label: string;
  value: string;
  previousValue: string;
  deltaAbsolute: string;
  deltaPercent: string;
  interpretation: "positive" | "negative" | "neutral";
  environmentalComparison?: EnvironmentalComparisonAssessment;
  environmentalComparisonEvidence?: EnvironmentalComparisonEvidence;
};

export type DecisionSummary = {
  kpis: [DecisionSummaryKpi, DecisionSummaryKpi, DecisionSummaryKpi];
  alert: {
    severity: "critical" | "high" | "medium" | "low";
    title: string;
    detail: string;
  };
  recommendedAction: {
    href: string;
    label: string;
    reason: string;
  };
};

export type PilotageDataAvailability = {
  isTruncated: boolean;
  sourceHealth: UnifiedSourceHealth;
};

export type PilotageOverview = {
  generatedAt: string;
  periodDays: number;
  comparison: PilotageComparisonResult;
  comparisonsByWindow: Record<"30" | "90" | "365", PilotageComparisonResult>;
  priorities: OperationalPriority[];
  methods: MethodDefinition[];
  zones: ZoneComparisonRow[];
  summary: DecisionSummary;
  dataAvailability: PilotageDataAvailability;
  contracts: ActionDataContract[]; // Raw contracts for exports
};

export type LoadPilotageOverviewParams = {
  periodDays: number;
  limit?: number;
  types?: ActionEntityType[] | null;
  scope?: PilotageOverviewScope | null;
  /** Strict public completed action corpus, for published aggregate reads. */
  publishedCompletedOnly?: boolean;
};
