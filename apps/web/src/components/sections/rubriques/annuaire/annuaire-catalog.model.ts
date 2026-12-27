import { projectPublicEntity, type CanonicalPublicEntityRef, type CanonicalPublicEntityProjection } from "@/lib/partners/public-entity-projection";
import { PARIS_CLEANWALK_ACTORS, isSafeHttpUrl, isPrivateOrUnauthorizedInviteUrl, type ParticipationModality } from "@/lib/partners/paris-cleanwalk-network";
import { PARIS_PUBLIC_CLEANLINESS_DATASET, type PublicCleanlinessOrganizationNode } from "@/lib/partners/public-cleanliness-organization";
import { distanceToParisArrondissementKm, type ParisArrondissement } from "@/lib/geo/paris-arrondissements";
import { buildGeoNetworkEntities, VERIFIED_PRINCIPAL_LOCATIONS, isInFranceMetropolitaine } from "./annuaire-geo-network.model";
import { getAnnuairePublicDestination, isNationalAnnuaireEntry, matchesAnnuaireEngagementDomain, matchesAnnuaireSearch, normalizeAnnuaireSearchText, tokenizeAnnuaireSearchQuery, formatAnnuaireCoverage, type EnrichedAnnuaireEntry } from "./annuaire-helpers";
import { getNetworkPublicLogo } from "@/lib/partners/public-network-identity-media";
import type { ContributionType, EngagementDomainFilter, ZoneFilter } from "./annuaire-filters";
import { PUBLIC_WASTE_CHAIN_STAGES } from "./public-waste-chain.model";

export const CATALOG_FAMILIES = {
  association:["Association","Association"], collectif:["Collectif","Collective"],
  entreprise:["Entreprise","Company"], commerce:["Commerce","Business"],
  eco_organisme:["Éco-organisme","EPR organization"], provider:["Opérateur / prestataire","Service provider"],
  institution:["Collectivité / institution","Public institution"], public_service:["Service public","Public service"],
  school:["Établissement scolaire","School"], platform:["Plateforme numérique","Digital platform"],
  event:["Programme / réseau événementiel","Event programme / network"],
} as const;
type Family = keyof typeof CATALOG_FAMILIES;
type Origin = "all"|"featured"|"published"|"editorial";
type Scope = "all"|"paris"|"regional"|"national"|"unknown";
type Relation = "all"|"support"|"collaboration"|"contribution";
type Sort = "relevance"|"name"|"distance"|"connections";
type Stage = typeof PUBLIC_WASTE_CHAIN_STAGES[number]["id"];
type ProjectedDirectoryEntry = CanonicalPublicEntityProjection["directoryEntry"];
export type CatalogPreferences = {
  family:Family|"all"; origin:Origin; scope:Scope; participation:ParticipationModality|"all";
  stage:Stage|"all"; relation:Relation; sort:Sort; layout:"grid"|"list";
};
export const DEFAULT_CATALOG_PREFERENCES:CatalogPreferences = {family:"all",origin:"all",scope:"all",participation:"all",stage:"all",relation:"all",sort:"relevance",layout:"grid"};
export type CatalogRow = {
  key:string; ref:CanonicalPublicEntityRef; projection:CanonicalPublicEntityProjection;
  family:Family; featured:boolean; published:boolean; territoryLabel:string; districts:number[];
  scope:Exclude<Scope,"all">; mapId:string|null; canLocate:boolean; distanceKm:number|null;
  neighbourCount:number|null; logo:ReturnType<typeof getNetworkPublicLogo>;
  destination:string|null; summary:string; searchFields:string[];
};
const ECO_ORGANISMS = new Set(["asso-megots-alcome","eco-organisme-citeo"]);

