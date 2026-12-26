import {
  normalizeActionCreationPanel,
  normalizeActionCreationSection,
  normalizeActionCreationSubsection,
  normalizeActionCreationSpace,
  normalizeActionCreationTab,
  type ActionCreationPanelId,
  type ActionCreationSectionId,
  type ActionCreationSubsectionId,
  type ActionCreationSpace,
  type ActionCreationTab,
} from "@/lib/actions/action-creation-routes";
import { resolveActionResumePhase } from "@/lib/actions/action-resume";
import { buildSignInRedirectHref, buildSignUpRedirectHref } from "@/lib/auth/redirect-url";
import { getLocalDevAuthState } from "@/lib/auth/local-dev-auth-state.server";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { getCurrentUserIdentity } from "@/lib/authz";
import type { UserIdentity } from "@/lib/authz";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { getCurrentUserTerritoryLocationPreference } from "@/lib/auth/user-territory";
import { DEFAULT_COUNTRY_CODE, type CountryCode, type TerritoryLocationPreference } from "@/lib/user-location-preference";

export type NewActionPageSearchParams = Record<
  string,
  string | string[] | undefined
>;

type ActionUserMetadata = {
  userId: string;
  activeRole: UserIdentity["activeRole"] | undefined;
  handle: string | undefined;
  username: string | undefined;
  displayName: string;
  email: undefined;
};

export type NewActionPageContext = {
  params?: NewActionPageSearchParams;
  initialMapLocation: { latitude: number; longitude: number } | null;
  fromEventId?: string;
  actionId?: string;
  duplicateFromActionId?: string;
  initialPanel: ActionCreationPanelId;
  initialSection: ActionCreationSectionId;
  initialSubsection: ActionCreationSubsectionId | undefined;
  initialTab: ActionCreationTab;
  initialSpace: ActionCreationSpace;
  localDevAuth: Awaited<ReturnType<typeof getLocalDevAuthState>>;
  sectionsEnabled: boolean;
  isAuthenticated: boolean;
  actorNameOptions: string[];
  defaultActorName: string;
  userMetadata: ActionUserMetadata;
  countryCode: CountryCode;
  territoryPreference: TerritoryLocationPreference | null;
  signInHref: string;
  signUpHref: string;
  pageTemplateV2Enabled: boolean;
};

type ResolvedActionCreationRoute = {
  tab: ActionCreationTab;
  initialSpace: ActionCreationSpace;
  returnUrl: string;
};

type ResolvedActionIdentity = {
  isAuthenticated: boolean;
  fallbackActorName: string;
  actorNameOptions: string[];
};

type NewActionAuthContext = {
  userId: string | null;
  localDevAuth: Awaited<ReturnType<typeof getLocalDevAuthState>>;
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>;
};

async function loadNewActionAuthContext(): Promise<NewActionAuthContext> {
  const { userId } = await getSafeAuthSession();
  const localDevAuth = await getLocalDevAuthState();
  const identity = userId ? await getCurrentUserIdentity() : null;
  return { userId, localDevAuth, identity };
}

export async function resolveNewActionPageContext(
  searchParams?: Promise<NewActionPageSearchParams>,
): Promise<NewActionPageContext> {
  const params = searchParams ? await searchParams : undefined;
  const initialMapLocation = resolveInitialMapLocation(params);
  const fromEventId = resolveSingleSearchParam(params?.["fromEventId"]);
  const from = resolveSingleSearchParam(params?.["from"]);
  const actionId = resolveSingleSearchParam(params?.["actionId"]);
  const duplicateFromActionId = resolveSingleSearchParam(params?.["duplicateFrom"]);
  const panel = normalizeActionCreationPanel(params?.["panel"]);
  const section = normalizeActionCreationSection(params?.["section"], { step: params?.["step"], panel: params?.["panel"] ? panel : undefined, subsection: params?.["subsection"], from });
  const subsection = normalizeActionCreationSubsection(params?.["subsection"], { step: params?.["step"], panel });
  const requestedTab = resolveSingleSearchParam(params?.["tab"]);
  const { userId, localDevAuth, identity } = await loadNewActionAuthContext();
  const { tab, initialSpace, returnUrl } = await resolveActionCreationRoute({
    actionId,
    duplicateFromActionId,
    from,
    fromEventId,
    identity,
    initialMapLocation,
    panel,
    requestedTab,
    section,
    space: params?.["space"],
    userId,
  });
  const pageTemplateV2Enabled = isFeatureEnabled("pageTemplateV2");
  const actionCreationSectionsEnabled = isFeatureEnabled("actionCreationSections");
  const { fallbackActorName, actorNameOptions, isAuthenticated } = resolveActionIdentity({ identity, userId });
  const territoryPreference = userId
    ? await getCurrentUserTerritoryLocationPreference()
    : null;

  return {
    params,
    initialMapLocation,
    fromEventId,
    actionId,
    duplicateFromActionId,
    initialPanel: panel,
    initialSection: section,
    initialSubsection: subsection,
    initialTab: tab,
    initialSpace,
    localDevAuth,
    sectionsEnabled: actionCreationSectionsEnabled,
    isAuthenticated,
    actorNameOptions,
    defaultActorName: actorNameOptions[0] ?? fallbackActorName,
    userMetadata: buildActionUserMetadata({ userId, identity, fallbackActorName }),
    countryCode: territoryPreference?.country ?? DEFAULT_COUNTRY_CODE,
    territoryPreference,
    signInHref: buildSignInRedirectHref(returnUrl),
    signUpHref: buildSignUpRedirectHref(returnUrl),
    pageTemplateV2Enabled,
  };
}

