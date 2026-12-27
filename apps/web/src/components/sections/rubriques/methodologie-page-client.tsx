"use client";

import { buildActionImpactMethodology } from "@/lib/actions/impact-calculators";
import { useTranslation } from "@/hooks/use-translation";
import type { AppProfile } from "@/lib/profiles";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import type {
  EnvironmentalImpactElectricityEstimate,
  EnvironmentalImpactInfrastructureServiceEstimate,
  EnvironmentalImpactPublicSnapshotPoint,
  EnvironmentalImpactWaterEstimate,
} from "@/lib/environmental-impact-estimator/types";
import type { GitHubRepositoryStats } from "@/lib/domain/github-repository-stats";
import { buildWaterEstimate } from "@/lib/environmental-impact-estimator/services/water";
import { buildElectricityEstimate } from "@/lib/environmental-impact-estimator/services/electricity";
import type { PublicLandingActionAggregation } from "@/lib/accueil/action-participant-aggregation";
import { LegacyMethodologieLayout } from "./methodologie-page-layout";
export { ActionMapMethodologySection } from "./methodologie-page-layout";

export type MethodologiePageClientProps = {
  currentProfile?: AppProfile;
  freePlanServices: EnvironmentalImpactInfrastructureServiceEstimate[];
  impactTotals: {
    monthlyKgCo2eProxy: number | null;
    annualKgCo2eProxy: number | null;
    totalKgCo2eProxy: number | null;
    generatedAt: string | null;
  };
  impactSnapshots: EnvironmentalImpactPublicSnapshotPoint[];
  impactGeneratedAt: string | null;
  impactLaunchedAt: string | null;
  githubStats: GitHubRepositoryStats | null;
  impactTerrainResults?: PublicLandingActionAggregation | null;
  impactTerrainGeneratedAt?: string | null;
  impactTerrainMethodologyVersion?: string | null;
  impactElectricity?: EnvironmentalImpactElectricityEstimate | null;
  impactWater?: EnvironmentalImpactWaterEstimate | null;
};

type LegacyMethodologieContentProps = MethodologiePageClientProps & {
  contentOnly?: boolean;
  includeMapAndRouteContent?: boolean;
  includeReportsContent?: boolean;
  includeTransverseContent?: boolean;
};

export function LegacyMethodologieContent({
  contentOnly = false,
  includeMapAndRouteContent = true,
  includeReportsContent = true,
  includeTransverseContent = true,
  freePlanServices,
  impactTotals,
  impactSnapshots,
  impactGeneratedAt,
  impactLaunchedAt,
  githubStats,
  impactTerrainResults = null,
  impactTerrainGeneratedAt = null,
  impactTerrainMethodologyVersion = null,
  impactElectricity,
  impactWater,
}: LegacyMethodologieContentProps) {
  const { locale } = useSitePreferences();
  const isFrench = locale === "fr";
  const methodology = buildActionImpactMethodology();
  const { sources, version } = methodology;
  const { t } = useTranslation("methodologie");
  const electricity = impactElectricity ?? buildElectricityEstimate({ monthlyElectricityKwh: null }, null);
  const water = impactWater ?? buildWaterEstimate({ monthlyElectricityKwh: null, monthlyDirectWaterConsumptionLiters: null, monthlyEvaporatedWaterLiters: null });

  return <LegacyMethodologieLayout
    {...{
      contentOnly,
      includeMapAndRouteContent,
      includeReportsContent,
      includeTransverseContent,
      freePlanServices,
      impactTotals,
      impactSnapshots,
      impactGeneratedAt,
      impactLaunchedAt,
      githubStats,
      impactTerrainResults,
      impactTerrainGeneratedAt,
      impactTerrainMethodologyVersion,
      isFrench,
       locale: locale as "fr" | "en",
      methodology,
      sources,
      version,
      t,
      electricity,
      water,
    }}
  />;
}
