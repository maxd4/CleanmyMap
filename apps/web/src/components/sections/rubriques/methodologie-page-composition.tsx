"use client";

import { useUser } from "@clerk/nextjs";
import { PageHeader } from "@/components/ui/page-header";
import { resolvePageFamily } from "@/lib/ui/page-families";
import { getNavigationSpacesForProfile } from "@/lib/navigation";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { resolveActiveProfileFromMetadata } from "@/lib/profiles";
import {
  ActionMapMethodologySection,
  LegacyMethodologieContent,
  type MethodologiePageClientProps,
} from "./methodologie-page-client";
import {
  MethodologyNavigationDocumentation,
  type MethodologyContentRegistry,
} from "./methodologie-page-navigation";
import { RouteMethodologySection } from "./route-methodology-section";
import { CmmButton } from "@/components/ui/cmm-button";

export function MethodologiePageClient(props: MethodologiePageClientProps) {
  const { locale } = useSitePreferences();
  const { user } = useUser();
  const currentProfile = resolveActiveProfileFromMetadata(
    user?.publicMetadata as Record<string, unknown> | undefined,
    props.currentProfile ?? "benevole",
  );
  const isFrench = locale === "fr";
  const navigationSpaces = getNavigationSpacesForProfile(
    currentProfile,
    "exhaustif",
    locale,
  );
  const contentByRouteId: MethodologyContentRegistry = {
    methodologie: (
      <LegacyMethodologieContent
        {...props}
        contentOnly
        includeMapAndRouteContent={false}
        includeReportsContent={false}
      />
    ),
    map: <ActionMapMethodologySection isFrench={isFrench} />,
    new: <RouteMethodologySection />,
    reports: (
      <LegacyMethodologieContent
        {...props}
        contentOnly
        includeMapAndRouteContent={false}
        includeTransverseContent={false}
      />
    ),
  };

  return (
    <div className="methodology-page relative w-full pb-6 pt-6">
      <div className="methodology-page__shell cmm-page-width mx-auto flex flex-col space-y-6 px-4 pt-2 sm:px-6 lg:px-8">
        <PageHeader
          family={resolvePageFamily("/methodologie")}
          title={isFrench ? "Méthodologie" : "Methodology"}
          subtitle={isFrench ? "Données, méthodes de calcul, sources et limites des rubriques CleanMyMap." : "Data, calculations, sources and limitations across CleanMyMap."}
          action={<div className="flex flex-wrap gap-2"><CmmButton href="/reports" tone="primary">{isFrench ? "Consulter les rapports" : "View reports"}</CmmButton><CmmButton href="/reports?tab=empreinte-ia" tone="secondary">{isFrench ? "Mon empreinte IA" : "My AI footprint"}</CmmButton><CmmButton href="/reports?tab=quotas" tone="secondary">{isFrench ? "Quotas des services" : "Service quotas"}</CmmButton></div>}
        />

        <MethodologyNavigationDocumentation
          spaces={navigationSpaces}
          locale={locale}
          contentByRouteId={contentByRouteId}
        />
      </div>
    </div>
  );
}