export function resolveInitialMapLocation(params?: NewActionPageSearchParams): { latitude: number; longitude: number } | null {
  const singleNumber = (value: string | string[] | undefined): number | null => {
    const raw = Array.isArray(value) ? value.length === 1 ? value[0] : undefined : value;
    if (typeof raw !== "string" || !raw.trim()) return null;
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : null;
  };
  const latitude = singleNumber(params?.lat);
  const longitude = singleNumber(params?.lng);
  if (latitude === null || longitude === null || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}
async function resolveActionCreationRoute({
  actionId,
  duplicateFromActionId,
  from,
  fromEventId,
  identity,
  initialMapLocation,
  panel,
  requestedTab,
  section,
  space,
  userId,
}: {
  actionId?: string;
  duplicateFromActionId?: string;
  from?: string;
  fromEventId?: string;
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>;
  initialMapLocation: { latitude: number; longitude: number } | null;
  panel: ActionCreationPanelId;
  requestedTab?: string;
  section: ActionCreationSectionId;
  space: string | string[] | undefined;
  userId: string | null;
}): Promise<ResolvedActionCreationRoute> {
  const actionPhase = actionId && !requestedTab
    ? await resolveActionResumePhase({ actionId, userId, identity })
    : null;
  const tab = normalizeActionCreationTab(requestedTab, { actionId, from, actionPhase, panel });
  return {
    tab,
    initialSpace: normalizeActionCreationSpace(space, { actionId, tab }),
    returnUrl: buildActionReturnUrl({ fromEventId, actionId, duplicateFromActionId, from, panel, section, tab, initialMapLocation }),
  };
}

function resolveActionIdentity({
  identity,
  userId,
}: {
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>;
  userId: string | null;
}): ResolvedActionIdentity {
  const fallbackActorName = userId ?? "Visiteur";
  const actorNameOptions = Array.from(new Set(
    identity?.actorNameOptions && identity.actorNameOptions.length > 0
      ? identity.actorNameOptions
      : [fallbackActorName],
  ));
  return { isAuthenticated: Boolean(userId), fallbackActorName, actorNameOptions };
}

function resolveSingleSearchParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildActionUserMetadata({
  userId,
  identity,
  fallbackActorName,
}: {
  userId: string | null;
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>;
  fallbackActorName: string;
}): ActionUserMetadata {
  return {
    userId: userId ?? "anonymous",
    activeRole: identity?.activeRole,
    handle: identity?.handle,
    username: identity?.username ?? undefined,
    displayName: identity?.displayName ?? fallbackActorName,
    email: undefined,
  };
}

function buildActionReturnUrl({
  fromEventId,
  actionId,
  duplicateFromActionId,
  from,
  panel,
  section,
  tab,
  initialMapLocation,
}: {
  fromEventId?: string;
  actionId?: string;
  duplicateFromActionId?: string;
  from?: string;
  panel: ActionCreationPanelId;
  section: ActionCreationSectionId;
  tab: ActionCreationTab;
  initialMapLocation: { latitude: number; longitude: number } | null;
}): string {
  const returnParams = new URLSearchParams();
  if (panel !== "pre-formulaire") returnParams.set("panel", panel);
  if (section !== "definir") returnParams.set("section", section);
  if (tab !== "before") returnParams.set("tab", tab);
  if (fromEventId) returnParams.set("fromEventId", fromEventId);
  if (actionId) returnParams.set("actionId", actionId);
  if (duplicateFromActionId) returnParams.set("duplicateFrom", duplicateFromActionId);
  if (from) returnParams.set("from", from);
  if (initialMapLocation) {
    returnParams.set("lat", String(initialMapLocation.latitude));
    returnParams.set("lng", String(initialMapLocation.longitude));
  }
  const query = returnParams.toString();
  return query ? `/actions/new?${query}` : "/actions/new";
}
