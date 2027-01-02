"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import {
  createTerritoryLocationSelectionFromLegacyArrondissement,
  type TerritoryLocationSelection,
} from "@/lib/user-location-preference";
import { resolveAccountDisplayName, type AppProfile, type DisplayNameMode } from "@/lib/profiles";
import type { Role } from "@/lib/domain-language";
import type { AgeBand } from "@/lib/minor-consent";
import type { AppError } from "@/lib/errors/app-errors";
import {
  getAccountSetupDeferralLabel,
  resolveAccountSetupDisplayMode,
  resolveAccountSetupProfileSelection,
  type AccountSetupStep,
} from "@/components/account/account-setup-state";
import {
  resolveAccountSetupIdentityNames,
  resolveAccountSetupNameField,
} from "@/components/account/account-setup-identity";
export type { AccountSetupStep } from "@/components/account/account-setup-state";
import {
  useAccountSetupControllerFields,
  useAccountSetupNavigation,
  useAccountSetupSubmission,
  resolveAccountSetupControllerValidation,
} from "@/components/account/account-setup-controller-hooks";

function resolveSelectedAccountSetupProfile(candidate: AppProfile, options: AppProfile[]) {
  return options.includes(candidate)
    ? candidate
    : resolveAccountSetupProfileSelection(candidate, options);
}

function buildAccountSetupPublicName({ firstName, lastName, handle, userId, mode }: {
  firstName: string;
  lastName: string;
  handle: string | null | undefined;
  userId: string | undefined;
  mode: DisplayNameMode;
}) {
  return resolveAccountDisplayName({
    firstName,
    lastName,
    username: handle,
    userId: userId ?? "compte",
    mode,
  });
}

function resolveAccountSetupIdentityFields({
  user,
  firstNameOverride,
  lastNameOverride,
  handle,
  displayNameMode,
}: {
  user: ReturnType<typeof useUser>["user"];
  firstNameOverride: string | null;
  lastNameOverride: string | null;
  handle: string | null | undefined;
  displayNameMode: DisplayNameMode;
}) {
  const providerNames = resolveAccountSetupIdentityNames({
    firstName: user?.firstName,
    lastName: user?.lastName,
    externalAccounts: user?.externalAccounts,
  });
  const firstName = resolveAccountSetupNameField(firstNameOverride, providerNames.firstName);
  const lastName = resolveAccountSetupNameField(lastNameOverride, providerNames.lastName);
  const trimmedFirstName = firstName.trim();
  const trimmedLastName = lastName.trim();
  return {
    firstName,
    lastName,
    trimmedFirstName,
    trimmedLastName,
    publicDisplayName: buildAccountSetupPublicName({
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
      handle: handle ?? undefined,
      userId: user?.id,
      mode: displayNameMode,
    }),
    publicHandle: handle?.trim() || null,
  };
}

function resolveAccountSetupControllerIdentity({ user, firstNameOverride, lastNameOverride, handle, displayNameMode, selectedProfileCandidate, profileOptions, displayMode, manualDisplayMode }: {
  user: ReturnType<typeof useUser>["user"];
  firstNameOverride: string | null;
  lastNameOverride: string | null;
  handle?: string | null;
  displayNameMode: DisplayNameMode;
  selectedProfileCandidate: AppProfile;
  profileOptions: AppProfile[];
  displayMode: ReturnType<typeof useSitePreferences>["displayMode"];
  manualDisplayMode: ReturnType<typeof useSitePreferences>["displayMode"] | null;
}) {
  return {
    ...resolveAccountSetupIdentityFields({ user, firstNameOverride, lastNameOverride, handle, displayNameMode }),
    selectedProfile: resolveSelectedAccountSetupProfile(selectedProfileCandidate, profileOptions),
    selectedDisplayMode: resolveAccountSetupDisplayMode(displayMode, manualDisplayMode),
  };
}

export type AccountSetupFormProps = {
  nextPath?: string;
  initialRole?: Role;
  initialProfile: AppProfile;
  clerkReachable: boolean;
  initialHandle?: string | null;
  initialDisplayNameMode?: DisplayNameMode | null;
  initialAgeBand?: AgeBand | null;
  initialResidence?: TerritoryLocationSelection | null;
  initialWork?: TerritoryLocationSelection | null;
  /** Legacy props remain accepted while older server callers converge. */
  initialArrondissement?: number | null;
  initialLocationType?: "residence" | "work" | null;
  submitMode?: "navigate" | "refresh";
};

function useResolvedInitialLocations(initialArrondissement: AccountSetupFormProps["initialArrondissement"], initialLocationType: AccountSetupFormProps["initialLocationType"], initialResidence: TerritoryLocationSelection | null | undefined, initialWork: TerritoryLocationSelection | null | undefined) {
  const legacySelection = useMemo(() => createTerritoryLocationSelectionFromLegacyArrondissement(initialArrondissement), [initialArrondissement]);
  return {
    resolvedInitialResidence: initialResidence !== undefined ? initialResidence : (initialLocationType !== "work" ? legacySelection : null),
    resolvedInitialWork: initialWork !== undefined ? initialWork : (initialLocationType === "work" ? legacySelection : null),
  };
}

