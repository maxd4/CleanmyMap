import { loadPilotageOverview } from "@/lib/pilotage/overview";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { computeImpactTerrain2026StreetCleaningSavings } from "@/lib/impact/impact-terrain-2026";
import { ClerkRequiredGate } from "@/components/ui/clerk-required-gate";
import { AccountCompletionGate } from "@/components/account/account-completion-gate";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { loadAccountCompletionGateState } from "@/lib/auth/account-completion-gate";
import { getServerLocale } from "@/lib/server-preferences";
import { CmmPageLayout } from "@/components/ui/cmm-section";
import { PageHeader } from "@/components/ui/page-header";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { SystemStateRetryButton } from "@/components/ui/system-state-retry-button";
import { PublishedDecisionScope, PublishedDecisionZones, PublishedDecisionMethods } from "@/components/pilotage/published-decision-panels";
import { DecisionPageNavigation } from "@/components/pilotage/decision-page-navigation";
import { EnterpriseOrganizationWorkspace } from "@/components/pilotage/enterprise-organization-workspace";
import { EnterpriseActionLinks } from "@/components/pilotage/enterprise-action-links";
import { getCurrentUserActiveRole } from "@/lib/authz";
import { listOrganizations } from "@/lib/organizations/service";
import { resolveNewActionPageContext } from "@/app/(app)/actions/new/page-context";

const SPONSOR_WINDOW_DAYS = 730;
// Justification: Portail protege par session Clerk et lecture serveur dynamique des donnees sponsor/decideur.
export const dynamic = "force-dynamic";
type SponsorOverview = Awaited<ReturnType<typeof loadPilotageOverview>>;

function buildSponsorRoute(params?: { tab?: string | string[] }): string {
  const rawTab = Array.isArray(params?.tab) ? params.tab[0] : params?.tab;
  return rawTab ? `/sponsor-portal?tab=${encodeURIComponent(rawTab)}` : "/sponsor-portal";
}

function buildParticipationSummary(params: {
  totalActions: number;
  volunteersKnownActions: number;
  mobilizationCount: number;
  isEn: boolean;
  format: (value: number) => string;
}): { value: string; detail: string } {
  if (params.totalActions === 0) {
    return {
      value: params.isEn ? "Unavailable (no actions)" : "Indisponible (aucune action)",
      detail: params.isEn ? "No completed public actions in the window." : "Aucune action publique terminée dans la période.",
    };
  }
  if (params.volunteersKnownActions === 0) {
    return {
      value: params.isEn ? "Not reported" : "Non renseignées",
      detail: params.isEn
        ? `0/${params.totalActions} actions have reported participants.`
        : `0/${params.totalActions} actions avec effectif renseigné.`,
    };
  }
  const declaredSum = params.isEn
    ? `Declared sum (${params.volunteersKnownActions}/${params.totalActions} actions), not a count of unique people.`
    : `Somme déclarée (${params.volunteersKnownActions}/${params.totalActions} actions), pas un nombre de personnes uniques.`;
  const partialCoverage = params.isEn
    ? `Partial coverage (${params.volunteersKnownActions}/${params.totalActions} actions); declared sum, not unique people.`
    : `Couverture partielle (${params.volunteersKnownActions}/${params.totalActions} actions) ; somme déclarée, pas un nombre de personnes uniques.`;
  return {
    value: params.format(params.mobilizationCount),
    detail: params.volunteersKnownActions < params.totalActions ? partialCoverage : declaredSum,
  };
}

