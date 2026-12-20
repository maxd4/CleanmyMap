import type { Dispatch, SetStateAction } from "react";
import { useEffect, useRef, useState } from "react";
import {
  fetchActionById,
  type ActionEditorRecord,
} from "@/lib/actions/http";
import type {
  ActionDrawing,
  ActionGeometrySource,
} from "@/lib/actions/types";
import {
  buildActionDeclarationHydration,
  type LoadedActionPhase,
} from "../utils/action-declaration-hydration.model";
import type { FormState } from "../model";
import { fetchPrivatePrice, loadingPrivatePrice, mergePrivatePrice } from "../utils/private-price-hydration";
import type { ActionManualInvitationStatusRecord, ActionRegistrationProjectionRecord } from "@/lib/actions/participation/registration-records";

type SetFormState = Dispatch<SetStateAction<FormState>>;

type UseActionDeclarationHydrationParams = {
  initialActionId?: string | null;
  createCleanForm: () => FormState;
  setForm: SetFormState;
  setManualDrawingState: Dispatch<SetStateAction<ActionDrawing | null>>;
  setManualDrawingSource: Dispatch<SetStateAction<ActionGeometrySource | null>>;
  setPersistedDrawing: Dispatch<SetStateAction<ActionDrawing | null>>;
  setPersistedDrawingSource: Dispatch<SetStateAction<ActionGeometrySource | null>>;
  setManualInvitationStatuses: Dispatch<SetStateAction<ActionManualInvitationStatusRecord[]>>;
  setRegistrationStatuses: Dispatch<SetStateAction<ActionRegistrationProjectionRecord[]>>;
  setConfirmedParticipantAccounts: Dispatch<SetStateAction<string[]>>;
  onFormIdentityChange?: () => void;
};

export function useActionDeclarationHydration({
  initialActionId,
  createCleanForm,
  setForm,
  setManualDrawingState,
  setManualDrawingSource,
  setPersistedDrawing,
  setPersistedDrawingSource,
  setManualInvitationStatuses,
  setRegistrationStatuses,
  setConfirmedParticipantAccounts,
  onFormIdentityChange,
}: UseActionDeclarationHydrationParams) {
  const [loadedActionPhase, setLoadedActionPhase] =
    useState<LoadedActionPhase>(null);
  const [isHydratingAction, setIsHydratingAction] = useState<boolean>(
    Boolean(initialActionId),
  );
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const previousActionId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (previousActionId.current !== initialActionId) {
      if (initialActionId || previousActionId.current) setForm(createCleanForm());
      previousActionId.current = initialActionId;
      setLoadedActionPhase(null);
      setHydrationError(null);
      setIsHydratingAction(Boolean(initialActionId));
    }
    if (!initialActionId) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    let price = loadingPrivatePrice;

    void fetchPrivatePrice(initialActionId, controller.signal).then((result) => {
      if (!active) return;
      price = result;
      setForm((current) => active ? mergePrivatePrice(current, result) : current);
    });

    fetchActionById(initialActionId)
      .then((action: ActionEditorRecord) => {
        if (!active) {
          return;
        }

        const hydrated = buildActionDeclarationHydration(
          createCleanForm(),
          action,
        );
        onFormIdentityChange?.();
        setLoadedActionPhase(hydrated.loadedActionPhase);
        setForm((current) => {
          if (!active) return current;
          const localPrice = current.collectionDeclaration?.privatePrice;
          return mergePrivatePrice(hydrated.form, price, localPrice);
        });
        setManualDrawingState(hydrated.geometry.manualDrawing);
        setManualDrawingSource(hydrated.geometry.manualDrawingSource);
        setPersistedDrawing(hydrated.geometry.reconstructedDrawing);
        setPersistedDrawingSource(hydrated.geometry.reconstructedSource);
        setManualInvitationStatuses(hydrated.manualInvitationStatuses);
        setRegistrationStatuses(hydrated.registrationStatuses);
        setConfirmedParticipantAccounts(hydrated.confirmedParticipantAccounts);
        setIsHydratingAction(false);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setHydrationError(
          error instanceof Error && error.message
            ? error.message
            : "Impossible de charger le formulaire existant.",
        );
        setIsHydratingAction(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    createCleanForm,
    initialActionId,
    setForm,
    setManualDrawingSource,
    setManualDrawingState,
    setPersistedDrawing,
    setPersistedDrawingSource,
    setManualInvitationStatuses,
    setRegistrationStatuses,
    setConfirmedParticipantAccounts,
    onFormIdentityChange,
  ]);

  return {
    loadedActionPhase,
    setLoadedActionPhase,
    isHydratingAction,
    hydrationError,
  };
}
