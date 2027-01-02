import { useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import type { DisplayMode } from "@/lib/ui/preferences";
import type { AppProfile, DisplayNameMode } from "@/lib/profiles";
import type { AgeBand } from "@/lib/minor-consent";
import type { AppError } from "@/lib/errors/app-errors";
import type { TerritoryLocationSelection } from "@/lib/user-location-preference";
import { extractLocationPreferencesFromMetadataSources } from "@/lib/user-location-preference";
import { PROFIL_ROUTE } from "@/lib/accueil-pilotage-routes";
import {
  isAccountSetupStepValid,
  resolveAccountSetupDisplayNameMode,
  resolveAccountSetupValidation,
  shouldHydrateAccountSetupDisplayNameMode,
  shouldHydrateAccountSetupLocations,
  shouldShowAccountSetupFieldError,
  type AccountSetupStep,
} from "@/components/account/account-setup-state";
import { deferAccountSetup, submitAccountSetup } from "@/components/account/account-setup-controller-actions";
import type { AccountSetupPersistenceStep } from "@/components/account/account-setup-save";
import { getAccountSetupProfileOptions, resolveAccountSetupProfileSelection } from "@/components/account/account-setup-state";

type AccountSetupField = "firstName" | "lastName" | "profile" | "location";
type AccountSetupValidation = ReturnType<typeof resolveAccountSetupValidation>;

export function resolveAccountSetupControllerValidation(args: Parameters<typeof resolveAccountSetupValidation>[0]) {
  return resolveAccountSetupValidation(args);
}

export function useAccountSetupControllerFields({ initialRole, initialProfile, initialAgeBand, initialDisplayNameMode, resolvedInitialResidence, resolvedInitialWork, hasAuthoritativeInitialLocations, user, isLoaded }: {
  initialRole: AppProfile;
  initialProfile: AppProfile;
  initialAgeBand?: AgeBand | null;
  initialDisplayNameMode?: DisplayNameMode | null;
  resolvedInitialResidence: TerritoryLocationSelection | null;
  resolvedInitialWork: TerritoryLocationSelection | null;
  hasAuthoritativeInitialLocations: boolean;
  user: ReturnType<typeof useUser>["user"];
  isLoaded: boolean;
}) {
  const profileOptions = useMemo(() => getAccountSetupProfileOptions(initialRole), [initialRole]);
  const [selectedProfileCandidate, setSelectedProfileCandidate] = useState<AppProfile>(() => resolveAccountSetupProfileSelection(initialProfile, profileOptions));
  const [firstNameOverride, setFirstNameOverride] = useState<string | null>(null);
  const [lastNameOverride, setLastNameOverride] = useState<string | null>(null);
  const [displayNameMode, setDisplayNameMode] = useState<DisplayNameMode>(() => resolveAccountSetupDisplayNameMode(initialDisplayNameMode));
  const [ageBand, setAgeBand] = useState<AgeBand>(initialAgeBand ?? "unknown");
  const [manualDisplayMode, setManualDisplayMode] = useState<DisplayMode | null>(null);
  const [residence, setResidence] = useState<TerritoryLocationSelection | null>(resolvedInitialResidence);
  const [work, setWork] = useState<TerritoryLocationSelection | null>(resolvedInitialWork);
  const [residenceEnabled, setResidenceEnabled] = useState(Boolean(resolvedInitialResidence));
  const [workEnabled, setWorkEnabled] = useState(Boolean(resolvedInitialWork));
  const [noneSelected, setNoneSelected] = useState(!resolvedInitialResidence && !resolvedInitialWork);
  const [savedPersistenceSteps, setSavedPersistenceSteps] = useState<Set<AccountSetupPersistenceStep>>(() => new Set());
  const [isDirty, setIsDirty] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Set<AccountSetupField>>(() => new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const completedPersistenceSteps = useRef<Set<AccountSetupPersistenceStep>>(new Set());
  const handleAgeBandChange = (nextAgeBand: AgeBand) => {
    completedPersistenceSteps.current.clear();
    setSavedPersistenceSteps(new Set());
    setIsDirty(true);
    setAgeBand(nextAgeBand);
  };
  const hasHydratedLocations = useRef(hasAuthoritativeInitialLocations || Boolean(resolvedInitialResidence || resolvedInitialWork));
  const hasHydratedDisplayNameMode = useRef(initialDisplayNameMode != null);
  useAccountSetupHydration({
    user, isLoaded, resolvedInitialResidence, resolvedInitialWork,
    hasAuthoritativeInitialLocations, initialDisplayNameMode, setResidence, setWork,
    setResidenceEnabled, setWorkEnabled, setNoneSelected, setDisplayNameMode,
    hasHydratedLocationsRef: hasHydratedLocations,
    hasHydratedDisplayNameModeRef: hasHydratedDisplayNameMode,
  });
  const handlers = useAccountSetupFieldHandlers({
    completedPersistenceSteps, setSavedPersistenceSteps, setIsDirty, setTouchedFields,
    submitAttempted, touchedFields, setSelectedProfileCandidate, setFirstNameOverride,
    setLastNameOverride, setManualDisplayMode, setDisplayNameMode, setResidence, setWork,
    setResidenceEnabled, setWorkEnabled, setNoneSelected,
  });
  return {
    profileOptions, selectedProfileCandidate, setSelectedProfileCandidate,
    firstNameOverride, lastNameOverride, displayNameMode, setDisplayNameMode,
    ageBand, setAgeBand, manualDisplayMode, residence, work, residenceEnabled,
    workEnabled, noneSelected, setResidence, setWork, setResidenceEnabled,
    setWorkEnabled, setNoneSelected, savedPersistenceSteps, setSavedPersistenceSteps,
    isDirty, setIsDirty, touchedFields, setTouchedFields, submitAttempted,
    setSubmitAttempted, completedPersistenceSteps, handleAgeBandChange,
    hasHydratedDisplayNameMode, ...handlers,
  };
}

type AccountSetupSubmissionProps = {
  user: ReturnType<typeof useUser>["user"];
  saveInFlight: MutableRefObject<boolean>;
  setError: Dispatch<SetStateAction<AppError | null>>;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
  setSubmitAttempted: Dispatch<SetStateAction<boolean>>;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  isSaving: boolean;
  isDirty: boolean;
  currentStep: AccountSetupStep;
  handleNext: () => void;
  formIsValid: boolean;
  selectedProfile: AppProfile;
  ageBand: AgeBand;
  displayNameMode: DisplayNameMode;
  activeResidence: boolean;
  activeWork: boolean;
  residence: TerritoryLocationSelection | null;
  work: TerritoryLocationSelection | null;
  trimmedFirstName: string;
  trimmedLastName: string;
  completedPersistenceSteps: MutableRefObject<Set<AccountSetupPersistenceStep>>;
  setSavedPersistenceSteps: Dispatch<SetStateAction<Set<AccountSetupPersistenceStep>>>;
  selectedDisplayMode: DisplayMode;
  setDisplayMode: (mode: DisplayMode) => void;
  router: ReturnType<typeof useRouter>;
  navigateAfterSetup: () => void;
};

type OptionalErrorPayload = { kind: "valid"; error?: string } | { kind: "invalid-json" };

async function readOptionalErrorPayload(response: Response): Promise<OptionalErrorPayload> {
  try {
    const payload = (await response.json()) as { error?: string } | null;
    return { kind: "valid", error: payload?.error };
  } catch (error) {
    if (error instanceof SyntaxError) return { kind: "invalid-json" };
    throw error;
  }
}

function confirmAccountSetupDeferral(message: string) {
  if (typeof window === "undefined") return true;
  return window.confirm(message);
}

async function updateActiveProfile(activeProfile: AppProfile) {
  const response = await fetch("/api/account/active-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ activeRole: activeProfile }),
  });
  const payload = await readOptionalErrorPayload(response);
  if (!response.ok) throw new Error(payload.kind === "valid" ? payload.error ?? "Mutation de profil refusée." : "Mutation de profil refusée.");
}

async function updateAgeBand(ageBand: AgeBand) {
  const response = await fetch("/api/account/age-band", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ageBand }),
  });
  const payload = await readOptionalErrorPayload(response);
  if (!response.ok) throw new Error(payload.kind === "valid" ? payload.error ?? "La déclaration de tranche d’âge est refusée." : "La déclaration de tranche d’âge est refusée.");
}

