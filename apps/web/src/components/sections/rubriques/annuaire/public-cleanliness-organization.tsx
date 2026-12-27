"use client";

import { useRef, useState, type Ref } from "react";
import { PublicCleanlinessCoverageTable } from "./public-cleanliness-coverage-table";
import { PublicCleanlinessNeedPanel } from "./public-cleanliness-need-panel";
import type { PublicCleanlinessNeed } from "@/lib/partners/public-cleanliness-needs";
import { getArrondissementCityOptions, getArrondissementMunicipalLabel, type ArrondissementCity } from "@/lib/geo/paris-arrondissements";
import { CmmSectionGroup } from "@/components/ui/cmm-section";
import { PublicCleanlinessDetailsPanel } from "./public-cleanliness-details-panel";
import { PublicCleanlinessTreePanel } from "./public-cleanliness-tree-panel";
import { usePublicCleanlinessSelection, type PublicCleanlinessNavigation } from "./use-public-cleanliness-selection";
import { usePublicCleanlinessOrganizationModel } from "./use-public-cleanliness-organization-model";
export type { PublicCleanlinessNavigation } from "./use-public-cleanliness-selection";
import {
  getPublicCleanlinessCityDataset,
  PUBLIC_CLEANLINESS_CITY_DATASETS,
  type PublicCleanlinessCityDatasets,
  type PublicCleanlinessFilters,
  type PublicCleanlinessOrganizationNode,
  type PublicCleanlinessOrganizationRelation,
} from "@/lib/partners/public-cleanliness-organization";

