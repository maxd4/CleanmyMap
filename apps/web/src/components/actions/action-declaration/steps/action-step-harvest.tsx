"use client";

import { getDraftCollectionTotal } from "../collection-draft";
import { ActionCollectionLiveBalance } from "../ui/action-collection-live-balance";

import type { FormState } from "../model";
import type { ValidationIssue } from "../model";
import type {
  ActionPhotoAsset,
  ActionVisionEstimate,
} from "@/lib/actions/types";
import type { ActionMegotsCondition } from "@/lib/actions/types";
import type { UpdateFormField } from "../types";
import {
  useHarvestLogic,
  type UseHarvestLogicResult,
} from "../hooks/use-harvest-logic";
import { HarvestCleanPlaceSection } from "../sections/harvest-clean-place";
import { HarvestMegotsSection, MegotsConditionSelector } from "../sections/harvest-megots-section";
import { HarvestPhotoSection } from "../sections/harvest-photo-section";
import { HarvestWasteSection, WasteMeasurementMethod } from "../sections/harvest-waste-section";

interface ActionStepHarvestProps {
  form: FormState;
  updateField: UpdateFormField;
  updateFields: (updates: Partial<FormState>) => void;
  recordType: FormState["recordType"];
  photoAssets: ActionPhotoAsset[];
  visionEstimate: ActionVisionEstimate | null;
  visionStatus: "idle" | "processing" | "ready" | "error";
  photoError: string | null;
  estimatedWasteKgInterval: [number, number] | null;
  onPhotoUpload: (files: FileList | null) => void;
  onPhotoReplace: (photoId: string, file: File | null) => void;
  onRemovePhoto: (photoId: string) => void;
  onClearPhotos: () => void;
  validationIssues: ValidationIssue[];
  mode?: "all" | "essentials" | "collection" | "photos" | "details";
}

function HarvestEssentials({
  form,
  updateField,
  isCleanPlaceMode,
  syncMegotsCondition,
  conditionError,
}: Pick<ActionStepHarvestProps, "form" | "updateField"> & {
  isCleanPlaceMode: boolean;
  syncMegotsCondition: (value: ActionMegotsCondition) => void;
  conditionError?: string;
}) {
  if (isCleanPlaceMode) return <HarvestCleanPlaceSection />;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <WasteMeasurementMethod value={form.wasteMeasurementMethod} onChange={(value) => updateField("wasteMeasurementMethod", value)} />
      <MegotsConditionSelector value={form.wasteMegotsCondition} onChange={syncMegotsCondition} error={conditionError} />
      <p className="text-sm text-slate-600">Les mesures et les lots sont renseignés dans la section collecte.</p>
    </div>
  );
}

type HarvestStepContentProps = ActionStepHarvestProps & {
  isCleanPlaceMode: boolean;
  hasPhotos: boolean;
  harvest: UseHarvestLogicResult;
};