export function useAccountSetupSubmission({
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
}: AccountSetupSubmissionProps) {
  const handleDefer = () => deferAccountSetup({
    user,
    saveInFlight,
    setError,
    setIsSaving,
    isDirty,
    completedPersistenceSteps: completedPersistenceSteps.current,
    confirmDeferral: confirmAccountSetupDeferral,
    navigateAfterSetup,
  });
  const handleSubmit = (event?: Parameters<typeof submitAccountSetup>[0]["event"]) => submitAccountSetup({
    event,
    isSaving,
    saveInFlight,
    setError,
    setIsSaving,
    user,
    currentStep,
    onAdvance: handleNext,
    setSubmitAttempted,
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
    completedPersistenceSteps: completedPersistenceSteps.current,
    setIsDirty,
    updateActiveProfile,
    updateAgeBand,
    saveDisplayMode() {
      setDisplayMode(selectedDisplayMode);
    },
    onRetry() {
      // Reuse the submit state transition without awaiting in the UI event.
      void handleSubmit();
    },
    onRefresh: () => router.refresh(),
    navigateAfterSetup,
  }).then(() => setSavedPersistenceSteps(new Set(completedPersistenceSteps.current)));
  return { handleDefer, handleSubmit };
}

function readDisplayNameMode(metadata: Record<string, unknown> | null | undefined): DisplayNameMode {
  const value = metadata?.["display_name_mode"] ?? metadata?.["displayNameMode"];
  return resolveAccountSetupDisplayNameMode(typeof value === "string" ? value : undefined);
}

