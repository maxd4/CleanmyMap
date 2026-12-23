import type { ComponentProps } from "react";
import type { LocalDevAuthState } from "@/lib/domain/auth/effective-auth-contract";
import type {
  ActionPreparationContext,
  ActionPreparationPersistenceStatus,
  PreparationSelection,
} from "@/lib/actions/action-preparation-context";
import type {
  ActionCreationPanelId,
  ActionCreationSectionId,
  ActionCreationSpace,
  ActionCreationSubsectionId,
  ActionCreationTab,
} from "@/lib/actions/action-creation-routes";
import type { ActionBeforeDeclarationForm } from "./action-declaration/before/form";
import type { FormState } from "./action-declaration/model";
import type { TerritoryLocationPreference } from "@/lib/user-location-preference";
import type { ActionCreationActionBarConfig } from "./action-creation-action-bar";
import type { FormalitiesEmailActionData } from "@/lib/actions/formalities/email-draft";

export type ActionCreationShellProps = Omit<
  ComponentProps<typeof ActionBeforeDeclarationForm>,
  "onPassToComplete" | "onFormChange" | "onActionPersisted"
> & {
  initialPanel: ActionCreationPanelId;
  initialSection?: ActionCreationSectionId;
  initialSubsection?: ActionCreationSubsectionId;
  initialTab?: ActionCreationTab;
  initialSpace?: ActionCreationSpace;
  navigationMode?: "route" | "embedded";
  onActionCreated?: (actionId: string) => void;
  tabSearchParams?: Record<string, string | string[] | undefined>;
  initialMapLocation?: { latitude: number; longitude: number } | null;
  localDevAuth?: LocalDevAuthState;
  sectionsEnabled?: boolean;
  territoryPreference?: TerritoryLocationPreference | null;
};
export type ActionCreationSectionFormProps = Omit<
  ComponentProps<typeof ActionBeforeDeclarationForm>,
  "onPassToComplete" | "onFormChange" | "onActionPersisted"
>;

type ActionCreationDraftContext = {
  locationLabel?: string;
  actionDate?: string;
  departureTime?: string;
  contextReady?: boolean;
  emailActionData?: FormalitiesEmailActionData;
};

type ActionCreationFormalitiesReadiness = "unknown" | "ready" | "blocked";

type ActionCreationCallbacks = {
  onActionPersisted: (actionId: string) => void;
  onFormChange: (form: FormState) => void;
  onFormalitiesReadiness: (readiness: { known: boolean; blocked: boolean }) => void;
  onPassToComplete: (actionId: string) => void | Promise<void>;
  onPreparationValidated: (validated: boolean) => void;
  onPreparationSelection: (
    selection: PreparationSelection,
    decision?: "ask" | "replace" | "preserve",
  ) => {
    status: "applied" | "conflict" | "preserved";
    context: ActionPreparationContext;
    conflicts: Array<"actionDate" | "departureTime">;
  };
  onPreparationContextChange: (
    update: Partial<
      Pick<
        ActionPreparationContext,
        "preparationChecklist" | "suggestedMaterials" | "materialsProvided" | "recommendedMaterials" | "equipmentInventory" | "refreshmentsProvided"
      >
    >,
  ) => void;
};

export type ActionCreationSharedViewProps = ActionCreationCallbacks & {
  actionBar: ActionCreationActionBarConfig;
  draftResetVersion: number;
  currentActionId: string | null;
  draftContext: ActionCreationDraftContext;
  preparationContext: ActionPreparationContext;
  formalitiesReadiness: ActionCreationFormalitiesReadiness;
  formProps: ActionCreationSectionFormProps;
  localDevAuth: LocalDevAuthState;
  preparationPersistenceStatus: ActionPreparationPersistenceStatus;
  territoryPreference?: TerritoryLocationPreference | null;
  onSelectSpace?: (space: ActionCreationSpace) => void;
};
