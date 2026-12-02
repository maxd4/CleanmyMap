import { CmmField, CmmTextarea } from "@/components/ui/cmm-field";
import type { BaseSectionProps } from "./section-contract";
import {
  characterLimitError,
  PREPARATION_FIELD_LIMITS,
} from "./preparation-field-utils";

export function PreparationMaterialFields({ form, updateField }: BaseSectionProps) {
  const recommendedError = characterLimitError(
    form.recommendedMaterials,
    "Le complément matériel",
    PREPARATION_FIELD_LIMITS.recommendedMaterials,
  );

  return (
    <div className="space-y-2">
      <CmmField id="before-materials-complement" label="Matériel conseillé supplémentaire" error={recommendedError}>
        <CmmTextarea
          value={form.recommendedMaterials}
          onChange={(event) => updateField("recommendedMaterials", event.target.value)}
          rows={2}
          maxLength={PREPARATION_FIELD_LIMITS.recommendedMaterials}
          placeholder="Ex. Eau, chaussures adaptées, protections complémentaires..."
        />
      </CmmField>
    </div>
  );
}