function HarvestStepContent({
  form,
  updateField,
  updateFields,
  photoAssets,
  visionEstimate,
  visionStatus,
  photoError,
  estimatedWasteKgInterval,
  onPhotoUpload,
  onPhotoReplace,
  onRemovePhoto,
  onClearPhotos,
  validationIssues,
  mode = "all",
  isCleanPlaceMode,
  hasPhotos,
  harvest,
}: HarvestStepContentProps) {
  const {
    wasteCurrentPerVolunteer,
    wasteBenchmarkPerVolunteer,
    wasteBenchmarkSourceCount,
    wasteReferenceStatus,
    wasteDeltaPercent,
    wasteOperationalUnits,
    wasteReferenceUnitLabel,
    wasteReferenceLabel,
    megotsCount,
    megotsCurrentPerVolunteer,
    megotsBenchmarkPerVolunteer,
    megotsBenchmarkSourceCount,
    megotsReferenceStatus,
    megotsDeltaPercent,
    megotsOperationalUnits,
    megotsReferenceUnitLabel,
    megotsReferenceLabel,
    cigaretteButtsCountProvenance,
    cigaretteButtsMassProvenance,
    cigaretteButtsVolumeProvenance,
    cigaretteButtsInputSource,
    cigaretteButtsConversionFormulaVersion,
    megotsCounted,
    megotsEstimated,
    megotsMeasuredMassKg,
    megotsEstimatedMassKg,
    syncMegotsWeightFromWeight,
    syncMegotsWeightFromCount,
    syncMegotsCondition,
  } = harvest;

  if (mode === "essentials") {
    return (
      <HarvestEssentials
        form={form}
        updateField={updateField}
        isCleanPlaceMode={isCleanPlaceMode}
        syncMegotsCondition={syncMegotsCondition}
        conditionError={validationIssues.find((issue) => issue.field === "wasteMegotsCondition")?.message}
      />
    );
  }

  if (mode === "photos") {
    return (
      <HarvestPhotoSection
        photoAssets={photoAssets}
        visionEstimate={visionEstimate}
        visionStatus={visionStatus}
        photoError={photoError}
        estimatedWasteKgInterval={estimatedWasteKgInterval}
        hasPhotos={hasPhotos}
        onPhotoUpload={onPhotoUpload}
        onPhotoReplace={onPhotoReplace}
        onRemovePhoto={onRemovePhoto}
        onClearPhotos={onClearPhotos}
      />
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {isCleanPlaceMode ? (
        <HarvestCleanPlaceSection />
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-start gap-4">
          <HarvestWasteSection
            collectionDraft={form.collectionDeclaration}
            onCollectionDraftChange={draft => updateFields({ collectionDeclaration: draft,
              wasteKg: String(getDraftCollectionTotal(draft, form) ?? "") })}
            wasteKg={form.wasteKg}
            onWasteKgChange={(value) => updateField("wasteKg", value)}
            wasteMeasurementMethod={form.wasteMeasurementMethod}
            wasteRecyclablesKg={form.wasteRecyclablesKg}
            wasteGlassKg={form.wasteGlassKg}
            wasteHouseholdKg={form.wasteHouseholdKg}
            wasteOtherKg={form.wasteOtherKg}
            wasteCharacterizationKg={form.wasteCharacterizationKg}
            wasteUnusualObjects={form.wasteUnusualObjects}
            wasteSpecialHandlingWaste={form.wasteSpecialHandlingWaste}
            onMeasurementMethodChange={(value) => updateField("wasteMeasurementMethod", value)}
            notes={form.notes}
            onTriChange={(key, value) => {
              const next = { ...form, [key]: value };
              updateFields({ [key]: value, wasteKg: String(getDraftCollectionTotal(form.collectionDeclaration, next) ?? "") });
            }}
            hidePrimaryMeasurement={mode === "collection" || mode === "details"}
            wasteCurrentPerVolunteer={wasteCurrentPerVolunteer}
            wasteBenchmarkPerVolunteer={wasteBenchmarkPerVolunteer}
            wasteBenchmarkSourceCount={wasteBenchmarkSourceCount}
            wasteReferenceStatus={wasteReferenceStatus}
            wasteDeltaPercent={wasteDeltaPercent}
            wasteOperationalUnits={wasteOperationalUnits}
            wasteReferenceUnitLabel={wasteReferenceUnitLabel}
            wasteReferenceLabel={wasteReferenceLabel}
            validationIssues={validationIssues}
          />
          <HarvestMegotsSection
            collectionDraft={form.collectionDeclaration}
            onCollectionDraftChange={draft => updateField("collectionDeclaration", draft)}
            wasteMegotsKg={form.wasteMegotsKg}
            cigaretteButtsVolumeLiters={form.cigaretteButtsVolumeLiters}
            wasteMegotsCondition={form.wasteMegotsCondition}
            cigaretteButtsCount={form.cigaretteButtsCount}
            megotsCount={megotsCount}
            megotsCurrentPerVolunteer={megotsCurrentPerVolunteer}
            megotsBenchmarkPerVolunteer={megotsBenchmarkPerVolunteer}
            megotsBenchmarkSourceCount={megotsBenchmarkSourceCount}
            megotsReferenceStatus={megotsReferenceStatus}
            megotsDeltaPercent={megotsDeltaPercent}
            megotsOperationalUnits={megotsOperationalUnits}
            megotsReferenceUnitLabel={megotsReferenceUnitLabel}
            megotsReferenceLabel={megotsReferenceLabel}
            cigaretteButtsCountProvenance={cigaretteButtsCountProvenance}
            cigaretteButtsMassProvenance={cigaretteButtsMassProvenance}
            cigaretteButtsVolumeProvenance={cigaretteButtsVolumeProvenance}
            cigaretteButtsInputSource={cigaretteButtsInputSource}
            cigaretteButtsConversionFormulaVersion={cigaretteButtsConversionFormulaVersion}
            megotsLots={form.cigaretteButtsLots}
            megotsCounted={megotsCounted}
            megotsEstimated={megotsEstimated}
            megotsMeasuredMassKg={megotsMeasuredMassKg}
            megotsEstimatedMassKg={megotsEstimatedMassKg}
            onAddMegotsLot={harvest.addMegotsLot}
            onUpdateMegotsLot={harvest.updateMegotsLot}
            onRemoveMegotsLot={harvest.removeMegotsLot}
            onMoveMegotsLot={harvest.moveMegotsLot}
            onMegotsWeightChange={syncMegotsWeightFromWeight}
            onMegotsVolumeChange={harvest.syncMegotsVolume}
            onMegotsCountChange={syncMegotsWeightFromCount}
            onMegotsConditionChange={syncMegotsCondition}
            conditionError={validationIssues.find((issue) => issue.field === "wasteMegotsCondition")?.message}
            hidePrimaryMeasurements={false}
          />
          <ActionCollectionLiveBalance form={form} butts={megotsCount} />
        </div>
      )}

      {mode === "all" || mode === "details" ? (
        <HarvestPhotoSection
          photoAssets={photoAssets}
          visionEstimate={visionEstimate}
          visionStatus={visionStatus}
          photoError={photoError}
          estimatedWasteKgInterval={estimatedWasteKgInterval}
          hasPhotos={hasPhotos}
          onPhotoUpload={onPhotoUpload}
          onPhotoReplace={onPhotoReplace}
          onRemovePhoto={onRemovePhoto}
          onClearPhotos={onClearPhotos}
        />
      ) : null}
    </div>
  );
}

export function ActionStepHarvest(props: ActionStepHarvestProps) {
  const isCleanPlaceMode = props.recordType === "clean_place";
  const hasPhotos = props.photoAssets.length > 0;
  const harvest = useHarvestLogic({
    form: props.form,
    updateFields: props.updateFields,
  });

  return (
    <HarvestStepContent
      {...props}
      isCleanPlaceMode={isCleanPlaceMode}
      hasPhotos={hasPhotos}
      harvest={harvest}
    />
  );
}