export function isCatalogInstitution(node:PublicCleanlinessOrganizationNode):boolean {
  if (["person","position","profession","team"].includes(node.kind)) return false;
  if(node.id==="private-collectors") return false;
  if(node.kind==="unit") return Boolean(node.publicContact||node.directoryId||node.networkActorId||node.service==="provider");
  return true;
}
function familyOf(p:CanonicalPublicEntityProjection):Family {
  const {publicActor:actor,institution:node,directoryEntry:entry}=p;
  if(ECO_ORGANISMS.has(node?.id??actor?.id??entry?.id??""))return "eco_organisme";
  if(node?.kind==="city"||actor?.category==="collectivite_mairie")return "institution";
  if(node?.kind==="provider")return "provider";
  if(node)return "public_service";
  const actorFamily = actor?.category && ACTOR_FAMILIES[actor.category];
  if(actorFamily)return actorFamily;
  const entryFamily = entry?.kind && ENTRY_FAMILIES[entry.kind];
  if(entryFamily)return entryFamily;
  return "association";
}
const ACTOR_FAMILIES: Partial<Record<string, Family>> = {
  collectivite_mairie:"institution", plateforme_mise_en_relation:"platform",
  etablissement_enseignement:"school", entreprise_rse:"entreprise", reseau_evenement:"event",
};
const ENTRY_FAMILIES: Partial<Record<string, Family>> = {
  etablissement_enseignement:"school", commerce:"commerce", entreprise:"entreprise",
  groupe_parole:"collectif", evenement:"event",
};
function keyOf(p:CanonicalPublicEntityProjection):string {
  const id=p.identity;
  return id.annuaireEntryId ? "directory:"+id.annuaireEntryId : id.networkActorId ? "network:"+id.networkActorId : "institution:"+id.institutionId;
}
export function resolveCatalogEntity(ref:CanonicalPublicEntityRef, entries:readonly EnrichedAnnuaireEntry[]) {
  const projected=projectPublicEntity(ref);
  const id=ref.annuaireEntryId??projected?.identity.annuaireEntryId;
  const published=id?entries.find(e=>e.id===id&&e.provenance==="published_partner"):undefined;
  return published?.provenance==="published_partner"?projectPublicEntity({...ref,annuaireEntryId:published.id},published):projected;
}
function safeDestination(...urls:(string|undefined|null)[]):string|null {
  return urls.find((url):url is string=>Boolean(url&&isSafeHttpUrl(url)&&!isPrivateOrUnauthorizedInviteUrl(url)))??null;
}

export function buildAnnuaireCatalog(entries:EnrichedAnnuaireEntry[],target:ParisArrondissement|null):{rows:CatalogRow[];unresolved:number} {
  const geos=buildGeoNetworkEntities(entries,entries);
  const projections=new Map<string,{ref:CanonicalPublicEntityRef;p:CanonicalPublicEntityProjection}>();
  let unresolved=0;
  const add=(ref:CanonicalPublicEntityRef)=>{
    const p=resolveCatalogEntity(ref,entries);
    if(!p){unresolved++;return;}
    const key=keyOf(p),previous=projections.get(key);
    if(previous){
      const a=previous.p.identity,b=p.identity;
      if(a.annuaireEntryId!==b.annuaireEntryId||a.networkActorId!==b.networkActorId||a.institutionId!==b.institutionId)unresolved++;
      return;
    }
    projections.set(key,{ref,p});
  };
  entries.forEach(e=>add({annuaireEntryId:e.id}));
  PARIS_CLEANWALK_ACTORS.forEach(a=>add({networkActorId:a.id}));
  PARIS_PUBLIC_CLEANLINESS_DATASET.nodes.filter(isCatalogInstitution).forEach(n=>add({institutionId:n.id}));
  const rows=[...projections.entries()].map(([key,projection])=>buildCatalogRow(key,projection.ref,projection.p,geos,target));
  return {rows,unresolved};
}

function geoMatchesProjection(geo:ReturnType<typeof buildGeoNetworkEntities>[number], p:CanonicalPublicEntityProjection):boolean {
  const identity=p.identity;
  const matchesAnnuaire=Boolean(identity.annuaireEntryId&&geo.annuaireEntryId===identity.annuaireEntryId);
  const matchesActor=Boolean(identity.networkActorId&&geo.networkActorId===identity.networkActorId);
  return (matchesAnnuaire||matchesActor)&&geo.networkActorId===identity.networkActorId;
}

function districtsForProjection(entry:ProjectedDirectoryEntry, actor:CanonicalPublicEntityProjection["publicActor"], node:CanonicalPublicEntityProjection["institution"], national:boolean):number[] {
  const entryDistricts=entry&&!national?entry.coveredArrondissements:[];
  const institutionDistricts=(node?.territoryIds??[]).flatMap(id=>{
    const match=/^Paris:(\d+)$/.exec(id);
    return match?[Number(match[1])]:[];
  });
  return [...new Set([...entryDistricts,...(actor?.parisZone.arrondissements??[]),...institutionDistricts])].sort((a,b)=>a-b);
}

function territoryForProjection(entry:ProjectedDirectoryEntry, actor:CanonicalPublicEntityProjection["publicActor"], node:CanonicalPublicEntityProjection["institution"], districts:number[]):string {
  const candidates=[entry?formatAnnuaireCoverage(entry):null,actor?.parisZone.label,node?.territoryIds.length?"Paris · "+districts.join(", "):null];
  return candidates.filter(Boolean).filter((value,index,all)=>all.indexOf(value)===index).join(" · ");
}

