import type { CurrentInfiniteProgressionId, CurrentMilestoneId, GamificationBadgeScale } from "./gamification-contract-types";

type VisualIdentity = Readonly<{ scale: GamificationBadgeScale; icon: string }>;
const visual = <S extends GamificationBadgeScale>(scale: S, icon: string) => ({ scale, icon } as const);

/** Presentation identities, never event identities, entitlement or XP rules. */
export const PROGRESSION_VISUALS = {
  participation: visual("participant","footprints"),
  organisation: visual("gem","users"),
  exploration: visual("exploration","compass"),
  clean_zones: visual("atmosphere","leaf"),
  regularity: visual("participant","calendar-days"),
  versatility: visual("gem","layers"),
  learning: visual("learning","book-open"),
  moderation: visual("gem","shield-check"),
  cartography: visual("cartography","route"),
  product_feedback: visual("collection","messages-square"),
} as const satisfies Record<CurrentInfiniteProgressionId, VisualIdentity>;

export const SPECIALIZATION_VISUALS = {
  organizer_primary: visual("gem","user-round-check"),
  coorganizer: visual("gem","handshake"),
  group_lead: visual("participant","flag"),
  cigarette_butts: visual("participant","cigarette"),
  recyclables: visual("participant","recycle"),
  household_waste: visual("participant","trash-2"),
  glass: visual("participant","wine"),
} as const;
export const COLLECTION_VISUALS = {
  mobilisation: visual("collection","megaphone"),
  mesures: visual("collection","scale"),
  tri: visual("collection","list-checks"),
  formalites: visual("collection","file-check"),
  parcours: visual("collection","map-pinned"),
  parrainage: visual("collection","user-plus"),
  bugs: visual("collection","bug"),
  idees: visual("collection","lightbulb"),
  ameliorations: visual("collection","wrench"),
} as const;
export const IMPACT_VISUALS = {
  mohs_waste: visual("mohs","trash-2"),
  mohs_butts: visual("mohs","cigarette"),
} as const;
export const TERRITORIAL_VISUALS = {
  arrondissement: visual("territorial","map-pin"),
  commune: visual("territorial","building-2"),
  department: visual("territorial","map"),
  region: visual("territorial","mountain"),
  country: visual("territorial","globe"),
} as const;
export const MILESTONE_VISUALS = {
  premiere_trace_utile: visual("one_shot","badge-check"),
  trace_fondatrice: visual("one_shot","sparkles"),
  boucle_bouclee: visual("one_shot","repeat"),
  mobilisateur: visual("one_shot","megaphone"),
  donnee_exemplaire: visual("one_shot","clipboard-check"),
  parcours_documente: visual("one_shot","map-pinned"),
  mesure_tracable: visual("one_shot","scale"),
  tri_documente: visual("one_shot","list-checks"),
  formalites_preparees: visual("one_shot","file-check"),
  esprit_collectif: visual("one_shot","heart-handshake"),
  participation_retrouvee: visual("one_shot","user-round-check"),
  parrainage_utile: visual("one_shot","user-plus"),
  premiere_moderation: visual("one_shot","shield-check"),
  premiere_validation_participation: visual("one_shot","users"),
  premiere_correction_impact_justifiee: visual("one_shot","file-pen"),
  moderateur_polyvalent: visual("one_shot","layers"),
  spogomi_first_referee: visual("one_shot","flag"),
  "engagement_milestone:terrain_cartographie": visual("one_shot","route"),
  "engagement_milestone:terrain_apprentissage": visual("one_shot","book-open"),
  "engagement_milestone:bilan_complet": visual("one_shot","chart-no-axes-combined"),
  "engagement_milestone:mobilisation_responsable": visual("one_shot","handshake"),
  "engagement_milestone:terrain_produit": visual("one_shot","messages-square"),
  "engagement_milestone:feedback_polyvalent": visual("one_shot","lightbulb"),
  "engagement_milestone:parrain_actif": visual("one_shot","heart-handshake"),
  "engagement_milestone:terrain_zones_propres": visual("one_shot","leaf"),
  "engagement_milestone:contributeur_complet": visual("one_shot","star"),
} as const satisfies Record<CurrentMilestoneId, VisualIdentity>;
const COLLECTIVE_VISUALS = {
  interstructure_cooperation: visual("one_shot","handshake"),
  school_first_mission: visual("one_shot","school"),
  school_documented_sorting: visual("one_shot","recycle"),
  school_field_debrief: visual("one_shot","clipboard-check"),
  spogomi_collector: visual("collection","trash-2"),
  spogomi_referee: visual("collection","flag"),
  spogomi_points_bronze: visual("collection","trophy"),
  spogomi_points_silver: visual("collection","trophy"),
  spogomi_points_gold: visual("collection","trophy"),
  spogomi_butts_bronze: visual("collection","cigarette"),
  spogomi_butts_silver: visual("collection","cigarette"),
  spogomi_butts_gold: visual("collection","cigarette"),
  spogomi_double_podium: visual("collection","medal"),
  spogomi_organizer: visual("collection","users"),
} as const;

