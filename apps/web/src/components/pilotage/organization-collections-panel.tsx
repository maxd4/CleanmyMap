import { useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

export function OrganizationCollectionsPanel({
  workspace,
  locale,
  busy,
  offset,
  onPage,
  onCreateAction,
  onDuplicateAction,
  onManageAction,
  onDayAction,
  onDetachAction,
  onMoveAction,
}: {
  workspace: OrganizationWorkspace;
  locale: "fr" | "en";
  busy: boolean;
  offset: number;
  onPage: (direction: "previous" | "next") => void;
  onCreateAction?: () => void;
  onDuplicateAction?: (actionId: string) => void;
  onManageAction?: (actionId: string) => void;
  onDayAction?: (actionId: string) => void;
  onDetachAction?: (actionId: string, siteId: string | null) => void;
  onMoveAction?: (actionId: string, siteId: string | null) => void;
}) {
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});
  const en = locale === "en";
  const canManage = workspace.role !== "member";
  const title = en ? "Organization collections" : "Collectes de l’organisation";
  const noActions = en ? "No collections on this page." : "Aucune collecte sur cette page.";
  const pending = en ? "Shared collection details are temporarily unavailable while the workspace updates." : "Les collectes partagées sont temporairement indisponibles pendant la mise à jour de l’espace.";
  const previous = en ? "Previous" : "Précédent";
  const next = en ? "Next" : "Suivant";
  const unlinkAction = en ? "Remove from organization" : "Retirer de l’organisation";
  const unlinkConfirmation = en
    ? "Detach this collection from the organization? The Action remains available in CleanMyMap; campaign links will also be removed."
    : "Détacher cette collecte de l’organisation ? L’action reste disponible dans CleanMyMap ; ses liens aux campagnes seront également retirés.";
  const duplicateLabel = en ? "Duplicate collection" : "Dupliquer la collecte";
  const manageActionLabel = en ? "Manage collection" : "Gérer la collecte";
  const dayActionLabel = en ? "Day of action" : "Jour J";
  const moveLabel = en ? "Move location" : "Déplacer l’établissement";
  const centralLabel = en ? "Central" : "Siège";

  return (
    <CmmCard className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">{title}</h2>
        {canManage && onCreateAction ? <CmmButton onClick={onCreateAction}>{en ? "Create a collection" : "Créer une collecte"}</CmmButton> : null}
      </div>
      {workspace.collections_available === false ? <p role="status">{pending}</p> : workspace.actions.length ? (
        <ul className="divide-y divide-border">
          {workspace.actions.map((action) => (
            <li key={action.id} className="py-3">
              <time dateTime={action.action_date}>{action.action_date}</time>
              <span> · {action.title} · {action.status}</span>
              {canManage && action.can_manage ? <div className="mt-2 flex flex-wrap gap-2">
                {onManageAction ? <CmmButton onClick={() => onManageAction(action.id)} size="sm">{manageActionLabel}</CmmButton> : null}
                {onDayAction ? <CmmButton onClick={() => onDayAction(action.id)} size="sm">{dayActionLabel}</CmmButton> : null}
                <CmmButton onClick={() => onDuplicateAction?.(action.id)} size="sm">{duplicateLabel}</CmmButton>
                {onDetachAction ? <CmmButton tone="critical" size="sm" disabled={busy} onClick={() => { if (window.confirm(unlinkConfirmation)) onDetachAction(action.id, action.site_id); }}>{unlinkAction}</CmmButton> : null}
              </div> : null}
              {(workspace.role === "owner" || workspace.role === "manager") && onMoveAction ? <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); const target = moveTargets[action.id] ?? action.site_id ?? ""; onMoveAction(action.id, target || null); }}>
                <label>{moveLabel}<select aria-label={`${moveLabel}: ${action.title}`} value={moveTargets[action.id] ?? action.site_id ?? ""} onChange={event => setMoveTargets(current => ({ ...current, [action.id]: event.target.value }))}><option value="">{centralLabel}</option>{workspace.sites.filter(site => !site.archived_at).map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
                <CmmButton type="submit" size="sm" disabled={busy || (moveTargets[action.id] ?? action.site_id ?? "") === (action.site_id ?? "")}>{en ? "Move" : "Déplacer"}</CmmButton>
              </form> : null}
            </li>
          ))}
        </ul>
      ) : <p>{noActions}</p>}
      <nav aria-label={en ? "Collection pages" : "Pages de collectes"} className="flex gap-3">
        <button type="button" disabled={busy || offset === 0} onClick={() => onPage("previous")}>{previous}</button>
        <button type="button" disabled={busy || !workspace.actions_has_more} onClick={() => onPage("next")}>{next}</button>
      </nav>
    </CmmCard>
  );
}