function useAccountSetupHydration({
  user,
  isLoaded,
  resolvedInitialResidence,
  resolvedInitialWork,
  hasAuthoritativeInitialLocations,
  initialDisplayNameMode,
  setResidence,
  setWork,
  setResidenceEnabled,
  setWorkEnabled,
  setNoneSelected,
  setDisplayNameMode,
  hasHydratedLocationsRef,
  hasHydratedDisplayNameModeRef,
}: {
  user: ReturnType<typeof useUser>["user"];
  isLoaded: boolean;
  resolvedInitialResidence: TerritoryLocationSelection | null;
  resolvedInitialWork: TerritoryLocationSelection | null;
  hasAuthoritativeInitialLocations: boolean;
  initialDisplayNameMode?: DisplayNameMode | null;
  setResidence: (value: TerritoryLocationSelection | null) => void;
  setWork: (value: TerritoryLocationSelection | null) => void;
  setResidenceEnabled: (value: boolean) => void;
  setWorkEnabled: (value: boolean) => void;
  setNoneSelected: (value: boolean) => void;
  setDisplayNameMode: (value: DisplayNameMode) => void;
  hasHydratedLocationsRef: MutableRefObject<boolean>;
  hasHydratedDisplayNameModeRef: MutableRefObject<boolean>;
}) {
  useEffect(() => {
    if (!isLoaded || !user || !shouldHydrateAccountSetupLocations(
      Boolean(resolvedInitialResidence), Boolean(resolvedInitialWork), hasHydratedLocationsRef.current, hasAuthoritativeInitialLocations,
    )) return;
    const preferences = extractLocationPreferencesFromMetadataSources([
      user.unsafeMetadata as Record<string, unknown> | undefined,
      user.publicMetadata as Record<string, unknown> | undefined,
    ]);
    setResidence(preferences.residence);
    setWork(preferences.work);
    setResidenceEnabled(Boolean(preferences.residence));
    setWorkEnabled(Boolean(preferences.work));
    setNoneSelected(!preferences.residence && !preferences.work);
    hasHydratedLocationsRef.current = true;
  }, [hasAuthoritativeInitialLocations, hasHydratedLocationsRef, isLoaded, resolvedInitialResidence, resolvedInitialWork, setNoneSelected, setResidence, setResidenceEnabled, setWork, setWorkEnabled, user]);

  useEffect(() => {
    if (!isLoaded || !user || !shouldHydrateAccountSetupDisplayNameMode(initialDisplayNameMode, hasHydratedDisplayNameModeRef.current)) return;
    setDisplayNameMode(readDisplayNameMode(user.unsafeMetadata as Record<string, unknown> | undefined));
    hasHydratedDisplayNameModeRef.current = true;
  }, [hasHydratedDisplayNameModeRef, initialDisplayNameMode, isLoaded, setDisplayNameMode, user]);
}

