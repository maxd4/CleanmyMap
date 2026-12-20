import {
  COLLECTION_MATERIALS, COLLECTION_DECLARATION_VERSION, UNKNOWN_COLLECTION_ROUTING,
  parseCollectionMass, projectCollectionMasses,
  type CollectionDeclaration, type CollectionMaterial, type CollectionMode, type CollectionRouting,
} from "@/lib/waste/collection-declaration";

export type PrivatePriceDraft = {
  status: "unknown" | "free" | "paid";
  euros: string;
  changed?: boolean;
  loadState?: "loading" | "loaded" | "forbidden" | "error";
};
export type CollectionDraft = {
  privatePrice: PrivatePriceDraft | null;
  mode: CollectionMode;
  detailedKg: Partial<Record<CollectionMaterial, string>>;
  remainderKg: string;
  specialKg: string;
  wasteRouting: CollectionRouting;
  buttsRouting: CollectionRouting;
};

export function createCollectionDraft(): CollectionDraft {
  return { privatePrice: { status: "unknown", euros: "" }, mode: "simple", detailedKg: {}, remainderKg: "", specialKg: "",
    wasteRouting: { ...UNKNOWN_COLLECTION_ROUTING }, buttsRouting: { ...UNKNOWN_COLLECTION_ROUTING } };
}

export function hydrateCollectionDraft(value: unknown): CollectionDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Partial<CollectionDeclaration>;
  if (source.version !== COLLECTION_DECLARATION_VERSION || (source.mode !== "simple" && source.mode !== "detailed")) return null;
  const draft = createCollectionDraft();
  draft.mode = source.mode;
  draft.privatePrice = null;
  for (const [slug] of COLLECTION_MATERIALS) {
    const mass = source.detailedKg?.[slug];
    if (typeof mass === "number") draft.detailedKg[slug] = String(mass);
    else if (mass === null) draft.detailedKg[slug] = "";
  }
  draft.remainderKg = source.remainderKg == null ? "" : String(source.remainderKg);
  draft.specialKg = source.specialKg == null ? "" : String(source.specialKg);
  if (source.wasteRouting) draft.wasteRouting = source.wasteRouting;
  if (source.buttsRouting) draft.buttsRouting = source.buttsRouting;
  return draft;
}

type SimpleDraft = { wasteRecyclablesKg: string; wasteGlassKg: string; wasteHouseholdKg: string; wasteKg: string };

export function collectionDraftToDeclaration(draft: CollectionDraft, simple: SimpleDraft): CollectionDeclaration {
  return { version: COLLECTION_DECLARATION_VERSION, mode: draft.mode,
    simpleKg: { recyclablesKg: parseCollectionMass(simple.wasteRecyclablesKg), glassKg: parseCollectionMass(simple.wasteGlassKg),
      householdWasteKg: parseCollectionMass(simple.wasteHouseholdKg) },
    detailedKg: Object.fromEntries(COLLECTION_MATERIALS.flatMap(([slug]) =>
      Object.prototype.hasOwnProperty.call(draft.detailedKg, slug) ? [[slug, parseCollectionMass(draft.detailedKg[slug])]] : [])),
    remainderKg: parseCollectionMass(draft.remainderKg), specialKg: parseCollectionMass(draft.specialKg),
    wasteRouting: draft.wasteRouting, buttsRouting: draft.buttsRouting };
}

export function getDraftCollectionTotal(draft: CollectionDraft | null, simple: {
  wasteRecyclablesKg: string; wasteGlassKg: string; wasteHouseholdKg: string; wasteKg: string;
}): number | null {
  if (!draft) return simple.wasteKg.trim() && Number.isFinite(Number(simple.wasteKg)) ? Number(simple.wasteKg) : null;
  if ((draft.specialKg.trim() && parseCollectionMass(draft.specialKg) === null) ||
      (draft.remainderKg.trim() && parseCollectionMass(draft.remainderKg) === null && draft.mode === "detailed")) return null;
  return projectCollectionMasses(collectionDraftToDeclaration(draft, simple), {
    recyclablesKg: parseCollectionMass(simple.wasteRecyclablesKg),
    glassKg: parseCollectionMass(simple.wasteGlassKg),
    householdWasteKg: parseCollectionMass(simple.wasteHouseholdKg),
  });
}

export function toPrivatePricePayload(value: PrivatePriceDraft) {
  if (value.status !== "paid") return { status: value.status, amountCents: null };
  const amount = Number(value.euros);
  const cents = Math.round(amount * 100);
  if (!value.euros.trim() || !Number.isFinite(amount) || cents <= 0 || cents > 100000000 ||
      Math.abs(amount * 100 - cents) > 0.000001) return null;
  return { status: "paid" as const, amountCents: cents };
}