const COPY = {
  fr: {
    eyebrow: "Référentiel institutionnel sourcé · Paris documenté en premier",
    title: "Organisation des services publics",
    intro: "Trouvez les interlocuteurs utiles et explorez les responsabilités des services publics.",
    types: "Types", typesBody: "Organisation et unité administrative ; poste/fonction, métier, équipe et personne sont des catégories distinctes. Les agents de terrain sont représentés par métier, sauf fonctions nominatives publiquement attestées et pertinentes.",
    scope: "Périmètre", scopeBody: "Employeur juridique, unité de rattachement et territoire d’intervention sont distingués. Une unité mutualisée n’apparaît qu’une fois avec plusieurs territoires.",
    relations: "Relations", relationsBody: "Seul le rattachement hiérarchique construit l’arbre. Mandat, affectation, coordination, coopération, programme et prestation restent des relations distinctes.",
    evidence: "Preuve", evidenceBody: "Organisation documentée, structure historique ou affectation inconnue sont affichées séparément. Une offre d’emploi n’établit jamais qui occupe le poste aujourd’hui.",
    city: "Ville", cityAria: "Sélectionner une ville", district: "Arrondissement", districtAria: "Filtrer par arrondissement", all: "Tous", service: "Service", serviceAria: "Filtrer par service", search: "Recherche", searchAria: "Rechercher dans l’organigramme", searchPlaceholder: "DPE, REQ, division…",
    noDataset: "Aucun référentiel institutionnel n’a encore été validé pour", noDatasetTail: "Le moteur accepte d’autres villes ; leurs données doivent être documentées avant affichage.",
    noResults: "Aucune fiche ne correspond aux filtres. Les affectations non confirmées restent indiquées comme inconnues.",
    tree: "Arborescence des services publics de propreté", zoom: "Zoom de l’arborescence", zoomOut: "Réduire le zoom", zoomIn: "Augmenter le zoom", zoomReset: "Réinitialiser le zoom",
    levels: "Navigation par niveau", levelNext: "Unités du niveau suivant", selected: "Fiche détaillée", relationsTitle: "Structures associées et relations", sources: "Sources et preuve", legalEmployer: "Employeur juridique", unit: "Unité de rattachement", territory: "Territoire d’intervention", assignmentUnknown: "Territoire d’affectation inconnu", annuaireId: "Identifiant Annuaire", kind: "Type", status: "État", sourceUpdated: "Mise à jour publiée le", verified: "vérifié le", proof: "preuve", relationSource: "Sources de cette relation", explore: "Explorer", collapse: "Replier", expand: "Déplier", noLevelChildren: "Aucun rattachement hiérarchique supplémentaire à ce niveau.", footer: "Une division mutualisée n’apparaît qu’une fois. Les mandats, affectations et autres relations non hiérarchiques sont accessibles depuis les fiches. Les lacunes ne signifient pas une absence de service.",
    serviceLabels: { all: "Tous les services", governance: "Gouvernance", cleaning: "Nettoiement", collection: "Collecte", emergency: "Urgence Propreté", prevention: "Prévention et tri", coordination: "Coordination territoriale", police: "Police municipale et prévention", provider: "Traitement et prestataires" },
    kinds: { city: "Ville", direction: "Direction", service: "Service", unit: "Unité", team: "Équipe", position: "Poste / fonction", profession: "Métier", person: "Personne", provider: "Prestataire" },
    assignment: { confirmed: "Documenté par la source", historical: "Historique à la date de la source", unknown: "Affectation inconnue" },
    relationKinds: { hierarchy: "Rattachement hiérarchique", mandate: "Mandat politique", assignment: "Affectation", coordination: "Coordination fonctionnelle", cooperation: "Coopération documentée", programme: "Programme", service: "Prestation ou service" },
    relationStatus: { confirmed: "confirmé par la source", historical: "historique à la date de la source", unknown: "inconnu" },
    evidenceLabels: { official_current: "source institutionnelle actuelle", official_historical: "source institutionnelle historique", official_job_profile: "fiche de poste officielle", operator_statement: "offre déclarée par l’opérateur", professional_self_statement: "déclaration professionnelle publique de l’intéressé" },
    kindLegend: "Légende des états", cityName: "Ville", arrSuffix: "arrondissement", standalone: "Mandats, fonctions et personnes", contact: "Canal institutionnel public",
  },
  en: {
    eyebrow: "Sourced institutional registry · Paris documented first",
    title: "Public services organization",
    intro: "Find relevant contacts and explore public service responsibilities.",
    types: "Entity types", typesBody: "Organizations and administrative units are distinct from roles, occupations, teams and people. Field occupations are represented collectively unless an individual role is publicly documented and relevant.",
    scope: "Scope", scopeBody: "Legal employer, reporting unit and service territory are separate. A shared unit appears once with several territories.",
    relations: "Relationships", relationsBody: "Only hierarchical reporting builds the tree. Mandates, assignments, coordination, cooperation, programmes and services remain distinct.",
    evidence: "Evidence", evidenceBody: "Documented organization, historical structure and unknown assignment are shown separately. A job listing never proves who currently holds a role.",
    city: "City", cityAria: "Select a city", district: "District", districtAria: "Filter by district", all: "All", service: "Service", serviceAria: "Filter by service", search: "Search", searchAria: "Search the organization chart", searchPlaceholder: "DPE, REQ, division…",
    noDataset: "No institutional registry has been validated for", noDatasetTail: "The engine supports other cities; their data must be documented before display.",
    noResults: "No records match these filters. Unconfirmed assignments are shown as unknown.",
    tree: "Public cleanliness services tree", zoom: "Tree zoom", zoomOut: "Zoom out", zoomIn: "Zoom in", zoomReset: "Reset zoom",
    levels: "Navigate by level", levelNext: "Units at the next level", selected: "Details", relationsTitle: "Related organizations and relationships", sources: "Sources and evidence", legalEmployer: "Legal employer", unit: "Reporting unit", territory: "Service territory", assignmentUnknown: "Assignment territory unknown", annuaireId: "Directory ID", kind: "Type", status: "Status", sourceUpdated: "Source updated", verified: "verified", proof: "evidence", relationSource: "Sources for this relationship", explore: "Explore", collapse: "Collapse", expand: "Expand", noLevelChildren: "No further hierarchical unit at this level.", footer: "Shared divisions appear once with all territories. Mandates, assignments and other non-hierarchical relationships are accessible from the records. Gaps do not establish absence of service.",
    serviceLabels: { all: "All services", governance: "Governance", cleaning: "Street cleaning", collection: "Waste collection", emergency: "Urgent cleanliness", prevention: "Prevention and sorting", coordination: "Territorial coordination", police: "Municipal police and prevention", provider: "Treatment and contractors" },
    kinds: { city: "City", direction: "Directorate", service: "Service", unit: "Unit", team: "Team", position: "Role", profession: "Occupation", person: "Person", provider: "Provider" },
    assignment: { confirmed: "Documented by source", historical: "Historical at source date", unknown: "Assignment unknown" },
    relationKinds: { hierarchy: "Hierarchical reporting", mandate: "Political mandate", assignment: "Assignment", coordination: "Functional coordination", cooperation: "Documented cooperation", programme: "Programme", service: "Service provision" },
    relationStatus: { confirmed: "confirmed by source", historical: "historical at source date", unknown: "unknown" },
    evidenceLabels: { official_current: "current institutional source", official_historical: "historical institutional source", official_job_profile: "official job profile", operator_statement: "provider-reported offer", professional_self_statement: "public professional self-statement" },
    kindLegend: "Evidence status", cityName: "City", arrSuffix: "district", standalone: "Mandates, roles and people", contact: "Public institutional channel",
  },
} as const;