function SponsorMetrics({ overview, locale }: { overview: SponsorOverview; locale: "fr" | "en" }) {
  const isEn = locale === "en";
  const current = overview.comparison.current;
  const totalActions = current.approvedActions;
  const volunteersKnownActions = current.volunteersKnownActions;
  const mass = current.wasteKnownActions > 0 ? current.impactVolumeKg : null;
  const co2 = mass === null ? null : Math.round(mass * IMPACT_PROXY_CONFIG.factors.co2KgPerWasteKg);
  const savings = mass === null ? null : computeImpactTerrain2026StreetCleaningSavings({ wasteKg: mass, durationMinutes: current.totalDurationMinutes });
  const format = (n: number) => n.toLocaleString(isEn ? "en-GB" : "fr-FR", { maximumFractionDigits: 2 });
  const participations = buildParticipationSummary({
    totalActions,
    volunteersKnownActions,
    mobilizationCount: current.mobilizationCount,
    isEn,
    format,
  });
  const items = isEn
    ? [
        ["Estimated street cleaning value", savings ? `${format(savings.lowerBoundEuros)} to ${format(savings.upperBoundEuros)} €` : "Unavailable", "Methodological range, not an accounting saving."],
        ["Estimated CO₂ avoided", co2 === null ? "Unavailable" : `${format(co2)} kg`, "Proxy calculated from reported mass."],
        ["Declared participations", participations.value, participations.detail],
        ["Reported mass", mass === null ? "Not reported" : `${format(mass)} kg`, `${format(current.wasteCoverageRate)}% of actions reported.`],
      ]
    : [
        ["Valorisation de voirie estimée", savings ? `${format(savings.lowerBoundEuros)} à ${format(savings.upperBoundEuros)} €` : "Indisponible", "Fourchette méthodologique, pas une économie comptable."],
        ["CO₂ évité estimé", co2 === null ? "Indisponible" : `${format(co2)} kg`, "Proxy calculé sur la masse renseignée."],
        ["Participations déclarées", participations.value, participations.detail],
        ["Masse renseignée", mass === null ? "Non renseignée" : `${format(mass)} kg`, `${format(current.wasteCoverageRate)} % des actions renseignées.`],
      ];
  return <section aria-label={isEn ? "Impact summary" : "Bilan d'impact"} className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-4">{items.map(([label,value,detail]) => <CmmCard key={label} className="space-y-2"><h2 className="text-sm font-semibold cmm-text-primary">{label}</h2><p className="text-2xl font-bold tabular-nums break-words cmm-text-primary">{value}</p><p className="text-sm cmm-text-primary">{detail}</p></CmmCard>)}</section>;
}
type SponsorPortalSearchParams = { tab?: string | string[]; organizationId?: string | string[] };
type SponsorPortalTab = "summary" | "zones" | "methods" | "actions" | "opportunities" | "organization";
type SponsorPortalTabOption = { id: SponsorPortalTab; label: string };
type SponsorCreationContext = {
  actorNameOptions: string[];
  defaultActorName: string;
  isAuthenticated: boolean;
  userMetadata: Awaited<ReturnType<typeof resolveNewActionPageContext>>["userMetadata"];
  countryCode: Awaited<ReturnType<typeof resolveNewActionPageContext>>["countryCode"];
  territoryPreference: Awaited<ReturnType<typeof resolveNewActionPageContext>>["territoryPreference"];
  signInHref: string;
  signUpHref: string;
  localDevAuth: Awaited<ReturnType<typeof resolveNewActionPageContext>>["localDevAuth"];
  sectionsEnabled: boolean;
  initialPanel: Awaited<ReturnType<typeof resolveNewActionPageContext>>["initialPanel"];
  initialSection: Awaited<ReturnType<typeof resolveNewActionPageContext>>["initialSection"];
  initialSubsection: Awaited<ReturnType<typeof resolveNewActionPageContext>>["initialSubsection"];
  initialTab: Awaited<ReturnType<typeof resolveNewActionPageContext>>["initialTab"];
  initialSpace: Awaited<ReturnType<typeof resolveNewActionPageContext>>["initialSpace"];
  tabSearchParams: Awaited<ReturnType<typeof resolveNewActionPageContext>>["params"];
};
type SponsorPortalModel = {
  isEnterprise: boolean;
  tabs: readonly SponsorPortalTabOption[];
  tab: SponsorPortalTab;
  accountCompletion: Awaited<ReturnType<typeof loadAccountCompletionGateState>> | null;
  overview: SponsorOverview | null;
  actionsUnavailable: boolean;
  actionCreationContext: SponsorCreationContext | null;
};

function buildSponsorPortalTabs(isEn: boolean, isEnterprise: boolean, hasOrganizationAccess: boolean): readonly SponsorPortalTabOption[] {
  return [
    { id: "summary", label: isEn ? "Impact summary" : "Bilan d'impact" },
    { id: "zones", label: isEn ? "Observed zones" : "Zones observées" },
    { id: "methods", label: isEn ? "Methods and reports" : "Méthodes et rapports" },
    ...(isEnterprise ? [
      { id: "actions" as const, label: isEn ? "Organize" : "Organiser" },
      { id: "opportunities" as const, label: isEn ? "Opportunities" : "Opportunités" },
    ] : []),
    ...(hasOrganizationAccess ? [{ id: "organization" as const, label: isEn ? "My organization" : "Mon organisation" }] : []),
  ];
}

