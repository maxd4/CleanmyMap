import { buildCreateActionPayload, createInitialFormState } from "./payload";

type PayloadUserMetadata = Parameters<typeof buildCreateActionPayload>[0]["userMetadata"];

export function buildBaseForm() {
  const form = createInitialFormState("Alice");
  form.locationLabel = "Jardin du Luxembourg";
  form.latitude = "48.8462";
  form.longitude = "2.3372";
  form.collectionDeclaration = null; // Existing scalar payload fixture.
  form.wasteKg = "12.7";
  form.wasteMegotsKg = "1.5";
  form.wasteMegotsCondition = "propre";
  form.volunteersCount = "5";
  form.childrenCount = "0";
  form.adultCount = "5";
  form.retiredCount = "0";
  form.durationMinutes = "75";
  form.notes = "Collecte de test";
  form.routeAdjustmentMessage = "Éviter l'avenue principale";
  form.organizerType = "association";
  return form;
}

export function buildActionPayload(
  form: ReturnType<typeof buildBaseForm>,
  userMetadata?: PayloadUserMetadata,
) {
  return buildCreateActionPayload({
    form,
    declarationMode: "complete",
    effectiveManualDrawingEnabled: false,
    drawingIsValid: false,
    manualDrawing: null,
    isEntrepriseMode: false,
    linkedEventId: undefined,
    ...(userMetadata ? { userMetadata } : {}),
  });
}
