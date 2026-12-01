"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { AnnuaireDirectoryCatalog } from "@/components/sections/rubriques/annuaire/annuaire-directory-catalog";
import { AnnuairePartnerDrawer } from "@/components/sections/rubriques/annuaire/annuaire-partner-drawer";
import { DEFAULT_CATALOG_PREFERENCES, resolveCatalogEntity, type CatalogPreferences } from "@/components/sections/rubriques/annuaire/annuaire-catalog.model";
import { useAnnuaireLogic } from "@/components/sections/rubriques/annuaire/use-annuaire-logic";
import type { CanonicalPublicEntityRef } from "@/lib/partners/public-entity-projection";

type PublicAction = { id: string; title: string | null; actionDate: string; locationLabel: string };
type OpportunitiesStatus = "idle" | "loading" | "success" | "error";

export function EnterpriseOpportunitiesPanel({ locale }: { locale: "fr" | "en" }) {
  const fr = locale === "fr";
  const logic = useAnnuaireLogic();
  const [preferences, setPreferences] = useState<CatalogPreferences>(DEFAULT_CATALOG_PREFERENCES);
  const [selectedRef, setSelectedRef] = useState<CanonicalPublicEntityRef | null>(null);
  const [actions, setActions] = useState<PublicAction[]>([]);
  const [actionQuery, setActionQuery] = useState("");
  const [status, setStatus] = useState<OpportunitiesStatus>("idle");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [partialSource, setPartialSource] = useState(false);
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current += 1; }, []);
  const projection = selectedRef ? resolveCatalogEntity(selectedRef, logic.enrichedEntries) : null;
  const selectedActor = projection?.directoryEntry ? { ...projection.directoryEntry, distanceKm: null } : null;
  const filteredActions = useMemo(() => actions.filter(action => `${action.title ?? ""} ${action.locationLabel ?? ""}`.toLocaleLowerCase(locale).includes(actionQuery.toLocaleLowerCase(locale))), [actions, actionQuery, locale]);
  async function loadActions(cursor: string | null = null) {
    const request = ++requestId.current;
    const append = cursor !== null;
    setStatus("loading");
    setPartialSource(false);
    if (!append) { setActions([]); setNextCursor(null); }
    try {
      const query = new URLSearchParams({ view: "registration_opportunities", limit: "100" });
      if (cursor) query.set("cursor", cursor);
      const response = await fetch(`/api/actions/group-join?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error("public actions unavailable");
      const body: unknown = await response.json();
      if (typeof body !== "object" || body === null || !Array.isArray((body as { items?: unknown }).items)) throw new Error("invalid opportunities projection");
      const page = body as { items: unknown[]; nextCursor?: unknown; hasMore?: unknown; partialSource?: unknown };
      if (page.items.some(item => typeof item !== "object" || item === null || typeof (item as PublicAction).id !== "string" || typeof (item as PublicAction).actionDate !== "string" || typeof (item as PublicAction).locationLabel !== "string" || !((item as PublicAction).title === null || typeof (item as PublicAction).title === "string"))
        || !(page.nextCursor === null || typeof page.nextCursor === "string") || typeof page.hasMore !== "boolean" || typeof page.partialSource !== "boolean"
        || page.hasMore !== Boolean(page.nextCursor)) throw new Error("invalid opportunities projection");
      if (request !== requestId.current) return;
      setActions(current => append ? [...current, ...page.items as PublicAction[]] : page.items as PublicAction[]);
      setNextCursor(page.nextCursor);
      setPartialSource(page.partialSource);
      setStatus("success");
    } catch {
      if (request === requestId.current) setStatus("error");
    }
  }
  return <div className="space-y-5">
    <CmmCard className="space-y-2"><h2 className="font-bold">{fr ? "Associations, partenaires et collaborations" : "Associations, partners and collaborations"}</h2><p>{fr ? "Les structures proviennent de l’annuaire public canonique. Les demandes privées et les coordonnées non publiées ne sont pas exposées ici." : "Organizations come from the canonical public directory. Private requests and unpublished contact details are not exposed here."}</p></CmmCard>
    <AnnuaireDirectoryCatalog logic={logic} fr={fr} preferences={preferences} onPreferences={setPreferences} onOpenProfile={setSelectedRef} />
    <CmmCard className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{fr ? "Collectes publiques ouvertes" : "Open public collections"}</h2><button type="button" onClick={() => void loadActions()} disabled={status === "loading"}>{status === "loading" ? (fr ? "Chargement…" : "Loading…") : (fr ? "Actualiser" : "Refresh")}</button></div>
      <label className="block">{fr ? "Rechercher une collecte" : "Search collections"}<input className="cmm-input mt-1 w-full" type="search" value={actionQuery} onChange={event => setActionQuery(event.target.value)} /></label>
      {status === "loading" ? <p role="status">{fr ? "Chargement des inscriptions admissibles…" : "Loading eligible registrations…"}</p> : null}
      {status === "error" ? <p role="alert">{fr ? "Les collectes publiques sont indisponibles." : "Public collections are unavailable."}</p> : null}
      {status === "idle" ? <p>{fr ? "Chargez les collectes dont l’inscription est ouverte." : "Load collections with open registration."}</p> : null}
      {status === "success" && actions.length === 0 ? <p>{fr ? "Aucune inscription publique n’est actuellement ouverte." : "No public registrations are currently open."}</p> : null}
      {status === "success" && actions.length > 0 && filteredActions.length === 0 ? <p>{fr ? "Aucune collecte ne correspond à la recherche." : "No collection matches the search."}</p> : null}
      <ul className="divide-y divide-border">{filteredActions.map(action => <li className="py-3" key={action.id}><h3 className="font-semibold">{action.title || (fr ? "Collecte publique" : "Public collection")}</h3><time dateTime={action.actionDate}>{action.actionDate}</time><p>{action.locationLabel}</p><a className="underline" href={`/sections/rejoindre-une-action?actionId=${encodeURIComponent(action.id)}`}>{fr ? "Voir et rejoindre" : "View and join"}</a></li>)}</ul>
      {partialSource ? <p role="status">{fr ? "Une partie des sources reste à parcourir." : "Some source results still need to be scanned."}</p> : null}
      {nextCursor && status !== "loading" ? <button type="button" onClick={() => void loadActions(nextCursor)}>{fr ? "Charger plus de collectes admissibles" : "Load more eligible collections"}</button> : null}
    </CmmCard>
    {projection ? <AnnuairePartnerDrawer entry={selectedActor} projection={projection} onOpenEntity={setSelectedRef} isOpen onClose={() => setSelectedRef(null)} fr={fr} /> : null}
  </div>;
}
