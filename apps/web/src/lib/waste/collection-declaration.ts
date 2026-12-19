import { ACTION_MEASUREMENT_MAX_KG, isAlignedToWasteMassResolution, ACTION_WASTE_MASS_RESOLUTION_KG } from "./measurement";
import type { ActionWasteCharacterization } from "./characterization";

export const COLLECTION_DECLARATION_VERSION = 1 as const;
export const COLLECTION_MATERIALS = [
  ["plastic", "Plastique"], ["aluminium", "Aluminium"], ["steel", "Acier"],
  ["metal", "Métal non caractérisé"], ["glass", "Verre"],
  ["paper_cardboard", "Papier et carton"], ["textile", "Textile"],
  ["rubber", "Caoutchouc"], ["wood", "Bois"], ["ceramic", "Céramique"],
  ["sanitary_medical", "Déchets sanitaires admissibles"], ["mixed_residual", "Résiduels / autres"],
] as const;
export type CollectionMaterial = (typeof COLLECTION_MATERIALS)[number][0];
export type CollectionMode = "simple" | "detailed";
export type RoutingStatus = "unknown" | "not_planned" | "planned" | "declared" | "verified";
export type CollectionRouting = { status: RoutingStatus; destination: "unknown" | "other" | "provider"; destinationName: string | null; treatment: "unknown" | "material" | "energy" | "other"; verificationReference: string | null };
export type CollectionDeclaration = {
  version: 1;
  mode: CollectionMode;
  simpleKg: Required<SimpleCollectionMasses>;
  detailedKg: Partial<Record<CollectionMaterial, number | null>>;
  remainderKg: number | null;
  specialKg: number | null;
  wasteRouting: CollectionRouting;
  buttsRouting: CollectionRouting;
};
export type SimpleCollectionMasses = { recyclablesKg?: number | null; glassKg?: number | null; householdWasteKg?: number | null };
type CollectionBreakdownProjection = SimpleCollectionMasses & {
  otherWasteKg?: number | null;
  characterizationKg?: ActionWasteCharacterization;
};

export function isCollectionMass(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 &&
    value <= ACTION_MEASUREMENT_MAX_KG && isAlignedToWasteMassResolution(value, ACTION_WASTE_MASS_RESOLUTION_KG);
}

export function parseCollectionMass(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const number = Number(value);
  return isCollectionMass(number) ? number : null;
}

/** All masses are in tenths of a kilogram. Only the active mode contributes. */
export function projectCollectionMasses(
  declaration: Pick<CollectionDeclaration, "mode" | "detailedKg" | "remainderKg" | "specialKg">,
  simple: SimpleCollectionMasses,
): number | null {
  const values = declaration.mode === "simple"
    ? [simple.recyclablesKg, simple.glassKg, simple.householdWasteKg]
    : [...Object.values(declaration.detailedKg), declaration.remainderKg];
  if (!values.every(isCollectionMass)) return null;
  if (declaration.specialKg !== null && !isCollectionMass(declaration.specialKg)) return null;
  const total = [...values, declaration.specialKg ?? 0].reduce((sum, value) => sum + Math.round(value * 10), 0) / 10;
  return total <= ACTION_MEASUREMENT_MAX_KG ? total : null;
}

export const UNKNOWN_COLLECTION_ROUTING: CollectionRouting = {
  status: "unknown", destination: "unknown", destinationName: null, treatment: "unknown", verificationReference: null,
};

export function validateCollectionDeclaration(
  declaration: CollectionDeclaration | undefined,
  simple: CollectionBreakdownProjection | null | undefined,
  total: number | null | undefined,
): string | null {
  if (!declaration) return null;
  const projected = projectCollectionMasses(declaration, declaration.simpleKg);
  if (declaration.mode === "simple" && (["recyclablesKg", "glassKg", "householdWasteKg"] as const)
    .some(key => (simple?.[key] ?? null) !== (declaration.simpleKg[key] ?? null))) {
    return "La ventilation simple doit correspondre aux masses déclarées.";
  }
  if (projected === null) return "Renseignez toutes les masses requises, y compris les zéros.";
  if (!isCollectionMass(total) || Math.round(total * 10) !== Math.round(projected * 10)) {
    return "Le total doit correspondre aux masses de la ventilation active.";
  }
  const expected = projectCollectionBreakdown(declaration);
  if (simple && (["recyclablesKg", "glassKg", "householdWasteKg"] as const)
    .some(key => (simple[key] ?? null) !== (expected[key] ?? null))) {
    return "La ventilation déclarée doit correspondre au mode actif.";
  }
  if (simple) {
    const actualMaterials = new Map(Object.entries(simple.characterizationKg ?? {}));
    const expectedMaterials = new Map(Object.entries(expected.characterizationKg ?? {}));
    const keys = new Set([...actualMaterials.keys(), ...expectedMaterials.keys()]);
    if ((simple.otherWasteKg ?? null) !== (expected.otherWasteKg ?? null) ||
        [...keys].some(key => (actualMaterials.get(key) ?? null) !== (expectedMaterials.get(key) ?? null))) {
      return "La projection des matières doit correspondre au mode actif.";
    }
  }
  for (const routing of [declaration.wasteRouting, declaration.buttsRouting]) {
    if ((routing.status === "planned" || routing.status === "declared" || routing.status === "verified") &&
        routing.destination !== "unknown" && !routing.destinationName?.trim()) return "Précisez la destination choisie.";
    if (routing.status === "verified" && (!routing.verificationReference?.trim() || routing.treatment === "unknown")) {
      return "Un traitement vérifié nécessite un type de traitement et une référence.";
    }
  }
  return null;
}


/** Compatibility projection for existing reports and clients. Unknown categories remain null. */
export function projectCollectionBreakdown(declaration: CollectionDeclaration) {
  if (declaration.mode === "simple") {
    return { ...declaration.simpleKg, otherWasteKg: null, characterizationKg: undefined };
  }
  const d = declaration.detailedKg;
  const metal = [d.aluminium, d.steel, d.metal].filter(isCollectionMass);
  const characterizationKg = {
    plastic: d.plastic ?? null, metal: metal.length ? metal.reduce((sum, n) => sum + Math.round(n * 10), 0) / 10 : null,
    glass: d.glass ?? null, paper_cardboard: d.paper_cardboard ?? null, textile: d.textile ?? null,
    rubber: d.rubber ?? null, wood: d.wood ?? null, ceramic: d.ceramic ?? null, sanitary_medical: d.sanitary_medical ?? null,
  };
  return { recyclablesKg: null, glassKg: d.glass ?? null, householdWasteKg: null,
    otherWasteKg: d.mixed_residual ?? null, characterizationKg };
}
