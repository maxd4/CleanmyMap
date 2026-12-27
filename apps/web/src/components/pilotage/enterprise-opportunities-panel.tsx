"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { CmmCard } from "@/components/ui/cmm-card";
import { AnnuaireDirectoryCatalog } from "@/components/sections/rubriques/annuaire/annuaire-directory-catalog";
import { AnnuairePartnerDrawer } from "@/components/sections/rubriques/annuaire/annuaire-partner-drawer";
import { DEFAULT_CATALOG_PREFERENCES, resolveCatalogEntity, type CatalogPreferences } from "@/components/sections/rubriques/annuaire/annuaire-catalog.model";
import { useAnnuaireLogic } from "@/components/sections/rubriques/annuaire/use-annuaire-logic";
import type { CanonicalPublicEntityRef } from "@/lib/partners/public-entity-projection";

type PublicAction = { id: string; title: string | null; actionDate: string; locationLabel: string };
type OpportunitiesStatus = "idle" | "loading" | "success" | "error";

const publicActionPageSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    title: z.string().nullable(),
    actionDate: z.string(),
    locationLabel: z.string(),
  })),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  partialSource: z.boolean(),
});

function parsePublicActionPage(value: unknown) {
  const parsed = publicActionPageSchema.safeParse(value);
  if (!parsed.success || parsed.data.hasMore !== Boolean(parsed.data.nextCursor)) {
    throw new Error("invalid opportunities projection");
  }
  return parsed.data;
}

function usePublicActions(locale: string) {
  const [actions, setActions] = useState<PublicAction[]>([]);
  const [actionQuery, setActionQuery] = useState("");
  const [status, setStatus] = useState<OpportunitiesStatus>("idle");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [partialSource, setPartialSource] = useState(false);
  const requestId = useRef(0);

  useEffect(() => () => { requestId.current += 1; }, []);

  const filteredActions = useMemo(
    () => actions.filter(action => `${action.title ?? ""} ${action.locationLabel}`
      .toLocaleLowerCase(locale).includes(actionQuery.toLocaleLowerCase(locale))),
    [actions, actionQuery, locale],
  );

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
      const page = parsePublicActionPage(await response.json());
      if (request !== requestId.current) return;
      setActions(current => append ? [...current, ...page.items] : page.items);
      setNextCursor(page.nextCursor);
      setPartialSource(page.partialSource);
      setStatus("success");
    } catch {
      if (request === requestId.current) setStatus("error");
    }
  }

  return { actions, actionQuery, setActionQuery, status, nextCursor, partialSource, filteredActions, loadActions };
}

function publicActionsStatusMessage(
  status: OpportunitiesStatus,
  actionsCount: number,
  filteredCount: number,
  fr: boolean,
): { message: string; role?: "status" | "alert" } | null {
  if (status === "loading") {
    return { message: fr ? "Chargement des inscriptions admissibles…" : "Loading eligible registrations…", role: "status" };
  }
  if (status === "error") {
    return { message: fr ? "Les collectes publiques sont indisponibles." : "Public collections are unavailable.", role: "alert" };
  }
  if (status === "idle") {
    return { message: fr ? "Chargez les collectes dont l’inscription est ouverte." : "Load collections with open registration." };
  }
  if (status !== "success") return null;
  if (actionsCount === 0) {
    return { message: fr ? "Aucune inscription publique n’est actuellement ouverte." : "No public registrations are currently open." };
  }
  if (filteredCount === 0) {
    return { message: fr ? "Aucune collecte ne correspond à la recherche." : "No collection matches the search." };
  }
  return null;
}

function PublicActionsCard({ fr, ...state }: ReturnType<typeof usePublicActions> & { fr: boolean }) {
  const { actions, actionQuery, setActionQuery, status, nextCursor, partialSource, filteredActions, loadActions } = state;
  const statusMessage = publicActionsStatusMessage(status, actions.length, filteredActions.length, fr);
  const refreshLabel = status === "loading"
    ? fr ? "Chargement…" : "Loading…"
    : fr ? "Actualiser" : "Refresh";

  return (
    <CmmCard className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">{fr ? "Collectes publiques ouvertes" : "Open public collections"}</h2>
        <button type="button" onClick={() => void loadActions()} disabled={status === "loading"}>
          {refreshLabel}
        </button>
      </div>
      <label className="block">
        {fr ? "Rechercher une collecte" : "Search collections"}
        <input
          className="cmm-input mt-1 w-full"
          type="search"
          value={actionQuery}
          onChange={(event) => setActionQuery(event.target.value)}
        />
      </label>
      {statusMessage ? <p role={statusMessage.role}>{statusMessage.message}</p> : null}
      <ul className="divide-y divide-border">
        {filteredActions.map((action) => (
          <li className="py-3" key={action.id}>
            <h3 className="font-semibold">{action.title || (fr ? "Collecte publique" : "Public collection")}</h3>
            <time dateTime={action.actionDate}>{action.actionDate}</time>
            <p>{action.locationLabel}</p>
            <a
              className="underline"
              href={`/sections/rejoindre-une-action?actionId=${encodeURIComponent(action.id)}`}
            >
              {fr ? "Voir et rejoindre" : "View and join"}
            </a>
          </li>
        ))}
      </ul>
      {partialSource ? (
        <p role="status">
          {fr ? "Une partie des sources reste à parcourir." : "Some source results still need to be scanned."}
        </p>
      ) : null}
      {nextCursor && status !== "loading" ? (
        <button type="button" onClick={() => void loadActions(nextCursor)}>
          {fr ? "Charger plus de collectes admissibles" : "Load more eligible collections"}
        </button>
      ) : null}
    </CmmCard>
  );
}

export function EnterpriseOpportunitiesPanel({ locale }: { locale: "fr" | "en" }) {
  const fr = locale === "fr";
  const logic = useAnnuaireLogic();
  const [preferences, setPreferences] = useState<CatalogPreferences>(DEFAULT_CATALOG_PREFERENCES);
  const [selectedRef, setSelectedRef] = useState<CanonicalPublicEntityRef | null>(null);
  const publicActions = usePublicActions(locale);
  const projection = selectedRef ? resolveCatalogEntity(selectedRef, logic.enrichedEntries) : null;
  const selectedActor = projection?.directoryEntry ? { ...projection.directoryEntry, distanceKm: null } : null;
  return (
    <div className="space-y-5">
      <CmmCard className="space-y-2">
        <h2 className="font-bold">
          {fr ? "Associations, partenaires et collaborations" : "Associations, partners and collaborations"}
        </h2>
        <p>
          {fr
            ? "Les structures proviennent de l’annuaire public canonique. Les demandes privées et les coordonnées non publiées ne sont pas exposées ici."
            : "Organizations come from the canonical public directory. Private requests and unpublished contact details are not exposed here."}
        </p>
      </CmmCard>
      <AnnuaireDirectoryCatalog
        logic={logic}
        fr={fr}
        preferences={preferences}
        onPreferences={setPreferences}
        onOpenProfile={setSelectedRef}
      />
      <PublicActionsCard fr={fr} {...publicActions} />
      {projection ? (
        <AnnuairePartnerDrawer
          entry={selectedActor}
          projection={projection}
          onOpenEntity={setSelectedRef}
          isOpen
          onClose={() => setSelectedRef(null)}
          fr={fr}
        />
      ) : null}
    </div>
  );
}
