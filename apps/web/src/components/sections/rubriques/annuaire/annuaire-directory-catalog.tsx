"use client";

import { useMemo } from "react";
import { LayoutGrid, List } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmField } from "@/components/ui/cmm-field";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { PARIS_ARRONDISSEMENTS, type ParisArrondissement } from "@/lib/geo/paris-arrondissements";
import { PARTICIPATION_MODALITY_LABELS } from "@/lib/partners/paris-cleanwalk-network";
import type { CanonicalPublicEntityRef } from "@/lib/partners/public-entity-projection";
import { ACTOR_CARDS_PAGE_SIZE, CONTRIBUTION_FILTERS, ENGAGEMENT_DOMAIN_FILTERS, type ZoneFilter, type EngagementDomainFilter, type ContributionType } from "./annuaire-filters";
import { CATALOG_FAMILIES, DEFAULT_CATALOG_PREFERENCES, buildAnnuaireCatalog, filterAnnuaireCatalog, type CatalogPreferences } from "./annuaire-catalog.model";
import { AnnuairePartnerList } from "./annuaire-partner-list";
import { PUBLIC_WASTE_CHAIN_STAGES } from "./public-waste-chain.model";
import type { AnnuaireLogic } from "./use-annuaire-logic";

type Props = {
  logic: AnnuaireLogic;
  fr: boolean;
  preferences: CatalogPreferences;
  onPreferences: (value: CatalogPreferences) => void;
  onOpenProfile: (ref: CanonicalPublicEntityRef) => void;
  onMap?: (id: string) => void;
  onInstitution?: (id: string) => void;
};
type PreferenceSetter = <K extends keyof CatalogPreferences>(key: K, value: CatalogPreferences[K]) => void;

export function AnnuaireDirectoryCatalog({ logic, fr, preferences, onPreferences, onOpenProfile, onMap, onInstitution }: Props) {
  const { enrichedEntries, targetArrondissement, searchTerm, setSearchTerm, engagementDomain, setEngagementDomain, filterContribution, setFilterContribution, zoneFilter, setZoneFilter, actorCardsPage, setActorCardsPage, resetFilters } = logic;
  const catalog = useMemo(() => buildAnnuaireCatalog(enrichedEntries, targetArrondissement), [enrichedEntries, targetArrondissement]);
  const filtered = useMemo(() => filterAnnuaireCatalog(catalog.rows, { searchTerm, engagementDomain, filterContribution, zoneFilter, targetArrondissement }, preferences, fr ? "fr" : "en"), [catalog, searchTerm, engagementDomain, filterContribution, zoneFilter, targetArrondissement, preferences, fr]);
  const totalPages = Math.ceil(filtered.length / ACTOR_CARDS_PAGE_SIZE);
  const page = Math.max(1, Math.min(actorCardsPage, totalPages || 1));
  const set: PreferenceSetter = (key, value) => {
    onPreferences({ ...preferences, [key]: value });
    if (key !== "layout") setActorCardsPage(1);
  };
  const reset = () => {
    resetFilters();
    onPreferences({ ...DEFAULT_CATALOG_PREFERENCES, layout: preferences.layout });
  };
  const hasFilter = Boolean(searchTerm || engagementDomain !== "all" || filterContribution !== "all" || zoneFilter !== "all"
    || preferences.family !== "all" || preferences.origin !== "all" || preferences.scope !== "all"
    || preferences.participation !== "all" || preferences.stage !== "all" || preferences.relation !== "all");
  return <div data-testid="annuaire-catalog" className="min-w-0 space-y-4">
    <CmmCard tone="slate" variant="outlined" className="space-y-3">
      <CmmField label={fr ? "Rechercher une structure" : "Search for an organization"}>
        <input type="search" className="cmm-input w-full" placeholder={fr ? "Nom, activité, compétence, territoire..." : "Name, activity, service, territory..."} value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
      </CmmField>
      <PrimaryCatalogFilters fr={fr} preferences={preferences} set={set} engagementDomain={engagementDomain} setEngagementDomain={setEngagementDomain} zoneFilter={zoneFilter} setZoneFilter={setZoneFilter} targetArrondissement={targetArrondissement} setActorCardsPage={setActorCardsPage} />
      <AdvancedCatalogFilters fr={fr} preferences={preferences} set={set} filterContribution={filterContribution} setFilterContribution={setFilterContribution} setActorCardsPage={setActorCardsPage} />
      <CatalogOriginFilters fr={fr} preferences={preferences} set={set} hasFilter={hasFilter} onReset={reset} />
    </CmmCard>
    <CatalogToolbar fr={fr} preferences={preferences} set={set} resultCount={filtered.length} totalCount={catalog.rows.length} targetArrondissement={targetArrondissement} />
    <CatalogResults fr={fr} rows={filtered} unresolved={catalog.unresolved} page={page} totalPages={totalPages} preferences={preferences} setActorCardsPage={setActorCardsPage} onMap={onMap} onOpenProfile={onOpenProfile} onInstitution={onInstitution} onReset={reset} />
  </div>;
}