function scopeForProjection(entry:ProjectedDirectoryEntry, actor:CanonicalPublicEntityProjection["publicActor"], national:boolean, districts:number[], territoryLabel:string):CatalogRow["scope"] {
  if(national)return "national";
  if(normalizeAnnuaireSearchText(territoryLabel).includes("ile de france"))return "regional";
  const localParis=entry?.scope==="local"&&normalizeAnnuaireSearchText(entry.location).startsWith("paris");
  return districts.length||actor?.parisZone.isIntramuros||localParis?"paris":"unknown";
}

function canLocateProjection(geo:ReturnType<typeof buildGeoNetworkEntities>[number]|undefined, entry:ProjectedDirectoryEntry):boolean {
  return Boolean(geo?.coords&&geo.addressStatus!=="contradictory"&&isInFranceMetropolitaine(geo.coords.lat,geo.coords.lng)&&(Object.hasOwn(VERIFIED_PRINCIPAL_LOCATIONS,geo.id)||entry?.coordinatesSource==="verified"));
}

function catalogSearchFields(p:CanonicalPublicEntityProjection, territoryLabel:string, geo:ReturnType<typeof buildGeoNetworkEntities>[number]|undefined):string[] {
  const {directoryEntry:entry,publicActor:actor,institution:node}=p;
  return [p.identity.name,entry?.name,entry?.legalIdentity,entry?.description,node?.name,node?.description,...(node?.searchTerms??[]),actor?.name,...(actor?.activities??[]),actor?.equipmentAvailability.summary,...(actor?.equipmentAvailability.items??[]),territoryLabel,geo?.publicAddressLabel,entry?.associationProfile?.mission,...(entry?.tags??[]),...(entry?.associationProfile?.recurringNeeds??[])].filter((value):value is string=>typeof value==="string").map(normalizeAnnuaireSearchText);
}

function buildCatalogRow(key:string,ref:CanonicalPublicEntityRef,p:CanonicalPublicEntityProjection,geos:ReturnType<typeof buildGeoNetworkEntities>,target:ParisArrondissement|null):CatalogRow {
  const {directoryEntry:entry,publicActor:actor,institution:node}=p;
  const geo=geos.find(item=>geoMatchesProjection(item,p));
  const national=Boolean(entry&&isNationalAnnuaireEntry(entry));
  const districts=districtsForProjection(entry,actor,node,national);
  const territoryLabel=territoryForProjection(entry,actor,node,districts);
  const canLocate=canLocateProjection(geo,entry);
  return {
    key,ref,projection:p,family:familyOf(p),featured:Boolean(entry?.isFeatured),published:entry?.provenance==="published_partner",
    territoryLabel,districts,scope:scopeForProjection(entry,actor,national,districts,territoryLabel),mapId:geo?.id??null,canLocate,
    distanceKm:canLocate&&geo?.coords&&target?distanceToParisArrondissementKm(geo.coords.lat,geo.coords.lng,target):null,
    neighbourCount:actor?geo?.indicators.documentedNeighborsCount??null:null,
    logo:getNetworkPublicLogo(p.identity.networkActorId??p.identity.annuaireEntryId??p.identity.institutionId),
    destination:safeDestination(entry?getAnnuairePublicDestination(entry)?.url:undefined,actor?.officialWebsite,p.institutionalContact?.url),
    summary:entry?.description??node?.description??actor?.activities[0]??"",searchFields:catalogSearchFields(p,territoryLabel,geo),
  };
}
type SharedFilters={searchTerm:string;engagementDomain:EngagementDomainFilter;filterContribution:ContributionType|"all";zoneFilter:ZoneFilter;targetArrondissement:ParisArrondissement|null};
function matchesCleanMyMapRelation(row:CatalogRow,filter:Relation):boolean {
  if(filter==="all")return true;
  if(row.projection.identity.networkActorId==="cleanmymap")return false;
  return row.projection.relations.some(rel=>{
    if(rel.relationType==="collaboration_programmee"||rel.source.certainty!=="verifie")return false;
    if(rel.sourceId!=="cleanmymap"&&rel.targetId!=="cleanmymap")return false;
    if(filter==="support")return rel.relationType==="soutien_rse"&&rel.targetId==="cleanmymap";
    if(filter==="contribution")return rel.relationType==="action_commune"&&Boolean(rel.operations?.length);
    return rel.relationType==="partenariat"||rel.relationType==="action_commune"||rel.relationType==="appui_logistique";
  });
}
function contributionMatches(row:CatalogRow,filter:SharedFilters["filterContribution"]):boolean{
  if(filter==="all")return true;
  const {directoryEntry:entry,publicActor:actor}=row.projection;
  if(entry?.contributionTypes.includes(filter))return true;
  if(filter==="materiel")return actor?.equipmentAvailability.status==="fournit_materiel"&&actor.equipmentAvailability.certainty==="verifie";
  if(filter==="financement")return Boolean(actor?.roles.includes("financeur"));
  if(filter==="communication")return Boolean(actor?.roles.includes("relais"));
  return false;
}
export function filterAnnuaireCatalog(rows:readonly CatalogRow[],shared:SharedFilters,prefs:CatalogPreferences,locale:"fr"|"en"):CatalogRow[]{
  const terms=tokenizeAnnuaireSearchQuery(shared.searchTerm);
  const result=rows.filter(row=>matchesCatalogRow(row,terms,shared,prefs));
  const alpha=(a:CatalogRow,b:CatalogRow)=>a.projection.identity.name.localeCompare(b.projection.identity.name,locale)||a.key.localeCompare(b.key);
  const relevance=(row:CatalogRow)=>terms.length?terms.filter(term=>normalizeAnnuaireSearchText(row.projection.identity.name).includes(term)).length:0;
  return result.sort((a,b)=>{
    if(prefs.sort==="name")return alpha(a,b);
    if(prefs.sort==="distance")return (a.distanceKm??Infinity)-(b.distanceKm??Infinity)||alpha(a,b);
    if(prefs.sort==="connections")return (b.neighbourCount??-1)-(a.neighbourCount??-1)||alpha(a,b);
    return relevance(b)-relevance(a)||Number(b.featured)-Number(a.featured)||alpha(a,b);
  });
}

