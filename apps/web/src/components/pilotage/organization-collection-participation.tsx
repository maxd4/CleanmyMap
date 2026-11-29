"use client";

import { useMemo, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { JoinFormConfirmationDialog } from "@/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section-dialog";
import { useJoinFormSectionActions } from "@/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section.controller.actions";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";
import type { JoinableActionHistoryItem, JoinableActionItem } from "@/lib/actions/participation/group-participation";

type Collection = OrganizationWorkspace["actions"][number];
type Tab = "upcoming" | "registered" | "history";

function buildListUrl(actions: Collection[], organizationId: string): string {
  const params = new URLSearchParams({ limit: "100", historyLimit: "200", organizationId });
  const actionIds = actions.map(({ id }) => id);
  if (actionIds.length) params.set("actionIds", actionIds.join(","));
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
  const [tab, setTab] = useState<Tab>("upcoming");
  const listUrl = useMemo(() => buildListUrl(workspace.actions, workspace.id), [workspace.actions, workspace.id]);
  const actions = useJoinFormSectionActions({ fr: !en, listUrl, organizationId: workspace.id });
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
  const rows: Array<JoinableActionItem | JoinableActionHistoryItem> = tab === "upcoming" ? upcoming : tab === "registered" ? registered : history;

  return (
    <section className="space-y-3 rounded-2xl border border-emerald-100 bg-white p-4" aria-label={en ? "Organization registrations" : "Inscriptions aux collectes"}>
      <div role="tablist" aria-label={en ? "Collection views" : "Vues des collectes"} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(["upcoming", "registered", "history"] as const).map((id) => (
          <button key={id} type="button" role="tab" id={`organization-collections-tab-${id}`} aria-controls={`organization-collections-panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)} className="min-h-11 rounded-xl border border-emerald-200 px-3 py-2 text-sm font-semibold aria-selected:bg-emerald-700 aria-selected:text-white">
            {formatTabLabel(id, en)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`organization-collections-panel-${tab}`} aria-labelledby={`organization-collections-tab-${tab}`} className="space-y-3">
        {actions.loading ? <p role="status">{en ? "Loading registrations…" : "Chargement des inscriptions…"}</p> : null}
        {actions.error ? <p role="alert">{actions.error}</p> : null}
        {actions.notice ? <p role="status">{actions.notice}</p> : null}
        {!actions.loading && !actions.error && rows.length === 0 ? <p>{tab === "upcoming" ? (en ? "No public upcoming collection is open for registration." : "Aucune collecte publique à venir n’est actuellement admissible à l’inscription.") : tab === "registered" ? (en ? "No active registration for this organization." : "Aucune inscription active pour cette organisation.") : (en ? "No registration history for this organization." : "Aucun historique d’inscription pour cette organisation.")}</p> : null}
        <ul className="divide-y divide-emerald-100">
          {rows.map((item) => {
            const isRegistered = isCurrentRegistration(item);
            const name = workspace.actions.find((collection) => collection.id === item.id)?.title ?? item.actionTitle ?? item.location_label;
            return (
              <li key={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">{name}</p>
                  <p className="text-sm text-slate-600">{item.action_date} · {item.location_label}</p>
                  {isRegistered ? <p className="text-sm text-emerald-800">{item.participationStatus === "pending" ? (en ? "Pending approval" : "En attente de validation") : (en ? "Registered" : "Inscription confirmée")}</p> : null}
                </div>
                {tab === "upcoming" ? isRegistered ? <CmmButton size="sm" tone="secondary" disabled={busy} onClick={() => actions.requestLeave(item.id)}>{en ? "Cancel registration" : "Annuler l’inscription"}</CmmButton> : <CmmButton size="sm" disabled={busy || !actions.authenticated} onClick={() => actions.requestJoin(item.id)}>{en ? "Join" : "Rejoindre"}</CmmButton> : tab === "registered" ? <CmmButton size="sm" tone="secondary" disabled={busy} onClick={() => actions.requestLeave(item.id)}>{en ? "Cancel registration" : "Annuler l’inscription"}</CmmButton> : null}
              </li>
            );
          })}
        </ul>
      </div>
      <JoinFormConfirmationDialog fr={!en} mode={actions.pendingLeaveActionId ? "leave" : "join"} pendingAction={pendingAction} onClose={actions.closePendingActions} onConfirm={actions.pendingLeaveActionId ? actions.confirmPendingLeave : actions.confirmPendingJoin} />
    </section>
  );
}
