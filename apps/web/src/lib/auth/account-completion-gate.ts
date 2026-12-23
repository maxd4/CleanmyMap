import type { AccountSetupRequirement } from "@/lib/domain/auth/account-setup-requirement";
import { getCurrentUserAccountSetupRequirement } from "@/lib/auth/account-setup";
import { getCurrentUserLocationPreferences } from "@/lib/auth/user-location";
import { getCurrentUserIdentity, getCurrentUserRoleLabel } from "@/lib/authz";
import { getUserOptionalConsentEligibility } from "@/lib/minor-consent-server";
import { toProfile } from "@/lib/profiles";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import type { AccountCompletionGateState } from "@/lib/domain/auth/account-completion-contract";
export type { AccountCompletionGateState } from "@/lib/domain/auth/account-completion-contract";

const NO_SETUP_REQUIRED: AccountSetupRequirement = {
  requiresSetup: false,
  setupCompleted: true,
  createdAt: null,
  setupVersion: null,
  reason: null,
};

export async function loadAccountCompletionGateState(
  session?: Pick<
    Awaited<ReturnType<typeof getSafeAuthSession>>,
    "userId" | "clerkReachable"
  >,
): Promise<AccountCompletionGateState | null> {
  const resolvedSession = session ?? (await getSafeAuthSession());
  if (!resolvedSession.userId) {
    return null;
  }

  const identity = resolvedSession.clerkReachable
    ? await getCurrentUserIdentity({ userId: resolvedSession.userId }).catch(() => null)
    : null;
  const role = identity?.role ?? (resolvedSession.clerkReachable
    ? await getCurrentUserRoleLabel().catch(() => ("anonymous" as const))
    : ("anonymous" as const));
  const currentProfile = identity?.activeRole ?? toProfile(role);

  if (!resolvedSession.clerkReachable) {
    return {
      requirement: NO_SETUP_REQUIRED,
      role,
       currentProfile,
      clerkReachable: resolvedSession.clerkReachable,
      initialHandle: identity?.handle,
      initialDisplayNameMode: identity?.displayNameMode,
      initialArrondissement: null,
      initialLocationType: null,
      initialResidence: null,
      initialWork: null,
    };
  }

  const [requirement, locationPreferences, consentEligibility] = await Promise.all([
    getCurrentUserAccountSetupRequirement().catch(() => NO_SETUP_REQUIRED),
    getCurrentUserLocationPreferences().catch(() => ({ residence: null, work: null })),
    getUserOptionalConsentEligibility(resolvedSession.userId),
  ]);
  const existingPreference = locationPreferences.residence ?? locationPreferences.work;

  return {
    requirement,
    role,
    currentProfile,
    clerkReachable: resolvedSession.clerkReachable,
    initialHandle: identity?.handle,
    initialDisplayNameMode: identity?.displayNameMode,
    initialAgeBand: consentEligibility.ageBand,
    initialArrondissement: existingPreference?.arrondissement ?? null,
    initialLocationType: locationPreferences.residence
      ? "residence"
      : locationPreferences.work
        ? "work"
        : null,
    initialResidence: locationPreferences.residence,
    initialWork: locationPreferences.work,
  };
}
