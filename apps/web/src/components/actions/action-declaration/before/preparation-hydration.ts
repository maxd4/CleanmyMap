import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { applyPreparationDataToForm } from "../payload";
import { loadDraftSnapshot, saveDraft } from "../draft-storage";
import { consumePlannerActionHandoff } from "@/lib/route/route-action-handoff";
import { normalizeClockTime } from "@/lib/actions/time-contract";
import type { ActionPreparationContext } from "@/lib/actions/action-preparation-context";
import type { FormState } from "../model";
import { sanitizePreActionFormForEditing } from "./model";

type StateSetter<T> = Dispatch<SetStateAction<T>>;

function hasPreparationContextData(context: ActionPreparationContext | undefined): boolean {
  if (!context) return false;
  return Boolean(
    context.actionId ||
      context.locationLabel.trim() ||
      context.actionDate.trim() ||
      context.departureTime.trim() ||
      context.latitude.trim() ||
      context.longitude.trim() ||
      context.plannerHandoff ||
      context.confirmedSelection ||
      context.preparationChecklist ||
      context.suggestedMaterials ||
      context.materialsProvided ||
      context.recommendedMaterials ||
      context.equipmentInventory ||
      context.refreshmentsProvided,
  );
}

export function applyPreparationContextToForm(
  form: FormState,
  context?: ActionPreparationContext,
): FormState {
  if (!context) return form;
  const selection = context.confirmedSelection;
  const departureTime = selection?.departureTime
    ? normalizeClockTime(selection.departureTime)
    : normalizeClockTime(context.departureTime);
  return {
    ...form,
    ...preparationLocationFields(form, context),
    ...preparationScheduleFields(form, context, departureTime),
    ...preparationMaterialFields(form, context),
  };
}

function preparationLocationFields(
  form: FormState,
  context: ActionPreparationContext,
): Partial<FormState> {
  if (!context.initialMapHint) return {};
  return {
    locationLabel: form.locationLabel.trim() || context.locationLabel,
    departureLocationLabel: form.departureLocationLabel.trim() || context.locationLabel,
    ...(!form.latitude.trim() && !form.longitude.trim() && context.latitude.trim() && context.longitude.trim()
      ? { latitude: context.latitude, longitude: context.longitude }
      : {}),
  };
}

function preparationScheduleFields(
  form: FormState,
  context: ActionPreparationContext,
  departureTime: string | null,
): Pick<FormState, "actionDate" | "departureTime"> {
  return {
    actionDate: form.actionDate.trim() || context.confirmedSelection?.actionDate || context.actionDate,
    departureTime: departureTime && !form.departureTime.trim() ? departureTime : form.departureTime,
  };
}

function preparationMaterialFields(
  form: FormState,
  context: ActionPreparationContext,
): Pick<FormState, "preparationChecklist" | "suggestedMaterials" | "materialsProvided" | "recommendedMaterials" | "equipmentInventory" | "refreshmentsProvided"> {
  return {
    preparationChecklist: form.preparationChecklist.some((item) => item.checked)
      ? form.preparationChecklist
      : context.preparationChecklist ?? form.preparationChecklist,
    suggestedMaterials: form.suggestedMaterials.length ? form.suggestedMaterials : context.suggestedMaterials ?? form.suggestedMaterials,
    materialsProvided: form.materialsProvided.trim() || context.materialsProvided || form.materialsProvided,
    recommendedMaterials: form.recommendedMaterials.trim() || context.recommendedMaterials || form.recommendedMaterials,
    equipmentInventory: Object.keys(form.equipmentInventory).length ? form.equipmentInventory : context.equipmentInventory ?? form.equipmentInventory,
    refreshmentsProvided: form.refreshmentsProvided ?? context.refreshmentsProvided ?? form.refreshmentsProvided,
  };
}

