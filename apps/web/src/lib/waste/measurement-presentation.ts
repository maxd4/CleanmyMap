import type { ActionWasteMeasurementMethod } from "./measurement";

export const VISUAL_WASTE_ESTIMATE_DISCLOSURE = "Valeur estimée, non pesée";

export function isVisualWasteEstimate(
  method: ActionWasteMeasurementMethod | null | undefined,
): boolean {
  return method === "estimation_visuelle";
}

export function formatWasteMeasurementMethod(
  method: ActionWasteMeasurementMethod | null | undefined,
): string {
  switch (method) {
    case "balance_suspendue":
      return "Pesée (balance suspendue)";
    case "balance_au_sol":
      return "Pesée (balance au sol)";
    case "estimation_visuelle":
      return VISUAL_WASTE_ESTIMATE_DISCLOSURE;
    case "autre":
      return "Autre méthode déclarée";
    default:
      return "Méthode inconnue";
  }
}