function resolveSponsorPortalTab(params: SponsorPortalSearchParams | undefined, tabs: readonly SponsorPortalTabOption[]): SponsorPortalTab {
  const requestedTab = Array.isArray(params?.tab) ? params.tab[0] : params?.tab;
  return tabs.find((item) => item.id === requestedTab)?.id ?? "summary";
}

async function loadSponsorActionCreationContext(tab: SponsorPortalTab): Promise<SponsorCreationContext | null> {
  if (tab !== "organization") return null;
  const creation = await resolveNewActionPageContext(Promise.resolve({ tab: "before" }));
  return {
    actorNameOptions: creation.actorNameOptions,
    defaultActorName: creation.defaultActorName,
    isAuthenticated: creation.isAuthenticated,
    userMetadata: creation.userMetadata,
    countryCode: creation.countryCode,
    territoryPreference: creation.territoryPreference,
    signInHref: creation.signInHref,
    signUpHref: creation.signUpHref,
    localDevAuth: creation.localDevAuth,
    sectionsEnabled: creation.sectionsEnabled,
    initialPanel: creation.initialPanel,
    initialSection: creation.initialSection,
    initialSubsection: creation.initialSubsection,
    initialTab: creation.initialTab,
    initialSpace: creation.initialSpace,
    tabSearchParams: creation.params,
  };
}