function PrimaryCatalogFilters({ fr, preferences, set, engagementDomain, setEngagementDomain, zoneFilter, setZoneFilter, targetArrondissement, setActorCardsPage }: {
  fr: boolean; preferences: CatalogPreferences; set: PreferenceSetter; engagementDomain: EngagementDomainFilter;
  setEngagementDomain: (value: EngagementDomainFilter) => void; zoneFilter: ZoneFilter;
  setZoneFilter: (value: ZoneFilter) => void; targetArrondissement: ParisArrondissement | null; setActorCardsPage: (page: number) => void;
}) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    <CmmField label={fr ? "Type de structure" : "Structure type"}><select className="cmm-input w-full" value={preferences.family} onChange={(event) => set("family", event.target.value as CatalogPreferences["family"])}><option value="all">{fr ? "Toutes les structures" : "All organizations"}</option>{Object.entries(CATALOG_FAMILIES).map(([id, label]) => <option key={id} value={id}>{label[fr ? 0 : 1]}</option>)}</select></CmmField>
    <CmmField label={fr ? "Domaine d'engagement" : "Engagement domain"}><select className="cmm-input w-full" value={engagementDomain} onChange={(event) => { setEngagementDomain(event.target.value as EngagementDomainFilter); setActorCardsPage(1); }}>{ENGAGEMENT_DOMAIN_FILTERS.map((option) => <option key={option.value} value={option.value}>{fr ? option.label : option.englishLabel}</option>)}</select></CmmField>
    <CmmField label={fr ? "Arrondissement couvert" : "District covered"}><select className="cmm-input w-full" value={String(zoneFilter)} onChange={(event) => { const value = event.target.value; setZoneFilter(value === "all" || value === "nearby" ? value as ZoneFilter : Number(value) as ParisArrondissement); setActorCardsPage(1); }}><option value="all">{fr ? "Tous les territoires" : "All territories"}</option>{targetArrondissement ? <option value="nearby">{fr ? "Proches de mon arrondissement" : "Near my district"}</option> : null}{PARIS_ARRONDISSEMENTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></CmmField>
  </div>;
}

