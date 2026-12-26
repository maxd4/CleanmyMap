import { Suspense } from "react";
import type { Metadata } from "next";
import { DashboardNotificationsSection } from "@/components/dashboard/dashboard-notifications-section";
import { DashboardEntrance } from "@/components/dashboard/dashboard-entrance";
import { DashboardHomePanel } from "@/components/dashboard/dashboard-home-panel";
import { DashboardCollectivePanel } from "@/components/dashboard/dashboard-collective-panel";
import { DashboardEngagementPanel } from "@/components/dashboard/dashboard-engagement-panel";
import { DashboardPageTabs } from "@/components/dashboard/dashboard-page-tabs";
import { DashboardLegacyAnchor } from "@/components/dashboard/dashboard-legacy-anchor";
import { AccountCompletionGate } from "@/components/account/account-completion-gate";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { getCurrentUserIdentity } from "@/lib/authz";
import { getProfileLabel } from "@/lib/profiles";
import { getServerLocale } from "@/lib/server-preferences";
import { getTranslation } from "@/lib/i18n/server-translation";
import { loadDashboardPageData } from "@/lib/dashboard/page-data";
import { resolveDashboardTab } from "@/lib/dashboard/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { CmmPageLayout } from "@/components/ui/cmm-section";
import { resolvePageFamily } from "@/lib/ui/page-families";
import { DASHBOARD_ROUTE } from "@/lib/accueil-pilotage-routes";
import { DashboardAccountControls } from "@/components/dashboard/dashboard-account-controls";
import { DashboardAuthRequiredPreview } from "@/components/dashboard/dashboard-auth-required-preview";
import { DashboardOverviewSkeleton } from "@/components/dashboard/dashboard-overview-skeleton";
import { DashboardProfileSwitcher } from "@/components/dashboard/dashboard-profile-switcher";
import { listOrganizations } from "@/lib/organizations/service";
import { CmmButton } from "@/components/ui/cmm-button";

export const metadata: Metadata = {
  title: "Mon espace",
  description: "Retrouvez vos accès prioritaires, notifications, engagement et réglages.",
};

type DashboardPageProps = { searchParams?: Promise<{ tab?: string | string[] }> };

function DashboardSelectedPanel({
  activeTab,
  locale,
  userId,
  activeRole,
  grantedRole,
}: {
  activeTab: ReturnType<typeof resolveDashboardTab>;
  locale: "fr" | "en";
  userId: string;
  activeRole: Parameters<typeof DashboardHomePanel>[0]["profile"];
  grantedRole: Parameters<typeof DashboardAccountControls>[0]["grantedRole"];
}) {
  if (activeTab === "today") return <DashboardHomePanel profile={activeRole} locale={locale} />;
  if (activeTab === "notifications") return <DashboardNotificationsSection />;
  if (activeTab === "collective") {
    return (
      <Suspense fallback={<DashboardOverviewSkeleton />}>
        <DashboardCollectivePanel locale={locale} profile={activeRole} />
      </Suspense>
    );
  }
  if (activeTab === "engagement") {
    return (
      <Suspense fallback={<DashboardOverviewSkeleton />}>
        <DashboardEngagementPanel userId={userId} profile={activeRole} locale={locale} />
      </Suspense>
    );
  }
  if (activeTab !== "account") return null;
  return (
    <section className="space-y-4" aria-labelledby="dashboard-account-title">
      <h2 id="dashboard-account-title" className="text-xl font-bold cmm-text-primary">
        {locale === "fr" ? "Gestion du compte" : "Account management"}
      </h2>
      <DashboardAccountControls locale={locale} grantedRole={grantedRole} />
      <DashboardProfileSwitcher locale={locale} activeRole={activeRole} grantedRole={grantedRole} />
    </section>
  );
}

function DashboardHeader({
  roleLabel,
  locale,
  hasOrganizationAccess,
}: {
  roleLabel: string;
  locale: "fr" | "en";
  hasOrganizationAccess: boolean;
}) {
  return (
    <PageHeader
      family={resolvePageFamily(DASHBOARD_ROUTE)}
      title={getTranslation("dashboard", locale).t("title_v1")}
      subtitle={locale === "fr" ? "Vos actions, votre engagement et votre compte" : "Your actions, engagement and account"}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold cmm-text-secondary">
            {locale === "fr" ? "Rôle actif : " : "Active role: "}{roleLabel}
          </span>
          {hasOrganizationAccess ? (
            <CmmButton href="/sponsor-portal?tab=organization" tone="secondary">
              {locale === "fr" ? "Espace entreprise" : "Organization workspace"}
            </CmmButton>
          ) : null}
        </div>
      }
    />
  );
}

function resolveDashboardRoles(
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>> | null,
  profile: Awaited<ReturnType<typeof loadDashboardPageData>>["profile"],
  locale: "fr" | "en",
) {
  const grantedRole = identity?.role ?? profile;
  const activeRole = identity?.activeRole ?? profile;
  return { grantedRole, activeRole, roleLabel: getProfileLabel(activeRole, locale) };
}

export default async function DashboardPage({ searchParams }: DashboardPageProps = {}) {
  const [{ userId, clerkReachable }, locale, params] = await Promise.all([
    getSafeAuthSession(), getServerLocale(), searchParams ?? Promise.resolve({} as { tab?: string | string[] }),
  ]);
  if (!userId) return <DashboardAuthRequiredPreview />;

  const { accountCompletion, displayMode, profile } = await loadDashboardPageData({ userId, clerkReachable });
  const identity = await getCurrentUserIdentity({ userId }).catch(() => null);
  const hasOrganizationAccess = (await listOrganizations(userId).catch(() => [])).length > 0;
  const { grantedRole, activeRole, roleLabel } = resolveDashboardRoles(identity, profile, locale);
  const activeTab = resolveDashboardTab(params.tab);
  return (
    <AccountCompletionGate state={accountCompletion}>
      <main className="relative min-h-screen" data-display-mode={displayMode}>
        <DashboardEntrance className="relative z-10">
          <CmmPageLayout>
            <DashboardHeader roleLabel={roleLabel} locale={locale} hasOrganizationAccess={hasOrganizationAccess} />
            <DashboardPageTabs activeTab={activeTab} locale={locale} />
            <DashboardLegacyAnchor activeTab={activeTab} />
            <DashboardSelectedPanel
              activeTab={activeTab}
              locale={locale}
              userId={userId}
              activeRole={activeRole}
              grantedRole={grantedRole}
            />
          </CmmPageLayout>
        </DashboardEntrance>
      </main>
    </AccountCompletionGate>
  );
}