const NAME_EN: Record<string, string> = {
  "city-paris": "City of Paris", dpe: "Paris Department of Cleanliness and Water (DPE)", stpp: "Technical Service for Paris Cleanliness (STPP)",
  "brigade-urgence-proprete": "Urgent Cleanliness Response Teams", "dpe-field-agents": "Field staff — street cleaning and waste collection", "tson-position": "Operational Street-Cleaning Services Technician (TSON)",
  "division-17-sectors": "Territorial sectors and workshops (structure described for Division 17)", "division-17-supervisors": "Division and sector supervisor roles", "specialized-cleaning-services": "Specialist cleanliness services", eboueurs: "Street cleaners", "collection-drivers": "Collection and cleaning vehicle operators",
  ddct: "Department of Democracy, Citizens and Territories (DDCT)", "borough-mayors": "Arrondissement town halls", dgaep: "Deputy Directors General for Public Space (DGAEP)", "dgs-19": "Directorate General of Services — 19th arrondissement town hall", "dgaep-19": "DGAEP — 19th arrondissement town hall", req: "Neighborhood Maintenance Representatives (REQ)", "municipal-police": "Municipal Police and Prevention (DPMP)", "prevention-sorting": "Prevention, awareness and sorting", "private-collectors": "Private waste collection providers",
};

const DESCRIPTION_EN: Record<string, string> = {
  "city-paris": "Local authority; overall scope of the Paris registry.",
  dpe: "Directorate responsible for street cleaning and municipal collection in the sectors it operates.",
  stpp: "DPE service responsible for public-space cleaning and waste collection.",
  "brigade-urgence-proprete": "Mobile teams deployed for targeted needs reported by town halls and residents.",
  "dpe-field-agents": "Collective representation of field staff; no invented headcount or individual identity is shown.",
  "tson-position": "Job profile attached to Division 17; it describes a role and team structure, not a current incumbent.",
  "division-17-sectors": "The 2025 job profile describes three territorial sectors and eight workshops, plus one functional sector with two workshops. Incumbents are not listed.",
  "division-17-supervisors": "The job profile describes a division head, two deputies and a sector supervisor; no identity or current assignment is inferred.",
  "specialized-cleaning-services": "The City documents specialist interventions, including underground roads and riverbanks. Detailed units and reporting lines are not all published here.",
  eboueurs: "Occupation represented collectively, without invented people or headcounts.",
  "collection-drivers": "Occupation represented collectively; local assignments are unknown.",
  ddct: "DDCT launched the REQ rollout; this alone does not describe an operational reporting line.",
  "borough-mayors": "Local municipal level; no individual assignment is inferred.",
  dgaep: "The 20th arrondissement REQ posting states a reporting link to the borough DGAEP; its incumbent is not identified here.",
  "dgs-19": "The DGAEP job profile describes the DGS within the 19th arrondissement town hall's directorate general of services. No incumbent is named.",
  "dgaep-19": "Role described in a September 2026 job posting. It does not establish the identity of a current incumbent.",
  req: "Job posting for the 20th arrondissement and a programme rollout led by DDCT. Current assignments, neighbourhood coverage and incumbents are not established by this posting.",
  "municipal-police": "Directorate cited as a service REQs may contact; no shared chain of command is represented.",
  "prevention-sorting": "Public function documented in this ecosystem; the administrative reporting unit is not established by the sources used here.",
  syctom: "Waste treatment syndicate; service relationship, not a municipal reporting line.",
  "private-collectors": "Private companies collect municipal waste in some arrondissements. Contractors and exact scopes are not named here.",
};