export function mergePlannerHandoffIntoForm(form: FormState, handoff: ReturnType<typeof consumePlannerActionHandoff>): FormState {
  if (!handoff) return form;
  const preparationData = handoff.preparationData
    ? { ...handoff.preparationData, operationalRoute: handoff.operationalRoute, routeCalibrationContext: handoff.routeCalibrationContext ?? undefined }
    : { operationalRoute: handoff.operationalRoute, routeCalibrationContext: handoff.routeCalibrationContext ?? undefined };
  const prepared = sanitizePreActionFormForEditing(applyPreparationDataToForm(form, preparationData));
  // The proof belongs to the newly copied snapshot, never to the previous route.
  prepared.routeCalibrationContext = handoff.routeCalibrationContext;
  prepared.plannerProof = handoff.plannerProof;
  const departureCoordinate = handoff.operationalRoute.zones.departure.coordinate;
  if (!prepared.latitude.trim() && !prepared.longitude.trim() && departureCoordinate) {
    prepared.latitude = String(departureCoordinate[0]);
    prepared.longitude = String(departureCoordinate[1]);
  }
  if (prepared.routeTopology === "point_to_point" && !prepared.arrivalCoordinates) {
    const arrivalCoordinate = handoff.operationalRoute.zones.arrival.coordinate;
    if (arrivalCoordinate) prepared.arrivalCoordinates = { latitude: arrivalCoordinate[0], longitude: arrivalCoordinate[1] };
  }
  if (handoff.preparationData?.volunteersExpected !== undefined &&
      !handoff.preparationData.volunteerParticipation &&
      (!form.volunteersCount.trim() || Number(form.volunteersCount) !== handoff.preparationData.volunteersExpected)) {
    prepared.childrenCount = "";
    prepared.adultCount = "";
    prepared.retiredCount = "";
  }
  return prepared;
}

export function usePlannerActionHandoffHydration({
  initialActionId,
  form,
  setForm,
  onFormChange,
  preparationContext,
}: {
  initialActionId?: string | null;
  form: FormState;
  setForm: StateSetter<FormState>;
  onFormChange?: (form: FormState) => void;
  preparationContext?: ActionPreparationContext;
}) {
  const hydratedRef = useRef(false);
  const appliedContextRef = useRef<ActionPreparationContext | undefined>(undefined);
  const formRef = useRef(form);
  const onFormChangeRef = useRef(onFormChange);
  const preparationContextRef = useRef(preparationContext);
  useEffect(() => {
    formRef.current = form;
    onFormChangeRef.current = onFormChange;
    preparationContextRef.current = preparationContext;
  }, [form, onFormChange, preparationContext]);
  useEffect(() => {
    if (initialActionId) return;
    if (hydratedRef.current) {
      const context = preparationContextRef.current;
      // The parent may echo the same preparation data in a new object after onFormChange.
      if (context && JSON.stringify(context) !== JSON.stringify(appliedContextRef.current)) {
        const preparedWithContext = applyPreparationContextToForm(formRef.current, context);
        appliedContextRef.current = context;
        setForm(preparedWithContext);
        onFormChangeRef.current?.(preparedWithContext);
      }
      return;
    }
    const handoff = consumePlannerActionHandoff();
    const currentForm = formRef.current;
    const draft = loadDraftSnapshot(currentForm, currentForm.recordType)?.form;
    if (!handoff && !draft && !hasPreparationContextData(preparationContextRef.current)) return;
    hydratedRef.current = true;
    const prepared = handoff
      ? mergePlannerHandoffIntoForm(draft ?? currentForm, handoff)
      : sanitizePreActionFormForEditing(draft ?? currentForm);
    const preparedWithContext = applyPreparationContextToForm(prepared, preparationContextRef.current);
    appliedContextRef.current = preparationContextRef.current;
    setForm(preparedWithContext);
    onFormChangeRef.current?.(preparedWithContext);
    if (handoff) saveDraft(preparedWithContext);
  }, [initialActionId, preparationContext, setForm]);
}