async function loadSponsorPortalData(tab: SponsorPortalTab, userId: string, clerkReachable: boolean) {
  let accountCompletion: Awaited<ReturnType<typeof loadAccountCompletionGateState>> | null = null;
  try {
    accountCompletion = await loadAccountCompletionGateState({ userId, clerkReachable });
  } catch (error) {
    console.error("Sponsor portal account completion state is unavailable", {
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
  const isResourceTab = tab === "actions" || tab === "opportunities" || tab === "organization";
  let overview: SponsorOverview | null = null;
  if (!isResourceTab) {
    try {
      overview = await loadPilotageOverview({ periodDays: SPONSOR_WINDOW_DAYS, limit: 5000, publishedCompletedOnly: true });
    } catch (error) {
      console.error("Sponsor portal overview is unavailable", { errorName: error instanceof Error ? error.name : "unknown" });
    }
  }
  const actionsUnavailable = !overview || Boolean(overview.dataAvailability?.sourceHealth?.failedSources.includes("actions"));
  return { accountCompletion, overview, actionsUnavailable };
}

async function loadSponsorPortalModel(
  userId: string,
  clerkReachable: boolean,
  params: SponsorPortalSearchParams | undefined,
  locale: "fr" | "en",
): Promise<SponsorPortalModel> {
  const isEn = locale === "en";
  let hasOrganizationAccess = false;
  try {
    hasOrganizationAccess = (await listOrganizations(userId)).length > 0;
  } catch (error) {
    console.error("Sponsor portal organization access could not be resolved", { errorName: error instanceof Error ? error.name : "unknown" });
  }
  let isEnterprise = false;
  try {
    isEnterprise = (await getCurrentUserActiveRole()) === "entreprise";
  } catch (error) {
    console.error("Sponsor portal active role could not be resolved", { errorName: error instanceof Error ? error.name : "unknown" });
  }
  const tabs = buildSponsorPortalTabs(isEn, isEnterprise, hasOrganizationAccess);
  const tab = resolveSponsorPortalTab(params, tabs);
  const actionCreationContext = await loadSponsorActionCreationContext(tab);
  const data = await loadSponsorPortalData(tab, userId, clerkReachable);
  return { isEnterprise, tabs, tab, actionCreationContext, ...data };
}

function sponsorPortalHeading(tab: SponsorPortalTab, isEnterprise: boolean, isEn: boolean): { title: string; subtitle: string } {
  const title = tab === "organization" || isEnterprise
    ? isEn ? "Enterprise workspace" : "Espace entreprise"
    : isEn ? "Decision portal" : "Portail décideur";
  const subtitle = tab === "organization"
    ? isEn ? "Your organization and its authorized resources." : "Votre organisation et ses ressources autorisées."
    : isEn ? "Consolidated impact of completed public actions." : "Impact consolidé des actions publiques terminées.";
  return { title, subtitle };
}

function SponsorPortalBody({
  params,
  locale,
  model,
}: {
  params: SponsorPortalSearchParams | undefined;
  locale: "fr" | "en";
  model: SponsorPortalModel;
}) {
  const { isEnterprise, tab, overview, actionsUnavailable } = model;
  const isEn = locale === "en";
  return (
    <>
      <SponsorPortalPrimaryContent params={params} locale={locale} model={model} />
      {tab === "summary" && !actionsUnavailable && overview ? <SponsorMetrics overview={overview} locale={locale} /> : null}
      {tab === "zones" && !actionsUnavailable && overview ? (
        <PublishedDecisionZones zones={overview.zones.slice(0, 3)} locale={locale} />
      ) : null}
      {tab === "methods" ? (
        <>
          <CmmCard className="space-y-2">
            <h2 className="font-bold cmm-text-primary">{isEn ? "Valuation and emissions" : "Valorisation et émissions"}</h2>
            <p className="text-sm cmm-text-secondary">
              {isEn
                ? "Valuation combines two estimates, by mass and by duration. It is neither an accounting saving nor a certification. CO₂ is a proxy."
                : "La valorisation croise deux estimations, par masse et par durée. Elle ne constitue ni une économie comptable ni une certification. Le CO₂ est un proxy."}
            </p>
          </CmmCard>
          <PublishedDecisionMethods methods={overview?.methods ?? []} locale={locale} />
        </>
      ) : null}
      {!isEnterprise ? (
        <div className="flex flex-wrap gap-2">
          <CmmButton href="/pilotage" tone="secondary">{isEn ? "Steering" : "Pilotage"}</CmmButton>
          <CmmButton href="/sections/elus" tone="secondary">{isEn ? "Governance" : "Gouvernance"}</CmmButton>
        </div>
      ) : null}
    </>
  );
}

function SponsorPortalPrimaryContent({
  params,
  locale,
  model,
}: {
  params: SponsorPortalSearchParams | undefined;
  locale: "fr" | "en";
  model: SponsorPortalModel;
}) {
  const { tab, overview, actionsUnavailable, actionCreationContext } = model;
  const isEn = locale === "en";
  if (tab === "organization") {
    return (
      <EnterpriseOrganizationWorkspace
        locale={locale}
        actionCreationContext={actionCreationContext}
        initialOrganizationId={typeof params?.organizationId === "string" ? params.organizationId : undefined}
      />
    );
  }
  if (tab === "actions" || tab === "opportunities") return <EnterpriseActionLinks locale={locale} view={tab} />;
  if (actionsUnavailable) {
    return (
      <CmmCard className="space-y-3">
        <p role="status" className="text-sm cmm-text-secondary">
          {isEn ? "Impact data temporarily unavailable." : "Données d’impact momentanément indisponibles."}
        </p>
        <SystemStateRetryButton label={isEn ? "Retry" : "Réessayer"} />
      </CmmCard>
    );
  }
  return overview ? <PublishedDecisionScope overview={overview} locale={locale} /> : null;
}

export default async function SponsorPortalPage({ searchParams }: { searchParams?: Promise<SponsorPortalSearchParams> } = {}) {
  const { userId, clerkReachable } = await getSafeAuthSession();
  const params = await searchParams;
  if (!userId) {
    return (
      <ClerkRequiredGate
        isAuthenticated={false}
        authUnavailable={!clerkReachable}
        mode="disabled"
        signInHref={buildSignInRedirectHref(buildSponsorRoute(params))}
      >
        <div />
      </ClerkRequiredGate>
    );
  }
  const locale = await getServerLocale();
  const isEn = locale === "en";
  const model = await loadSponsorPortalModel(userId, clerkReachable, params, locale);
  const heading = sponsorPortalHeading(model.tab, model.isEnterprise, isEn);
  return (
    <AccountCompletionGate state={model.accountCompletion}>
      <CmmPageLayout>
        <PageHeader
          title={heading.title}
          subtitle={heading.subtitle}
          action={<CmmButton href="/reports" tone="primary">{isEn ? "Reports and exports" : "Rapports et exports"}</CmmButton>}
        />
        <DecisionPageNavigation route="/sponsor-portal" activeTab={model.tab} tabs={model.tabs} locale={locale} />
        <SponsorPortalBody params={params} locale={locale} model={model} />
      </CmmPageLayout>
    </AccountCompletionGate>
  );
}
