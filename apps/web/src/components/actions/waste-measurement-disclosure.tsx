import type { ActionWasteMeasurementMethod } from "@/lib/waste/measurement";
import {
  formatWasteMeasurementMethod,
  isVisualWasteEstimate,
  VISUAL_WASTE_ESTIMATE_DISCLOSURE,
} from "@/lib/waste/measurement-presentation";

export function WasteMeasurementDisclosure({
  method,
  className,
}: {
  method: ActionWasteMeasurementMethod | null | undefined;
  className?: string;
}) {
  const isEstimated = isVisualWasteEstimate(method);
  const label = formatWasteMeasurementMethod(method);

  return (
    <p
      className={className ?? "cmm-text-caption text-slate-600"}
      role={isEstimated ? "note" : undefined}
      aria-label={isEstimated ? VISUAL_WASTE_ESTIMATE_DISCLOSURE : undefined}
    >
      {isEstimated ? <span aria-hidden="true">⚠️ </span> : null}
      {label}
    </p>
  );
}
