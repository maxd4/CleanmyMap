"use client";

import { useSearchParams } from "next/navigation";
import { HandCoins } from "lucide-react";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { SectionShell } from "@/components/sections/rubriques/shared";
import { FUNDING_CATEGORIES, resolveOnParticipeFundingDestination } from "@/lib/funding/config";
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

function PaymentNotice({ status, state, fr }: { status: string | null; state: ReturnType<typeof useFundingPublicSummary>["returnState"]; fr: boolean }) {
  if (status !== "success" && status !== "cancelled") return null;
  const messages = {
    checking: fr ? "Vérification du retour de paiement en cours." : "Checking the payment return.",
    pending: fr ? "Confirmation du paiement en attente. Aucun montant n’est encore confirmé pour cette session." : "Payment confirmation pending. No amount has yet been confirmed for this session.",
    unavailable: fr ? "Retour de paiement non vérifié. La confirmation est indisponible." : "Unverified payment return. Confirmation is unavailable.",
    paid: fr ? "Contribution confirmée par CleanMyMap." : "Contribution confirmed by CleanMyMap.",
    partially_refunded: fr ? "Contribution confirmée, partiellement remboursée." : "Confirmed contribution, partially refunded.",
    refunded: fr ? "Contribution intégralement remboursée." : "Contribution fully refunded.",
  };
  return <p role="status" data-funding-return={status} className="rounded-lg border border-[var(--cmm-surface-border)] p-3 text-sm cmm-text-primary">
    {status === "cancelled" ? (fr ? "Parcours de paiement annulé. Aucun encaissement n’est confirmé par ce retour." : "Payment flow cancelled. This return confirms no payment.") : messages[state]}
  </p>;
}

export function FundingSection({ onParticipeUrl, headingLevel = "h1" }: FundingSectionProps) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  const searchParams = useSearchParams();
  const status = searchParams.get("status");
  const onParticipe = resolveOnParticipeFundingDestination(onParticipeUrl);
  const summary = useFundingPublicSummary(status, searchParams.get("session_id"));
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
        <PaymentNotice status={status} state={summary.returnState} fr={fr} />
        <FundingCampaignCard fr={fr} destination={onParticipe} />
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
