import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AccountCompletionGate } from "@/components/account/account-completion-gate";
import { AdminAccessState } from "@/components/ui/admin-access-state";
import { getCurrentUserIdentity } from "@/lib/authz";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { loadAccountCompletionGateState } from "@/lib/auth/account-completion-gate";
import {
  isAdminLikeProfile,
  toProfile,
} from "@/lib/profiles";
import { getServerLocale } from "@/lib/server-preferences";
import { loadAdminSources, loadAdminInboxSource, loadAdminAuditSource } from "@/lib/admin/admin-dashboard-contract";
import { resolveAdminCockpitTab } from "@/lib/admin/cockpit-tabs";
import {
  parseAdminModerationParam,
} from "@/components/reports/admin-workflow/helpers";
import { AdminPageContent } from "./admin-page-content";
import { isImuOwnerIdentity } from "@/lib/auth/role-resolution";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Administration",
  description:
    "Back-office du site pour gérer les utilisateurs, la modération et les demandes.",
};

function AdminAccessScreen({ authUnavailable = false }: { authUnavailable?: boolean }) {
  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(255,249,243,0.98)_0%,_rgba(246,239,228,0.96)_48%,_rgba(238,231,219,0.98)_100%)] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-4xl items-center justify-center">
        <AdminAccessState className="w-full" authUnavailable={authUnavailable} />
      </div>
    </div>
  );
}

type AdminPageIdentity = NonNullable<Awaited<ReturnType<typeof getCurrentUserIdentity>>>;
type AdminPageContext =
  | { authorized: false; authUnavailable: boolean }
  | {
      authorized: true;
      accountCompletion: Awaited<ReturnType<typeof loadAccountCompletionGateState>> | null;
      identity: AdminPageIdentity;
      profile: ReturnType<typeof toProfile>;
      role: AdminPageIdentity["activeRole"];
      grantedRole: AdminPageIdentity["role"];
    };

async function loadAdminPageContext(userId: string | null, clerkReachable: boolean): Promise<AdminPageContext> {
  if (!clerkReachable) return { authorized: false, authUnavailable: true };
  if (!userId) return { authorized: false, authUnavailable: false };

  let accountCompletion: Awaited<ReturnType<typeof loadAccountCompletionGateState>>;
  try {
    accountCompletion = await loadAccountCompletionGateState({ userId, clerkReachable });
  } catch (error) {
    console.error("Admin account completion state could not be loaded", { errorName: error instanceof Error ? error.name : "unknown" });
    return { authorized: false, authUnavailable: true };
  }
  let identity: AdminPageIdentity | null;
  try {
    identity = await getCurrentUserIdentity();
  } catch (error) {
    console.error("Admin identity could not be resolved", { errorName: error instanceof Error ? error.name : "unknown" });
    return { authorized: false, authUnavailable: true };
  }
  const role = identity?.activeRole ?? "benevole";
  const grantedRole = identity?.role ?? "benevole";
  const profile = toProfile(role);
  if (!isAdminLikeProfile(profile) || !identity) return { authorized: false, authUnavailable: false };
  return { authorized: true, accountCompletion, identity, profile, role, grantedRole };
}

async function loadAdminPageSources(activeTab: ReturnType<typeof resolveAdminCockpitTab>) {
  const adminSources = activeTab === "summary" ? await loadAdminSources() : null;
  const inboxSource = activeTab === "inbox" ? await loadAdminInboxSource() : null;
  const auditSource = activeTab === "audit" ? await loadAdminAuditSource() : null;
  return { adminSources, inboxSource, auditSource };
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearchParams = await searchParams;
  const moderationPreset = parseAdminModerationParam(resolvedSearchParams?.moderation);
  const { userId, clerkReachable } = await getSafeAuthSession();
  const locale = await getServerLocale();
  const context = await loadAdminPageContext(userId, clerkReachable);
  if (!context.authorized) return <AdminAccessScreen authUnavailable={context.authUnavailable} />;

  const activeTab = resolveAdminCockpitTab(resolvedSearchParams?.tab, moderationPreset, context.role === "max");
  const sources = await loadAdminPageSources(activeTab);
  let ownerQuestSelfTestPanel: ReactNode;
  if (activeTab === "advanced" && isImuOwnerIdentity(context.identity, env.CLERK_IMU_OWNER_USER_ID)) {
    const { QuestSelfTestPanel } = await import("@/components/admin/quest-selftest-panel");
    ownerQuestSelfTestPanel = <QuestSelfTestPanel displayMode="sobre" locale={locale} />;
  }

  return (
    <AccountCompletionGate state={context.accountCompletion}>
      <AdminPageContent
        adminSources={sources.adminSources}
        inboxSource={sources.inboxSource}
        auditSource={sources.auditSource}
        activeTab={activeTab}
        identity={context.identity}
        profile={context.profile}
        role={context.role}
        grantedRole={context.grantedRole}
        locale={locale}
        moderationPreset={moderationPreset}
        ownerQuestSelfTestPanel={ownerQuestSelfTestPanel}
      />
    </AccountCompletionGate>
  );
}
