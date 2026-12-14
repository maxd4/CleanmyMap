import type { Metadata } from "next";
import { PersonalAiFootprintContent } from "@/components/reports/personal-ai-footprint-content";
import { CmmGrid, CmmGridItem } from "@/components/ui/cmm-grid";
import { PageHeader } from "@/components/ui/page-header";
import { buildPageMetadata } from "@/lib/metadata";
import { getServerLocale } from "@/lib/server-preferences";
import { resolvePageFamily } from "@/lib/ui/page-families";

export const metadata: Metadata = buildPageMetadata("/estimateur-token-ia", {
  title: "Estimateur token IA",
  description: "Estimez l’empreinte environnementale de vos usages IA à partir de vos données de consommation.",
  robots: { index: true, follow: true },
});

export default async function AiTokenEstimatorPage() {
  const locale = await getServerLocale();
  return (
    <CmmGrid contentClassName="gap-4 lg:gap-6">
      <CmmGridItem span={{ mobile: 4, tablet: 6, desktop: 12 }}>
        <PageHeader family={resolvePageFamily("/estimateur-token-ia")} title={locale === "fr" ? "Estimateur token IA" : "AI token estimator"} className="w-full" />
      </CmmGridItem>
      <CmmGridItem span={{ mobile: 4, tablet: 6, desktop: 12 }}>
        <PersonalAiFootprintContent locale={locale} />
      </CmmGridItem>
    </CmmGrid>
  );
}
