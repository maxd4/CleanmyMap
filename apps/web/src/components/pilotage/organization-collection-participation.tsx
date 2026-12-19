"use client";

import { useId, useMemo, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import { JoinFormConfirmationDialog } from "@/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section-dialog";
import { useJoinFormSectionActions } from "@/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section.controller.actions";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";
import type { JoinableActionHistoryItem, JoinableActionItem } from "@/lib/actions/participation/group-participation";

type Collection = OrganizationWorkspace["actions"][number];
type Tab = "upcoming" | "registered" | "history";

function buildListUrl(actions: Collection[], organizationId: string): string | null {
  if (actions.length === 0) return null;
  const params = new URLSearchParams({ limit: "100", historyLimit: "200", organizationId });
  // The server resolves action IDs from the authorized organization workspace.
  return `/api/actions/group-join?${params.toString()}`;
}

function formatTabLabel(tab: Tab, en: boolean): string {
  if (tab === "upcoming") return en ? "Upcoming" : "À venir";
  if (tab === "registered") return en ? "My registrations" : "Mes inscriptions";
  return en ? "History" : "Historique";
}

function isCurrentRegistration(item: Pick<JoinableActionItem, "participationStatus">): boolean {
  return item.participationStatus === "pending" || item.participationStatus === "confirmed";
}

export function OrganizationCollectionParticipation({
  workspace,
  locale,
}: {
  workspace: OrganizationWorkspace;
  locale: "fr" | "en";
}) {
  const en = locale === "en";
  const baseId = useId();
  const [tab, setTab] = useState<Tab>("upcoming");
  const tabs = ["upcoming", "registered", "history"] as const;
  const listUrl = useMemo(() => buildListUrl(workspace.actions, workspace.id), [workspace.actions, workspace.id]);
  const actions = useJoinFormSectionActions({ fr: !en, listUrl, organizationId: workspace.id });
  const loading = listUrl !== null && actions.loading;
  const error = listUrl !== null ? actions.error : null;
  const notice = listUrl !== null ? actions.notice : null;
  const organizationActionIds = useMemo(() => new Set(workspace.actions.map(({ id }) => id)), [workspace.actions]);
  const items = useMemo(() => actions.items ?? [], [actions.items]);
  const historyItems = actions.historyItems ?? [];
  const eligibleById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const registered = historyItems.filter((item) => organizationActionIds.has(item.id) && isCurrentRegistration(item));
  const history = historyItems.filter((item) => organizationActionIds.has(item.id) && (!isCurrentRegistration(item) || item.action_date < new Date().toISOString().slice(0, 10)));
  const upcoming = workspace.actions.flatMap((collection) => {
    const item = eligibleById.get(collection.id);
    return item ? [item] : [];
  });
  const pendingAction = [...items, ...historyItems].find((item) => item.id === actions.pendingJoinActionId || item.id === actions.pendingLeaveActionId) ?? null;
  const busy = Boolean(actions.joiningId || actions.leavingId);
  const rowsByTab: Record<Tab, Array<JoinableActionItem | JoinableActionHistoryItem>> = { upcoming, registered, history };
  const tabId = (value: Tab) => `${baseId}-tab-${value}`;
  const panelId = (value: Tab) => `${baseId}-panel-${value}`;

  return (
    <section className="space-y-3 rounded-2xl border border-emerald-100 bg-white p-4" aria-label={en ? "Organization registrations" : "Inscriptions aux collectes"}>
      <div role="tablist" aria-orientation="horizontal" aria-label={en ? "Collection views" : "Vues des collectes"} className={tabStripClassName("family", "grid-cols-1 sm:grid-cols-3")}>
        {tabs.map((id, index) => (
          <button key={id} type="button" role="tab" id={tabId(id)} aria-controls={panelId(id)} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)} onKeyDown={(event) => {
            let next: Tab | null = null;
            if (event.key === "ArrowRight" || event.key === "ArrowDown") next = tabs[(index + 1) % tabs.length];
            else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = tabs[(index - 1 + tabs.length) % tabs.length];
            else if (event.key === "Home") next = tabs[0];
            else if (event.key === "End") next = tabs[tabs.length - 1];
            if (!next) return;
            event.preventDefault();
            setTab(next);
            const target = document.getElementById(tabId(next));
            if (target instanceof HTMLButtonElement) target.focus();
          }} className={tabItemClassName("family", tab === id)}>
            {formatTabLabel(id, en)}
          </button>
        ))}
      </div>
      {tabs.map((panelTab) => <div key={panelTab} role="tabpanel" id={panelId(panelTab)} aria-labelledby={tabId(panelTab)} hidden={tab !== panelTab} className="space-y-3">
        {tab === panelTab ? <>
        {loading ? <p role="status">{en ? "Loading registrations…" : "Chargement des inscriptions…"}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {notice ? <p role="status">{notice}</p> : null}
        {!loading && !error && rowsByTab[tab].length === 0 ? <p>{tab === "upcoming" ? (en ? "No public upcoming collection is open for registration." : "Aucune collecte publique à venir n’est actuellement admissible à l’inscription.") : tab === "registered" ? (en ? "No active registration for this organization." : "Aucune inscription active pour cette organisation.") : (en ? "No registration history for this organization." : "Aucun historique d’inscription pour cette organisation.")}</p> : null}
        <ul className="divide-y divide-emerald-100">
          {rowsByTab[tab].map((item) => {
            const isRegistered = isCurrentRegistration(item);
            const name = workspace.actions.find((collection) => collection.id === item.id)?.title ?? item.actionTitle ?? item.location_label;
            return (
              <li key={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">{name}</p>
                  <p className="text-sm text-slate-600">{item.action_date} · {item.location_label}</p>
                  <p className="text-sm text-slate-600">{en ? "Registered participants" : "Personnes inscrites"} : {item.participantsCount}{item.volunteers_count !== null ? ` / ${item.volunteers_count}` : ""}</p>
                  {item.practicalInfo.participantMessage ? <p className="text-sm">{item.practicalInfo.participantMessage}</p> : null}
                  {item.practicalInfo.safetyInstructions ? <p className="text-sm">{en ? "Instructions" : "Consignes"} : {item.practicalInfo.safetyInstructions}</p> : null}
                  {isRegistered ? <p className="text-sm text-emerald-800">{item.participationStatus === "pending" ? (en ? "Pending approval" : "En attente de validation") : (en ? "Registered" : "Inscription confirmée")}</p> : null}
                </div>
                {tab === "upcoming" ? isRegistered ? <CmmButton size="sm" tone="secondary" disabled={busy} onClick={() => actions.requestLeave(item.id)}>{en ? "Cancel registration" : "Annuler l’inscription"}</CmmButton> : <CmmButton size="sm" disabled={busy || !actions.authenticated} onClick={() => actions.requestJoin(item.id)}>{en ? "Join" : "Rejoindre"}</CmmButton> : tab === "registered" ? <CmmButton size="sm" tone="secondary" disabled={busy} onClick={() => actions.requestLeave(item.id)}>{en ? "Cancel registration" : "Annuler l’inscription"}</CmmButton> : null}
              </li>
            );
          })}
        </ul>
        </> : null}
      </div>)}
      <JoinFormConfirmationDialog fr={!en} mode={actions.pendingLeaveActionId ? "leave" : "join"} pendingAction={pendingAction} onClose={actions.closePendingActions} onConfirm={() => { if (actions.pendingLeaveActionId) { void actions.confirmPendingLeave(); } else { void actions.confirmPendingJoin(); } }} />
    </section>
  );
}