function resolvePublicCleanlinessDisplayName(node: PublicCleanlinessOrganizationNode, fr: boolean) {
  if (fr) return node.name;
  return NAME_EN[node.id] ?? (node.id.startsWith("division-") ? node.name.replace("Division territoriale", "Territorial division") : node.name);
}

export function PublicCleanlinessOrganization({
  fr = true,
  datasets = PUBLIC_CLEANLINESS_CITY_DATASETS,
  navigationRef,
  getNetworkActorId,
  onOpenNetworkActor,
}: {
  fr?: boolean;
  datasets?: PublicCleanlinessCityDatasets;
  navigationRef?: Ref<PublicCleanlinessNavigation>;
  getNetworkActorId?: (node: PublicCleanlinessOrganizationNode) => string | null;
  onOpenNetworkActor?: (actorId: string) => void;
}) {
  const text = fr ? COPY.fr : COPY.en;
  const cityOptions = getArrondissementCityOptions();
  const initialCity = cityOptions.find((city) => getPublicCleanlinessCityDataset(city.value, datasets))?.value ?? cityOptions[0]?.value ?? "Paris";
  const [filters, setFilters] = useState<PublicCleanlinessFilters>(() => ({ city: initialCity, arrondissement: null, service: "all", query: "" }));
  const [selectedId, setSelectedId] = useState("dpe");
  const [viewMode, setViewMode] = useState<"chart" | "list">("chart");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState(1);
  const [need, setNeed] = useState<PublicCleanlinessNeed>("organize");
  const [highlightNeed, setHighlightNeed] = useState(false);
  const [selectedRelationId, setSelectedRelationId] = useState<string|null>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const model = usePublicCleanlinessOrganizationModel({ filters, datasets, selectedId, highlightNeed, need });
  const {
    dataset, needRoute, highlightedIds, relations, sources, nodeById, childrenById,
    includedIds, standaloneRoots, standaloneRootIds, administrativeRoots, selected,
    getPath, canonicalDetails, selectedRelations, institutionalPeople,
    documentedContributions, selectedContact, selectedPath,
  } = model;
  const displayName = (node: PublicCleanlinessOrganizationNode) => resolvePublicCleanlinessDisplayName(node, fr);
  const displayDescription = (node: PublicCleanlinessOrganizationNode) => fr ? node.description : DESCRIPTION_EN[node.id] ?? node.description;
  const kindLabel = (kind: PublicCleanlinessOrganizationNode["kind"]) => text.kinds[kind];
  const statusLabel = (status: PublicCleanlinessOrganizationNode["assignment"]) => text.assignment[status];
  const relationKindLabel = (kind: PublicCleanlinessOrganizationRelation["kind"]) => text.relationKinds[kind];
  const relationStatusLabel = (status: PublicCleanlinessOrganizationRelation["status"]) => text.relationStatus[status];

  const { updateFilters, selectRelatedNode, selectTreeNode } = usePublicCleanlinessSelection({
    filters, setFilters, setSelectedId, setCollapsed, datasets, includedIds, nodeById, getPath, navigationRef,
  });
  const updateFilter = <K extends keyof PublicCleanlinessFilters>(key: K, value: PublicCleanlinessFilters[K]) => updateFilters({ ...filters, [key]: value });
  const linkedActorId = selected && dataset?.city === "Paris" ? getNetworkActorId?.(selected) : null;
  const isSearching = filters.query.trim().length > 0;

  const districtCount = cityOptions.find((city) => city.value === filters.city)?.arrondissementCount ?? 0;
  const districtLabel = (number: number) => fr
    ? getArrondissementMunicipalLabel(filters.city as ArrondissementCity, number)
    : `${filters.city} ${number}${number === 1 ? "st" : "th"} ${text.arrSuffix}`;

  return <PublicCleanlinessOrganizationView
    fr={fr} text={text} filters={filters} cityOptions={cityOptions} districtCount={districtCount}
    districtLabel={districtLabel} dataset={dataset} needRoute={needRoute} need={need}
    setNeed={setNeed} highlightNeed={highlightNeed} highlightedIds={highlightedIds} setHighlightNeed={setHighlightNeed}
    viewMode={viewMode} setViewMode={setViewMode} zoom={zoom} setZoom={setZoom}
    setCollapsed={setCollapsed} collapsed={collapsed} updateFilters={updateFilters}
    updateFilter={updateFilter} selectRelatedNode={selectRelatedNode}
    selectTreeNode={selectTreeNode} detailsRef={detailsRef}
    relations={relations} sources={sources} nodeById={nodeById}
    childrenById={childrenById} includedIds={includedIds} administrativeRoots={administrativeRoots}
    standaloneRoots={standaloneRoots} standaloneRootIds={standaloneRootIds} selected={selected}
    selectedPath={selectedPath} canonicalDetails={canonicalDetails} selectedRelations={selectedRelations}
    setSelectedRelationId={setSelectedRelationId}
    institutionalPeople={institutionalPeople} documentedContributions={documentedContributions}
    selectedContact={selectedContact} linkedActorId={linkedActorId} selectedRelationId={selectedRelationId}
    displayName={displayName} displayDescription={displayDescription} kindLabel={kindLabel}
    statusLabel={statusLabel} relationKindLabel={relationKindLabel} relationStatusLabel={relationStatusLabel}
    isSearching={isSearching} onOpenNetworkActor={onOpenNetworkActor}
  />;
}