function useAccountSetupFieldHandlers({
  completedPersistenceSteps,
  setSavedPersistenceSteps,
  setIsDirty,
  setTouchedFields,
  submitAttempted,
  touchedFields,
  setSelectedProfileCandidate,
  setFirstNameOverride,
  setLastNameOverride,
  setManualDisplayMode,
  setDisplayNameMode,
  setResidence,
  setWork,
  setResidenceEnabled,
  setWorkEnabled,
  setNoneSelected,
}: {
  completedPersistenceSteps: MutableRefObject<Set<AccountSetupPersistenceStep>>;
  setSavedPersistenceSteps: Dispatch<SetStateAction<Set<AccountSetupPersistenceStep>>>;
  setIsDirty: (value: boolean) => void;
  setTouchedFields: (value: SetStateAction<Set<AccountSetupField>>) => void;
  submitAttempted: boolean;
  touchedFields: Set<AccountSetupField>;
  setSelectedProfileCandidate: (value: AppProfile) => void;
  setFirstNameOverride: (value: string | null) => void;
  setLastNameOverride: (value: string | null) => void;
  setManualDisplayMode: (value: DisplayMode | null) => void;
  setDisplayNameMode: (value: DisplayNameMode) => void;
  setResidence: (value: SetStateAction<TerritoryLocationSelection | null>) => void;
  setWork: (value: SetStateAction<TerritoryLocationSelection | null>) => void;
  setResidenceEnabled: (value: SetStateAction<boolean>) => void;
  setWorkEnabled: (value: SetStateAction<boolean>) => void;
  setNoneSelected: (value: SetStateAction<boolean>) => void;
}) {
  function markFormDirty() {
    completedPersistenceSteps.current.clear();
    setSavedPersistenceSteps(new Set());
    setIsDirty(true);
  }
  function touchField(field: AccountSetupField) {
    setTouchedFields((current) => current.has(field) ? current : new Set(current).add(field));
  }
  function shouldShowFieldError(field: AccountSetupField) {
    return shouldShowAccountSetupFieldError(submitAttempted, touchedFields.has(field));
  }
  function handleProfileChange(profile: AppProfile) {
    markFormDirty();
    touchField("profile");
    setSelectedProfileCandidate(profile);
  }
  function handleFirstNameChange(value: string) {
    markFormDirty();
    setFirstNameOverride(value);
  }
  function handleLastNameChange(value: string) {
    markFormDirty();
    setLastNameOverride(value);
  }
  function handleDisplayModeChange(mode: DisplayMode) {
    markFormDirty();
    setManualDisplayMode(mode);
  }
  function handleDisplayNameModeChange(mode: DisplayNameMode) {
    markFormDirty();
    setDisplayNameMode(mode);
  }
  function updateResidence(value: SetStateAction<TerritoryLocationSelection | null>) {
    markFormDirty();
    touchField("location");
    setResidence(value);
  }
  function updateWork(value: SetStateAction<TerritoryLocationSelection | null>) {
    markFormDirty();
    touchField("location");
    setWork(value);
  }
  function updateResidenceEnabled(value: SetStateAction<boolean>) {
    markFormDirty();
    touchField("location");
    setResidenceEnabled(value);
  }
  function updateWorkEnabled(value: SetStateAction<boolean>) {
    markFormDirty();
    touchField("location");
    setWorkEnabled(value);
  }
  function updateNoneSelected(value: SetStateAction<boolean>) {
    markFormDirty();
    touchField("location");
    setNoneSelected(value);
  }
  return {
    markFormDirty,
    touchField,
    shouldShowFieldError,
    handleProfileChange,
    handleFirstNameChange,
    handleLastNameChange,
    handleDisplayModeChange,
    handleDisplayNameModeChange,
    updateResidence,
    updateWork,
    updateResidenceEnabled,
    updateWorkEnabled,
    updateNoneSelected,
  };
}

const ACCOUNT_SETUP_STEPS: readonly AccountSetupStep[] = ["identity", "usage", "location"];

export function useAccountSetupNavigation({
  router,
  nextPath,
  submitMode,
  isSaving,
  currentStep,
  validation,
  setCurrentStep,
  setVisitedSteps,
  setSubmitAttempted,
  setError,
}: {
  router: ReturnType<typeof useRouter>;
  nextPath?: string;
  submitMode: "navigate" | "refresh";
  isSaving: boolean;
  currentStep: AccountSetupStep;
  validation: Pick<AccountSetupValidation, "firstNameError" | "lastNameError" | "profileError" | "locationError">;
  setCurrentStep: (step: AccountSetupStep) => void;
  setVisitedSteps: (update: (steps: Set<AccountSetupStep>) => Set<AccountSetupStep>) => void;
  setSubmitAttempted: (attempted: boolean) => void;
  setError: (error: AppError | null) => void;
}) {
  function navigateAfterSetup() {
    if (submitMode === "refresh") {
      router.refresh();
      return;
    }
    router.replace(nextPath ?? PROFIL_ROUTE);
    router.refresh();
  }

  function handleNext() {
    if (isSaving) return;
    setSubmitAttempted(true);
    if (!isAccountSetupStepValid(currentStep, {
      firstName: validation.firstNameError,
      lastName: validation.lastNameError,
      profile: validation.profileError,
      location: validation.locationError,
    })) return;
    const nextStep = ACCOUNT_SETUP_STEPS[ACCOUNT_SETUP_STEPS.indexOf(currentStep) + 1];
    if (nextStep) {
      setCurrentStep(nextStep);
      setVisitedSteps((steps) => new Set(steps).add(nextStep));
      setSubmitAttempted(false);
      setError(null);
    }
  }

  function handlePrevious() {
    if (isSaving) return;
    const previousStep = ACCOUNT_SETUP_STEPS[ACCOUNT_SETUP_STEPS.indexOf(currentStep) - 1];
    if (previousStep) {
      setCurrentStep(previousStep);
      setSubmitAttempted(false);
      setError(null);
    }
  }

  return { navigateAfterSetup, handleNext, handlePrevious };
}
