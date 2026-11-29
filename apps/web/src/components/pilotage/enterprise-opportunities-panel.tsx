"use client";

import { useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { AnnuaireDirectoryCatalog } from "@/components/sections/rubriques/annuaire/annuaire-directory-catalog";
import { AnnuairePartnerDrawer } from "@/components/sections/rubriques/annuaire/annuaire-partner-drawer";
import { DEFAULT_CATALOG_PREFERENCES, resolveCatalogEntity, type CatalogPreferences } from "@/components/sections/rubriques/annuaire/annuaire-catalog.model";
import { useAnnuaireLogic } from "@/components/sections/rubriques/annuaire/use-annuaire-logic";
import type { CanonicalPublicEntityRef } from "@/lib/partners/public-entity-projection";

type PublicAction = { id: string; title?: string; action_date?: string; locationLabel?: string; metadata?: { groupJoinEnabled?: boolean; preparationData?: { actionTitle?: string } }; contract?: { metadata?: { groupJoinEnabled?: boolean | null; preparationData?: { actionTitle?: string | null } | null }; dates?: { observedAt?: string }; location?: { label?: string } } };
function isPublicAction(value: unknown): value is PublicAction {
  return typeof value === "object" && value !== null && typeof (value as PublicAction).id === "string";
}

export function EnterpriseOpportunitiesPanel({ locale }: { locale: "fr" | "en" }) {
  const fr = locale === "fr";
  const logic = useAnnuaireLogic();
  const [preferences, setPreferences] = useState<CatalogPreferences>(DEFAULT_CATALOG_PREFERENCES);
  const [selectedRef, setSelectedRef] = useState<CanonicalPublicEntityRef | null>(null);
  const [actions, setActions] = useState<PublicAction[]>([]);
  const [actionQuery, setActionQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const projection = selectedRef ? resolveCatalogEntity(selectedRef, logic.enrichedEntries) : null;
  const selectedActor = projection?.directoryEntry ? { ...projection.directoryEntry, distanceKm: null } : null;
  const filteredActions = useMemo(() => actions.filter(action => `${action.title ?? action.metadata?.preparationData?.actionTitle ?? ""} ${action.locationLabel ?? ""}`.toLocaleLowerCase(locale).includes(actionQuery.toLocaleLowerCase(locale))), [actions, actionQuery, locale]);
  async function loadActions() {
    setLoading(true); setError(false);
    try {
      const response = await fetch("/api/actions?view=future&limit=100", { cache: "no-store" });
      if (!response.ok) throw new Error("public actions unavailable");
      const body: unknown = await response.json();
      const items = typeof body === "object" && body !== null && Array.isArray((body as { items?: unknown }).items) ? (body as { items: unknown[] }).items : [];
      setActions(items.filter(isPublicAction).filter(action => action.contract?.metadata?.groupJoinEnabled === true || action.metadata?.groupJoinEnabled === true).map(action => ({
        ...action,
        title: action.title ?? action.contract?.metadata?.preparationData?.actionTitle ?? undefined,
        action_date: action.action_date ?? action.contract?.dates?.observedAt,
        locationLabel: action.locationLabel ?? action.contract?.location?.label,
      })));
    } catch { setError(true); }
    finally { setLoading(false); }
  }
  return <div className="space-y-5">
    <CmmCard className="space-y-2"><h2 className="font-bold">{fr ? "Associations, partenaires et collaborations" : "Associations, partners and collaborations"}</h2><p>{fr ? "Les structures proviennent de l’annuaire public canonique. Les demandes privées et les coordonnées non publiées ne sont pas exposées ici." : "Organizations come from the canonical public directory. Private requests and unpublished contact details are not exposed here."}</p></CmmCard>
    <AnnuaireDirectoryCatalog logic={logic} fr={fr} preferences={preferences} onPreferences={setPreferences} onOpenProfile={setSelectedRef} />
    <CmmCard className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{fr ? "Collectes publiques ouvertes" : "Open public collections"}</h2><button type="button" onClick={() => void loadActions()} disabled={loading}>{loading ? (fr ? "Chargement…" : "Loading…") : (fr ? "Actualiser" : "Refresh")}</button></div>
      <label className="block">{fr ? "Rechercher une collecte" : "Search collections"}<input className="cmm-input mt-1 w-full" type="search" value={actionQuery} onChange={event => setActionQuery(event.target.value)} /></label>
      {error ? <p role="alert">{fr ? "Les collectes publiques sont indisponibles." : "Public collections are unavailable."}</p> : null}
      {!actions.length && !loading ? <p>{fr ? "Chargez les collectes publiques pour explorer les inscriptions ouvertes." : "Load public collections to explore open registrations."}</p> : null}
      <ul className="divide-y divide-border">{filteredActions.map(action => <li className="py-3" key={action.id}><h3 className="font-semibold">{action.title ?? action.metadata?.preparationData?.actionTitle ?? (fr ? "Collecte publique" : "Public collection")}</h3>{action.action_date ? <time dateTime={action.action_date}>{action.action_date}</time> : null}{action.locationLabel ? <p>{action.locationLabel}</p> : null}<a className="underline" href={`/sections/rejoindre-une-action?actionId=${encodeURIComponent(action.id)}`}>{fr ? "Voir et rejoindre" : "View and join"}</a></li>)}</ul>
      {actions.length > 0 && filteredActions.length === 0 ? <p>{fr ? "Aucune collecte ne correspond à la recherche." : "No collection matches the search."}</p> : null}
    </CmmCard>
    {projection ? <AnnuairePartnerDrawer entry={selectedActor} projection={projection} onOpenEntity={setSelectedRef} isOpen onClose={() => setSelectedRef(null)} fr={fr} /> : null}
  </div>;
}
