"use client";

import { HandCoins } from "lucide-react";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { SectionShell } from "@/components/sections/rubriques/shared";
import { FUNDING_CATEGORIES } from "@/lib/funding/config";
import { useFundingPublicSummary } from "./use-funding-public-summary";
import {
  FundingCampaignCard,
  FundingNeedsSection,
  FundingSupportOptions,
  FundingTermsCard,
  FundingTransparencyCard,
} from "./funding-section-cards";

type FundingSectionProps = { onParticipeUrl?: string; headingLevel?: "h1" | "h2" };

type FundingAggregate = NonNullable<ReturnType<typeof useFundingPublicSummary>["aggregate"]>;

function getFundingTotal(aggregate: FundingAggregate | null) {
  if (!aggregate) return null;
  return FUNDING_CATEGORIES.reduce((sum, category) => sum + aggregate.categories[category].netAmountCents, 0);
}

function formatFundingUpdateTime(aggregate: FundingAggregate | null, fr: boolean) {
  if (!aggregate?.updatedAt) return null;
  const locale = fr ? "fr-FR" : "en-US";
  return `${new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(aggregate.updatedAt))} UTC`;
}

export function FundingSection({ headingLevel = "h1" }: FundingSectionProps) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  const summary = useFundingPublicSummary();
  const aggregate = summary.aggregate;
  const total = getFundingTotal(aggregate);
  const formattedUpdatedAt = formatFundingUpdateTime(aggregate, fr);

  return (
    <SectionShell
      id="funding"
      title={fr ? "Soutenir CleanMyMap" : "Support CleanMyMap"}
      subtitle={fr
        ? "Aider les collectes citoyennes et maintenir un outil indépendant, accessible à tous."
        : "Support citizen cleanups and maintain an independent, accessible tool."}
      icon={HandCoins}
      headingLevel={headingLevel}
      gradient="from-transparent via-transparent to-transparent"
    >
      <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6" data-funding-page>
        <FundingCampaignCard fr={fr} />
        <FundingNeedsSection locale={locale} fr={fr} />
        <FundingTransparencyCard
          aggregate={aggregate}
          aggregateState={summary.aggregateState}
          formattedUpdatedAt={formattedUpdatedAt}
          locale={locale}
          retry={summary.retry}
          total={total}
          fr={fr}
        />
        <FundingSupportOptions fr={fr} />
        <FundingTermsCard fr={fr} />
      </div>
    </SectionShell>
  );
}