type OrganizationModel = ReturnType<typeof usePublicCleanlinessOrganizationModel>;

type PublicCleanlinessOrganizationViewProps = {
  fr: boolean;
  text: typeof COPY.fr | typeof COPY.en;
  filters: PublicCleanlinessFilters;
  cityOptions: ReturnType<typeof getArrondissementCityOptions>;
  districtCount: number;
  districtLabel: (number: number) => string;
  dataset: OrganizationModel["dataset"];
  needRoute: OrganizationModel["needRoute"];
  need: PublicCleanlinessNeed;
  setNeed: (next: PublicCleanlinessNeed) => void;
  highlightNeed: boolean;
  highlightedIds?: Set<string>;
  setHighlightNeed: (update: (value: boolean) => boolean) => void;
  viewMode: "chart" | "list";
  setViewMode: (mode: "chart" | "list") => void;
  zoom: number;
  setZoom: (update: number | ((value: number) => number)) => void;
  setCollapsed: (update: (value: Record<string, boolean>) => Record<string, boolean>) => void;
  collapsed: Record<string, boolean>;
  updateFilters: (next: PublicCleanlinessFilters) => void;
  updateFilter: <K extends keyof PublicCleanlinessFilters>(key: K, value: PublicCleanlinessFilters[K]) => void;
  selectRelatedNode: (id: string) => void;
  selectTreeNode: (id: string) => void;
  detailsRef: { current: HTMLElement | null };
  relations: readonly PublicCleanlinessOrganizationRelation[];
  sources: OrganizationModel["sources"];
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  childrenById: Map<string, string[]>;
  includedIds: Set<string>;
  administrativeRoots: PublicCleanlinessOrganizationNode[];
  standaloneRoots: PublicCleanlinessOrganizationNode[];
  standaloneRootIds: Set<string>;
  selected: PublicCleanlinessOrganizationNode | null;
  selectedPath: PublicCleanlinessOrganizationNode[];
  canonicalDetails: OrganizationModel["canonicalDetails"];
  selectedRelations: OrganizationModel["selectedRelations"];
  institutionalPeople: OrganizationModel["institutionalPeople"];
  documentedContributions: OrganizationModel["documentedContributions"];
  selectedContact: OrganizationModel["selectedContact"];
  linkedActorId: string | null | undefined;
  selectedRelationId: string | null;
  setSelectedRelationId: (id: string) => void;
  displayName: (node: PublicCleanlinessOrganizationNode) => string;
  displayDescription: (node: PublicCleanlinessOrganizationNode) => string;
  kindLabel: (kind: PublicCleanlinessOrganizationNode["kind"]) => string;
  statusLabel: (status: PublicCleanlinessOrganizationNode["assignment"]) => string;
  relationKindLabel: (kind: PublicCleanlinessOrganizationRelation["kind"]) => string;
  relationStatusLabel: (status: PublicCleanlinessOrganizationRelation["status"]) => string;
  isSearching: boolean;
  onOpenNetworkActor?: (actorId: string) => void;
};

