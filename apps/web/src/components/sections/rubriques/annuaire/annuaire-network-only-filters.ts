import type { AnnuaireLogic } from "./use-annuaire-logic";
import type { GeoNetworkEntity } from "./annuaire-geo-network.model";
import { normalizeAnnuaireSearchText, tokenizeAnnuaireSearchQuery } from "./annuaire-helpers";

type Filters = Pick<AnnuaireLogic, "searchTerm" | "filterKind" | "filterContribution" | "engagementDomain" | "zoneFilter" | "targetArrondissement">;

/** Network-only actors have a different schema. Never invent missing
 * legal classifications, domain declarations or proximity. */
export function matchesNetworkOnlyFilters(entity: GeoNetworkEntity, filters: Filters): boolean {
  const actor = entity.networkActor;
  if (!actor || entity.entry) return false;
  const text = normalizeAnnuaireSearchText([actor.name, actor.parisZone.label, ...actor.activities].join(" "));
  if (!tokenizeAnnuaireSearchQuery(filters.searchTerm).every(term => text.includes(term))) return false;
  if (!matchesNetworkKind(actor.category, filters.filterKind)) return false;
  if (filters.engagementDomain !== "all" && filters.engagementDomain !== "unclassified") return false;
  if (!matchesNetworkContribution(actor, filters.filterContribution)) return false;
  if (filters.zoneFilter === "nearby") return false;
  if (typeof filters.zoneFilter === "number" && !actor.parisZone.arrondissements.includes(filters.zoneFilter)) return false;
  return true;
}

function matchesNetworkKind(category: string, filter: Filters["filterKind"]): boolean {
  if (filter === "all") return true;
  const allowed: Partial<Record<string, Filters["filterKind"][]>> = {
    association_locale: ["association", "groupe_parole"],
    entreprise_rse: ["entreprise"],
    reseau_evenement: ["evenement"],
    etablissement_enseignement: ["etablissement_enseignement"],
  };
  return allowed[category]?.includes(filter) ?? false;
}

function matchesNetworkContribution(
  actor: NonNullable<GeoNetworkEntity["networkActor"]>,
  filter: Filters["filterContribution"],
): boolean {
  if (filter === "all") return true;
  if (filter === "materiel") return actor.equipmentAvailability.status === "fournit_materiel"
    && actor.equipmentAvailability.certainty === "verifie";
  if (filter === "financement") return actor.roles.includes("financeur");
  if (filter === "communication") return actor.roles.includes("relais");
  return false;
}