function AdvancedCatalogFilters({ fr, preferences, set, filterContribution, setFilterContribution, setActorCardsPage }: {
  fr: boolean; preferences: CatalogPreferences; set: PreferenceSetter; filterContribution: ContributionType | "all";
  setFilterContribution: (value: ContributionType | "all") => void; setActorCardsPage: (page: number) => void;
}) {
  return <CmmDisclosure size="sm" summary={fr ? "Filtres supplémentaires" : "More filters"}>
    <div className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-3">
      <CmmField label={fr ? "Portée documentée" : "Documented scope"}><select className="cmm-input w-full" value={preferences.scope} onChange={(event) => set("scope", event.target.value as CatalogPreferences["scope"])}><option value="all">{fr ? "Toutes" : "All"}</option><option value="paris">Paris</option><option value="regional">Île-de-France</option><option value="national">{fr ? "Nationale" : "National"}</option><option value="unknown">{fr ? "Non renseignée" : "Not provided"}</option></select></CmmField>
      <CmmField label={fr ? "Contributions déclarées ou repérées" : "Declared or documented contributions"}><select className="cmm-input w-full" value={filterContribution} onChange={(event) => { setFilterContribution(event.target.value as ContributionType | "all"); setActorCardsPage(1); }}>{CONTRIBUTION_FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></CmmField>
      <CmmField label={fr ? "Filière de déchets" : "Waste stream"}><select className="cmm-input w-full" value={preferences.stage} onChange={(event) => set("stage", event.target.value as CatalogPreferences["stage"])}><option value="all">{fr ? "Toutes" : "All"}</option>{PUBLIC_WASTE_CHAIN_STAGES.map((stage) => <option key={stage.id} value={stage.id}>{stage.label[fr ? 0 : 1]}</option>)}</select></CmmField>
      <CmmField label={fr ? "Modalités de participation" : "Participation"}><select className="cmm-input w-full" value={preferences.participation} onChange={(event) => set("participation", event.target.value as CatalogPreferences["participation"])}><option value="all">{fr ? "Toutes" : "All"}</option>{Object.entries(PARTICIPATION_MODALITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></CmmField>
      <CmmField label={fr ? "Relation avec CleanMyMap" : "Relationship with CleanMyMap"} hint={fr ? "Uniquement les preuves publiques vérifiées du registre ; absence de résultat ne signifie pas absence de relation." : "Only verified public registry evidence; no result does not prove no relationship."}><select className="cmm-input w-full" value={preferences.relation} onChange={(event) => set("relation", event.target.value as CatalogPreferences["relation"])}><option value="all">{fr ? "Toutes" : "All"}</option><option value="support">{fr ? "Soutien documenté" : "Documented support"}</option><option value="collaboration">{fr ? "Collaboration documentée" : "Documented collaboration"}</option><option value="contribution">{fr ? "Opération commune prouvée" : "Proven joint operation"}</option></select></CmmField>
    </div>
  </CmmDisclosure>;
}

function CatalogOriginFilters({ fr, preferences, set, hasFilter, onReset }: { fr: boolean; preferences: CatalogPreferences; set: PreferenceSetter; hasFilter: boolean; onReset: () => void }) {
  const origins = [["all", "Toutes", "All"], ["featured", "À la une", "Featured"], ["published", "Fiches publiées", "Published profiles"], ["editorial", "Ressources éditoriales", "Editorial resources"]] as const;
  return <div className="space-y-2">
    <div role="group" aria-label={fr ? "Sélection des fiches" : "Profile selection"} className="flex flex-wrap gap-2">{origins.map(([value, label, english]) => <CmmButton key={value} type="button" size="sm" tone={preferences.origin === value ? "primary" : "tertiary"} variant="pill" ariaPressed={preferences.origin === value} onClick={() => set("origin", value)}>{fr ? label : english}</CmmButton>)}</div>
    {hasFilter ? <CmmButton type="button" size="sm" tone="tertiary" variant="ghost" onClick={onReset}>{fr ? "Réinitialiser les filtres" : "Reset filters"}</CmmButton> : null}
  </div>;
}

function CatalogToolbar({ fr, preferences, set, resultCount, totalCount, targetArrondissement }: {
  fr: boolean; preferences: CatalogPreferences; set: PreferenceSetter; resultCount: number; totalCount: number; targetArrondissement: ParisArrondissement | null;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <p role="status" aria-live="polite" className="text-sm font-semibold cmm-text-primary">{resultCount} / {totalCount} {fr ? "structures référencées" : "listed organizations"}</p>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-xs cmm-text-secondary">{fr ? "Trier par" : "Sort by"}<select className="cmm-input" value={preferences.sort} onChange={(event) => set("sort", event.target.value as CatalogPreferences["sort"])}><option value="relevance">{fr ? "Pertinence" : "Relevance"}</option><option value="name">{fr ? "Nom (A-Z)" : "Name (A-Z)"}</option>{targetArrondissement ? <option value="distance">{fr ? "Distance à mon arrondissement" : "Distance to my district"}</option> : null}<option value="connections">{fr ? "Voisins documentés" : "Documented neighbours"}</option></select></label>
      <div role="group" aria-label={fr ? "Mode de présentation" : "Display mode"} className="flex gap-1">
        <CmmButton type="button" tone={preferences.layout === "grid" ? "primary" : "tertiary"} size="sm" ariaLabel={fr ? "Grille" : "Grid"} ariaPressed={preferences.layout === "grid"} onClick={() => set("layout", "grid")}><LayoutGrid size={17} aria-hidden="true" /></CmmButton>
        <CmmButton type="button" tone={preferences.layout === "list" ? "primary" : "tertiary"} size="sm" ariaLabel={fr ? "Liste" : "List"} ariaPressed={preferences.layout === "list"} onClick={() => set("layout", "list")}><List size={17} aria-hidden="true" /></CmmButton>
      </div>
    </div>
  </div>;
}

function CatalogResults({ fr, rows, unresolved, page, totalPages, preferences, setActorCardsPage, onMap, onOpenProfile, onInstitution, onReset }: {
  fr: boolean; rows: ReturnType<typeof filterAnnuaireCatalog>; unresolved: number; page: number; totalPages: number;
  preferences: CatalogPreferences; setActorCardsPage: (page: number) => void; onMap?: (id: string) => void;
  onOpenProfile: (ref: CanonicalPublicEntityRef) => void; onInstitution?: (id: string) => void; onReset: () => void;
}) {
  return <>
    {unresolved ? <p role="status" className="text-xs cmm-text-warning">{fr ? "Certaines correspondances d'identité ne sont pas établies. Le catalogue peut être partiel." : "Some identity links are unresolved. The catalogue may be incomplete."}</p> : null}
    {rows.length ? <AnnuairePartnerList fr={fr} rows={rows.slice((page - 1) * ACTOR_CARDS_PAGE_SIZE, page * ACTOR_CARDS_PAGE_SIZE)} currentPage={page} totalPages={totalPages} onPageChange={setActorCardsPage} onFocusMap={onMap} onOpenProfile={onOpenProfile} onOpenInstitution={onInstitution} layout={preferences.layout} /> : <CmmCard tone="slate" variant="outlined"><p className="cmm-text-primary">{fr ? "Aucune structure ne correspond aux filtres." : "No organization matches the filters."}</p><CmmButton type="button" tone="secondary" onClick={onReset}>{fr ? "Réinitialiser" : "Reset"}</CmmButton></CmmCard>}
  </>;
}