function PublicCleanlinessOrganizationView(props: PublicCleanlinessOrganizationViewProps) {
  const {
    fr, text, filters, cityOptions, districtCount, districtLabel, dataset, needRoute, need,
    setNeed, highlightNeed, highlightedIds, setHighlightNeed, viewMode, setViewMode, zoom, setZoom,
    setCollapsed, collapsed, updateFilters, updateFilter, selectRelatedNode, selectTreeNode, detailsRef,
    relations, sources, nodeById, childrenById, includedIds, administrativeRoots,
    standaloneRoots, standaloneRootIds, selected, selectedPath, canonicalDetails, selectedRelations,
    institutionalPeople, documentedContributions, selectedContact, linkedActorId, selectedRelationId, setSelectedRelationId,
    displayName, displayDescription, kindLabel, statusLabel, relationKindLabel, relationStatusLabel,
    isSearching, onOpenNetworkActor,
  } = props;
  return <CmmSectionGroup>
    <section data-testid="public-cleanliness-organization" aria-labelledby="public-cleanliness-heading" className="rounded-3xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background)] p-4 md:p-6">
      <div className="mb-6 max-w-3xl space-y-3">
        <p className="text-xs font-black uppercase tracking-[0.22em] cmm-text-info">{text.eyebrow}</p>
        <h2 id="public-cleanliness-heading" className="text-3xl font-black cmm-text-primary">{text.title}</h2>
        <p className="text-sm leading-6 cmm-text-primary">{text.intro}</p>
      </div>
      <details className="mb-5 rounded-xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] p-3 text-xs cmm-text-primary">
        <summary className="cursor-pointer font-semibold">{fr ? "Comprendre les relations et les sources" : "Understand relationships and sources"}</summary>
        <div className="mt-3 grid gap-3 leading-5 md:grid-cols-2">
        <p><strong className="cmm-text-primary">{text.types}:</strong> {text.typesBody}</p>
        <p><strong className="cmm-text-primary">{text.scope}:</strong> {text.scopeBody}</p>
        <p><strong className="cmm-text-primary">{text.relations}:</strong> {text.relationsBody}</p>
        <p><strong className="cmm-text-primary">{text.evidence}:</strong> {text.evidenceBody}</p>
        </div>
      </details>

      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold cmm-text-secondary">{text.city}<select aria-label={text.cityAria} value={filters.city} onChange={(event) => updateFilters({ ...filters, city: event.target.value, arrondissement: null })} className="cmm-input mt-1 block w-full">{cityOptions.map((city) => <option key={city.value} value={city.value}>{city.label}</option>)}</select></label>
        <label className="text-xs font-bold cmm-text-secondary">{text.district}<select aria-label={text.districtAria} value={filters.arrondissement ?? ""} onChange={(event) => updateFilter("arrondissement", event.target.value ? Number(event.target.value) : null)} className="cmm-input mt-1 block w-full"><option value="">{text.all}</option>{Array.from({ length: districtCount }, (_, index) => index + 1).map((number) => <option key={number} value={number}>{districtLabel(number)}</option>)}</select></label>

      </div>

      {dataset?.city === "Paris" ? <PublicCleanlinessNeedPanel dataset={dataset} district={filters.arrondissement} fr={fr} selectedNeed={need} onNeedChange={setNeed} onSelect={nodeId => {
        selectRelatedNode(nodeId);
        detailsRef.current?.focus();
      }} /> : null}

      {!dataset ? <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm cmm-text-warning">{text.noDataset} {filters.city}. {text.noDatasetTail}</p> : <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(18rem,0.75fr)]">
        <div className="min-w-0 space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold cmm-text-secondary">{text.service}<select aria-label={text.serviceAria} value={filters.service} onChange={(event) => updateFilter("service", event.target.value as PublicCleanlinessFilters["service"])} className="cmm-input mt-1 block w-full">{Object.entries(text.serviceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-xs font-bold cmm-text-secondary">{text.search}<input type="search" aria-label={text.searchAria} value={filters.query} onChange={(event) => updateFilter("query", event.target.value)} placeholder={text.searchPlaceholder} className="cmm-input mt-1 block w-full placeholder:text-[var(--text-muted)]" /></label>
          </div>
          <PublicCleanlinessTreePanel
            fr={fr} text={text} needRoute={Boolean(needRoute)} highlightNeed={highlightNeed}
            viewMode={viewMode} zoom={zoom}
            administrativeRoots={administrativeRoots} standaloneRoots={standaloneRoots}
            standaloneRootIds={standaloneRootIds} selectedPath={selectedPath}
            selected={selected} filters={filters} childrenById={childrenById}
            nodeById={nodeById} relations={relations} includedIds={includedIds}
            highlightedIds={highlightedIds}
            collapsed={collapsed} isSearching={isSearching} displayName={displayName}
            kindLabel={kindLabel} statusLabel={statusLabel}
            onHighlightToggle={() => setHighlightNeed(value => !value)}
            onViewModeChange={mode => { setViewMode(mode); setZoom(1); }}
            onZoomChange={setZoom} onSelectTreeNode={selectTreeNode}
            onToggleCollapse={(nodeId, next) => setCollapsed(current => ({ ...current, [nodeId]: next }))}
            onSelectRelation={id => {
              const edge = relations.find(item => item.id === id);
              if (!edge) return;
              selectRelatedNode(edge.from);
              setSelectedRelationId(id);
            }}
          />
        </div>

        <PublicCleanlinessDetailsPanel
          fr={fr} text={text} selected={selected} dataset={dataset} selectedContact={selectedContact}
          canonicalDetails={canonicalDetails} selectedRelations={selectedRelations}
          institutionalPeople={institutionalPeople} documentedContributions={documentedContributions}
          linkedActorId={linkedActorId} selectedRelationId={selectedRelationId} sources={sources}
          nodeById={nodeById} displayName={displayName} displayDescription={displayDescription}
          kindLabel={kindLabel} statusLabel={statusLabel} relationKindLabel={relationKindLabel}
          relationStatusLabel={relationStatusLabel} onOpenNetworkActor={onOpenNetworkActor}
          detailsRef={detailsRef}
          onSelectRelated={selectRelatedNode}
        />
      </div>}
      {dataset ? <PublicCleanlinessCoverageTable dataset={dataset} fr={fr} onSelect={nodeId => {
        selectRelatedNode(nodeId);
        detailsRef.current?.focus();
      }} /> : null}
      <p className="mt-5 text-xs leading-5 cmm-text-secondary">{text.footer}</p>
    </section>
  </CmmSectionGroup>;
}