export function useAccountSetupController({
  nextPath,
  initialProfile,
  initialHandle,
  initialRole = initialProfile,
  clerkReachable,
  initialResidence,
  initialWork,
  initialDisplayNameMode,
  initialAgeBand,
  initialArrondissement = null,
  initialLocationType = null,
  submitMode = "navigate",
}: AccountSetupFormProps) {
  const router = useRouter();
  const { user, isLoaded } = useUser();
  const { locale, displayMode, setDisplayMode } = useSitePreferences();
  const { resolvedInitialResidence, resolvedInitialWork } = useResolvedInitialLocations(initialArrondissement, initialLocationType, initialResidence, initialWork);
  const hasAuthoritativeInitialLocations = initialResidence !== undefined || initialWork !== undefined;

  const fields = useAccountSetupControllerFields({
    initialRole, initialProfile, initialAgeBand, initialDisplayNameMode,
    resolvedInitialResidence, resolvedInitialWork, hasAuthoritativeInitialLocations,
    user, isLoaded,
  });
  const {
    profileOptions, selectedProfileCandidate,
    firstNameOverride, lastNameOverride, displayNameMode,
    ageBand, manualDisplayMode, residence, work, residenceEnabled,
    workEnabled, noneSelected, savedPersistenceSteps, setSavedPersistenceSteps,
    isDirty, setIsDirty, setSubmitAttempted, completedPersistenceSteps,
    handleAgeBandChange,
    markFormDirty, touchField, shouldShowFieldError,
    handleProfileChange, handleFirstNameChange, handleLastNameChange,
    handleDisplayModeChange, handleDisplayNameModeChange, updateResidence,
    updateWork, updateResidenceEnabled, updateWorkEnabled, updateNoneSelected,
  } = fields;
  const [currentStep, setCurrentStep] = useState<AccountSetupStep>("identity");
  const [visitedSteps, setVisitedSteps] = useState<Set<AccountSetupStep>>(() => new Set(["identity"]));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const saveInFlight = useRef(false);

  const { firstName, lastName, trimmedFirstName, trimmedLastName, publicDisplayName, publicHandle, selectedProfile, selectedDisplayMode } = resolveAccountSetupControllerIdentity({
    user, firstNameOverride, lastNameOverride, handle: initialHandle, displayNameMode,
    selectedProfileCandidate, profileOptions, displayMode, manualDisplayMode,
  });

  const {
    firstNameError,
    lastNameError,
    profileError,
    activeResidence,
    activeWork,
    locationError,
    formIsValid,
  } = resolveAccountSetupControllerValidation({
    firstName,
    lastName,
    selectedProfile,
    profileOptions,
    noneSelected,
    residence,
    work,
    residenceEnabled,
    workEnabled,
  });

  const { navigateAfterSetup, handleNext, handlePrevious } = useAccountSetupNavigation({
    router,
    nextPath,
    submitMode,
    isSaving,
    currentStep,
    setVisitedSteps,
    validation: { firstNameError, lastNameError, profileError, locationError },
    setCurrentStep,
    setSubmitAttempted,
    setError,
  });

  const { handleDefer, handleSubmit } = useAccountSetupSubmission({
    user,
    saveInFlight,
    setError,
    setIsSaving,
    setSubmitAttempted,
    setIsDirty,
    isSaving,
    isDirty,
    currentStep,
    handleNext,
    formIsValid,
    selectedProfile,
    ageBand,
    displayNameMode,
    activeResidence,
    activeWork,
    residence,
    work,
    trimmedFirstName,
    trimmedLastName,
    completedPersistenceSteps,
    setSavedPersistenceSteps,
    selectedDisplayMode,
    setDisplayMode,
    router,
    navigateAfterSetup,
  });
  const getDeferralLabel = useCallback(() => getAccountSetupDeferralLabel(isDirty, completedPersistenceSteps.current.size), [completedPersistenceSteps, isDirty]);

  // The controller exposes event handlers that close over persistence refs.
  // Keep this construction explicit so the React refs lint rule does not
  // interpret the generic result helper as a render-time ref read.
  const controllerResult = {
    user, isLoaded, clerkReachable, locale, profileOptions, selectedProfile, ageBand,
    currentStep, visitedSteps, savedPersistenceSteps, displayNameMode, publicDisplayName,
    publicHandle, firstName, lastName, selectedDisplayMode, residence, work,
    residenceEnabled, workEnabled, noneSelected, isSaving, isDirty, error,
    firstNameError, lastNameError, profileError, locationError, shouldShowFieldError,
    markFormDirty, touchField, handleFirstNameChange, handleLastNameChange,
    handleProfileChange, handleDisplayModeChange, handleDisplayNameModeChange,
    handleAgeBandChange, updateResidence, updateWork, updateResidenceEnabled,
    updateWorkEnabled, updateNoneSelected, handleDefer, handleSubmit, handleNext,
    handlePrevious,
  };
  return { ...controllerResult, getDeferralLabel };
}
