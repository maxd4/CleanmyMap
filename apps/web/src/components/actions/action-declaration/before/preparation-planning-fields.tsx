"use client";

import { ClipboardList } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { getPlaceTypeFormOptions } from "@/lib/actions/place-type-options";
import type { BaseSectionProps } from "./section-contract";
import { SelectField } from "./planned-action-volunteer-section";
import { ExpectedWasteSection } from "./planned-action-waste-section";
import { WasteFieldSummary } from "@/components/waste/waste-category-selector";
import { DIFFICULTY_OPTIONS } from "./model";
import { SectionLabel } from "./ui";

export function PreparationPlanningFields(
  props: BaseSectionProps & { embedded?: boolean },
) {
  const { form, updateField, embedded = false } = props;
  const wasteCategories = form.wasteCategories ?? [];
  const content = (
    <div className="space-y-3" data-testid="preparation-terrain-fields">
        <SectionLabel icon={ClipboardList} title="Terrain" />
        <div className="grid min-w-0 items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
          <SelectField
            label="Type de zone"
            value={form.placeType}
            onChange={(value) => updateField("placeType", value)}
            options={getPlaceTypeFormOptions(form.placeType)}
            placeholder="Sélectionner"
          />
          <SelectField
            label="Difficulté"
            value={form.estimatedDifficulty}
            onChange={(value) => updateField("estimatedDifficulty", value as typeof form.estimatedDifficulty)}
            options={DIFFICULTY_OPTIONS}
            placeholder="Sélectionner"
          />
          <ExpectedWasteSection form={form} updateField={updateField} compact />
        </div>
        {wasteCategories.length > 0 ? <WasteFieldSummary value={wasteCategories} className="!rounded-xl !p-3" /> : null}
    </div>
  );
  return embedded ? content : <CmmCard tone="emerald" variant="glass" size="lg">{content}</CmmCard>;
}