function matchesCatalogRow(row:CatalogRow,terms:string[],shared:SharedFilters,prefs:CatalogPreferences):boolean {
  return matchesCatalogSearch(row,terms)&&matchesCatalogIdentity(row,prefs)
    &&matchesCatalogEngagement(row,shared.engagementDomain)
    &&contributionMatches(row,shared.filterContribution)
    &&matchesCatalogZone(row,shared)
    &&matchesCatalogParticipation(row,prefs.participation)
    &&matchesCatalogStage(row,prefs.stage)
    &&matchesCleanMyMapRelation(row,prefs.relation);
}

function matchesCatalogSearch(row:CatalogRow,terms:string[]):boolean {
  if(terms.length===0)return true;
  const entry=row.projection.directoryEntry;
  return terms.every(term=>row.searchFields.some(field=>field.includes(term))||(entry&&matchesAnnuaireSearch(entry,[term])));
}

function matchesCatalogIdentity(row:CatalogRow,prefs:CatalogPreferences):boolean {
  if(prefs.family!=="all"&&row.family!==prefs.family)return false;
  if(prefs.origin==="featured"&&!row.featured)return false;
  if(prefs.origin==="published"&&!row.published)return false;
  if(prefs.origin==="editorial"&&row.published)return false;
  return prefs.scope==="all"||row.scope===prefs.scope;
}

function matchesCatalogEngagement(row:CatalogRow,domain:EngagementDomainFilter):boolean {
  if(domain==="all")return true;
  const entry=row.projection.directoryEntry;
  return entry?matchesAnnuaireEngagementDomain(entry,domain):domain==="unclassified";
}

function matchesCatalogZone(row:CatalogRow,shared:SharedFilters):boolean {
  if(shared.zoneFilter==="nearby")return matchesNearbyZone(row,shared.targetArrondissement);
  if(typeof shared.zoneFilter==="number")return row.districts.includes(shared.zoneFilter);
  return true;
}

function matchesNearbyZone(row:CatalogRow,target:ParisArrondissement|null):boolean {
  if(target===null||row.scope==="national")return false;
  return row.districts.includes(target)||(row.distanceKm!==null&&row.distanceKm<=4.5);
}

function matchesCatalogParticipation(row:CatalogRow,filter:CatalogPreferences["participation"]):boolean {
  if(filter==="all")return true;
  return Boolean(row.projection.publicActor?.participationModalities.includes(filter));
}

function matchesCatalogStage(row:CatalogRow,stage:CatalogPreferences["stage"]):boolean {
  if(stage==="all")return true;
  const node=row.projection.institution;
  return Boolean(node&&PUBLIC_WASTE_CHAIN_STAGES.some(item=>item.id===stage&&item.ids.some(id=>id===node.id)));
}