const identities: Readonly<Record<string, VisualIdentity>> = Object.freeze({
  ...PROGRESSION_VISUALS, ...IMPACT_VISUALS, ...MILESTONE_VISUALS, ...COLLECTIVE_VISUALS,
  ...Object.fromEntries(Object.entries(SPECIALIZATION_VISUALS).map(([id,v])=>[`terrain_specialization:${id}`,v])),
  ...Object.fromEntries(Object.entries(COLLECTION_VISUALS).map(([id,v])=>[`engagement_collection:${id}`,v])),
  ...Object.fromEntries(Object.entries(TERRITORIAL_VISUALS).map(([id,v])=>[`territorial_legend:${id}`,v])),
});

export function getBadgeVisualIdentity(id: string): VisualIdentity | null {
  return Object.prototype.hasOwnProperty.call(identities,id) ? identities[id]! : null;
}

type EvolvingScale = "participant" | "gem" | "exploration" | "atmosphere" | "learning" | "cartography" | "collection";
const gradeNames = {
  participant: ["Premier pas","Engagement","Constance","Persévérance","Fidélité","Pilier terrain"],
  gem: ["Jaspe","Améthyste","Saphir","Rubis","Émeraude","Opale"],
  exploration: ["Éclaireur local","Arpenteur","Repéreur","Explorateur confirmé","Explorateur expérimenté","Maître des lieux"],
  atmosphere: ["Brise","Horizon","Azur","Aurore","Zénith","Éden"],
  learning: ["Découverte","Compréhension","Consolidation","Approfondissement"],
  cartography: ["Premier tracé","Repère","Tracé confirmé","Relevé expérimenté","Atlas","Référence cartographique"],
  collection: [],
} as const satisfies Record<EvolvingScale, readonly string[]>;

export function badgeGradeLabel(scale: GamificationBadgeScale, rank: number): string {
  if (!Number.isSafeInteger(rank) || rank < 1) throw new RangeError("Invalid visual grade");
  if (scale === "mohs" || scale === "territorial" || scale === "one_shot" || scale === "legacy") {
    throw new Error("Grade label belongs to its specific owner");
  }
  const names: readonly string[] = gradeNames[scale];
  return names[rank-1] ?? (names.length ? `${names.at(-1)} ${rank-names.length+1}` : `Grade ${rank}`);
}

/** Grade materials are presentation only. Unacquired emblems keep their mission. */
const genericMaterials = ["stone","bronze","silver","gold","emerald","opal"] as const;
const gemMaterials = ["jasper","amethyst","sapphire","ruby","emerald","opal"] as const;
const mohsMaterials = ["talc","gypsum","calcite","fluorite","apatite","orthoclase","quartz","topaz","corundum","diamond"] as const;
export type BadgeMaterial = "locked" | typeof genericMaterials[number] | typeof gemMaterials[number] | typeof mohsMaterials[number];

export function badgeMaterial(rank: number | undefined, acquired: boolean, missionId?: string): BadgeMaterial {
  if (!acquired) return "locked";
  if (rank === undefined) {
    if (missionId?.startsWith("spogomi_")) {
      if (missionId.endsWith("_bronze")) return "bronze";
      if (missionId.endsWith("_silver")) return "silver";
      if (missionId.endsWith("_gold")) return "gold";
    }
    return "gold";
  }
  if (!Number.isSafeInteger(rank) || rank < 1) throw new RangeError("Invalid visual grade");
  const scale = missionId ? getBadgeVisualIdentity(missionId)?.scale : undefined;
  const materials = scale === "gem" ? gemMaterials : scale === "mohs" ? mohsMaterials : genericMaterials;
  return materials[Math.min(rank-1,materials.length-1)]!;
}
