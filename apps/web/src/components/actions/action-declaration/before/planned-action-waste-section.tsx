import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { WasteCategorySelector, WasteFieldSummary } from "@/components/waste/waste-category-selector";
import { ActionFormDisclosureSummary } from "../action-form-disclosure-summary";
import type { BaseSectionProps } from "./section-contract";

export function ExpectedWasteSection({ form, updateField, compact = false }: BaseSectionProps & { compact?: boolean }) {
  if (compact) return (
    <CmmDisclosure summary={<ActionFormDisclosureSummary label="Déchets attendus" detail={form.wasteCategories?.length ? `${form.wasteCategories.length} sélectionnée(s)` : undefined} />} tone="emerald" size="sm">
      <div className="space-y-3">
        <WasteCategorySelector value={form.wasteCategories ?? []} onChange={(value) => updateField("wasteCategories", value)} idPrefix="expected-waste" />
      </div>
    </CmmDisclosure>
  );
  return (
    <CmmDisclosure summary={<ActionFormDisclosureSummary label="Déchets attendus" detail={form.wasteCategories?.length ? `${form.wasteCategories.length} catégorie${form.wasteCategories.length > 1 ? "s" : ""}` : undefined} />} tone="emerald" size="md">
      <div className="space-y-4">
        <p className="text-sm leading-5 text-emerald-950">Prévision de déchets (facultatif).</p>
        <WasteCategorySelector value={form.wasteCategories ?? []} onChange={(value) => updateField("wasteCategories", value)} idPrefix="expected-waste" />
        <WasteFieldSummary value={form.wasteCategories ?? []} />
      </div>
    </CmmDisclosure>
  );
}
