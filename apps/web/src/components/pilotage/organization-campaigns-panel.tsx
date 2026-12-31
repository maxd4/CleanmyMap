"use client";

import { useEffect, useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { organizationCampaignCalendarSchema, type OrganizationWorkspace } from "@/lib/organizations/contracts";

type Command = (organizationId: string, command: Record<string, unknown>) => void;

function campaignStateLabel(state: "draft" | "active" | "completed" | "archived", locale: "fr" | "en") {
  const labels = {
    en: { draft: "Draft", active: "Active", completed: "Completed", archived: "Archived" },
    fr: { draft: "Brouillon", active: "En cours", completed: "Terminée", archived: "Archivée" },
  };
  return labels[locale][state];
}

export function OrganizationCampaignsPanel({ workspace, locale, busy, onMutate, active = true }: {
  workspace: OrganizationWorkspace;
  locale: "fr" | "en";
  busy: boolean;
  onMutate: Command;
  active?: boolean;
}) {
  const [title, setTitle] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [targetActions, setTargetActions] = useState("");
  const [editing, setEditing] = useState<{ id: string; title: string; startsOn: string; endsOn: string; target: string } | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState("");
  const [selectedAction, setSelectedAction] = useState("");
  const [calendar, setCalendar] = useState<{ organizationId: string; rows: ReturnType<typeof organizationCampaignCalendarSchema.parse> } | null>(null);
  const [calendarErrorOrganization, setCalendarErrorOrganization] = useState("");
  const en = locale === "en";
  const text = en
    ? {
      title: "Campaigns, challenges and support",
      intro: "Track engagement challenges and non-financial sponsorship through actions explicitly linked to this organization. No payment is recorded here.",
      create: "Create draft", name: "Campaign or challenge name", start: "Starts", end: "Ends", target: "Optional action target",
      save: "Save campaign", cancel: "Cancel", activate: "Activate", complete: "Close", archive: "Archive", edit: "Edit",
      all: "Choose", action: "Eligible collection", add: "Add to campaign", remove: "Remove", calendar: "Collection calendar",
      noActions: "No linked collections.", partial: "Partial list.", progress: "eligible completed collections", status: "State",
      period: "Campaign period", loading: "Loading campaign calendar…", error: "Campaign calendar unavailable.",
    }
    : {
      title: "Campagnes, challenges et soutien",
      intro: "Suivez les challenges d’engagement et le mécénat non financier à partir des actions explicitement rattachées à l’organisation. Aucun paiement n’est enregistré ici.",
      create: "Créer un brouillon", name: "Nom de la campagne ou du challenge", start: "Début", end: "Fin", target: "Objectif facultatif en actions",
      save: "Enregistrer la campagne", cancel: "Annuler", activate: "Activer", complete: "Clôturer", archive: "Archiver", edit: "Modifier",
      all: "Choisir", action: "Collecte admissible", add: "Ajouter à la campagne", remove: "Retirer", calendar: "Calendrier des collectes",
      noActions: "Aucune collecte rattachée.", partial: "Liste partielle.", progress: "collectes terminées admissibles", status: "État",
      period: "Période de la campagne", loading: "Chargement du calendrier des campagnes…", error: "Calendrier des campagnes indisponible.",
    };
  const canManage = workspace.role === "owner" || workspace.role === "manager";
  const actionsByCampaign = useMemo(() => new Map((calendar?.organizationId === workspace.id ? calendar.rows : []).map(row => [row.campaign_id, row])), [calendar, workspace.id]);
  const calendarLoading = active && canManage && calendar?.organizationId !== workspace.id && calendarErrorOrganization !== workspace.id;
  const calendarError = calendarErrorOrganization === workspace.id;
  useEffect(() => {
    if (!active || !canManage) return;
    const controller = new AbortController();
    void fetch(`/api/organizations?organizationId=${encodeURIComponent(workspace.id)}&view=campaign_calendar`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("campaign calendar unavailable");
        return organizationCampaignCalendarSchema.parse((await response.json()).campaigns);
      })
      .then(rows => { if (!controller.signal.aborted) setCalendar({ organizationId: workspace.id, rows }); })
      .catch(() => { if (!controller.signal.aborted) setCalendarErrorOrganization(workspace.id); });
    return () => controller.abort();
  }, [active, canManage, workspace.id]);
  const command = (id: string | null, state: "draft" | "active" | "completed" | "archived", values = { title, startsOn, endsOn, targetActions }) => onMutate(workspace.id, {
    operation: "campaign", campaignId: id, title: values.title,
    startsOn: values.startsOn, endsOn: values.endsOn,
    targetActions: values.targetActions ? Number(values.targetActions) : null, state,
  });

  return <CmmCard className="space-y-4">
    <h2 className="font-bold">{text.title}</h2>
    <p>{text.intro}</p>
    {calendarLoading ? <p role="status">{text.loading}</p> : null}{calendarError ? <p role="alert">{text.error}</p> : null}
    {canManage ? <form className="grid gap-3 md:grid-cols-2" onSubmit={event => { event.preventDefault(); command(null, "draft"); }}>
      <label className="grid gap-1">{text.name}<input value={title} required maxLength={120} onChange={event => setTitle(event.target.value)} /></label>
      <label className="grid gap-1">{text.target}<input type="number" min={1} max={10000} value={targetActions} onChange={event => setTargetActions(event.target.value)} /></label>
      <label className="grid gap-1">{text.start}<input type="date" required value={startsOn} onChange={event => setStartsOn(event.target.value)} /></label>
      <label className="grid gap-1">{text.end}<input type="date" required value={endsOn} onChange={event => setEndsOn(event.target.value)} /></label>
      <p className="md:col-span-2">{text.period}</p>
      <button className="md:col-span-2" disabled={busy || !startsOn || !endsOn || startsOn > endsOn}>{text.create}</button>
    </form> : null}
    {workspace.campaigns.map(campaign => {
      const progress = campaign.target_actions === null ? null : Math.min(100, Math.round(campaign.completed_actions / campaign.target_actions * 100));
      const linked = actionsByCampaign.get(campaign.id);
      const values = { title: campaign.title, startsOn: campaign.starts_on, endsOn: campaign.ends_on, targetActions: campaign.target_actions === null ? "" : String(campaign.target_actions) };
      return <article key={campaign.id} className="space-y-3 rounded border border-border p-3">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{campaign.title}</h3><p>{campaign.starts_on} – {campaign.ends_on} · {campaign.completed_actions}{campaign.target_actions === null ? "" : ` / ${campaign.target_actions}`} {text.progress} · {text.status}: {campaignStateLabel(campaign.state, locale)}</p></div>
          <div className="flex flex-wrap gap-2">{canManage && campaign.state === "draft" ? <>
            <button type="button" disabled={busy} onClick={() => setEditing({ id: campaign.id, title: values.title, startsOn: values.startsOn, endsOn: values.endsOn, target: values.targetActions })}>{text.edit}</button>
            <button type="button" disabled={busy} onClick={() => command(campaign.id, "active", values)}>{text.activate}</button>
            <button type="button" disabled={busy} onClick={() => command(campaign.id, "archived", values)}>{text.archive}</button>
          </> : canManage && campaign.state === "active" ? <>
            <button type="button" disabled={busy} onClick={() => setEditing({ id: campaign.id, title: values.title, startsOn: values.startsOn, endsOn: values.endsOn, target: values.targetActions })}>{text.edit}</button>
            <button type="button" disabled={busy} onClick={() => command(campaign.id, "completed", values)}>{text.complete}</button>
          </> : canManage && campaign.state === "completed" ? <button type="button" disabled={busy} onClick={() => command(campaign.id, "archived", values)}>{text.archive}</button> : null}</div>
        </div>
        {progress !== null ? <div className="h-3 rounded bg-slate-200" role="progressbar" aria-label={`${campaign.title}: ${text.progress}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-3 rounded bg-emerald-700" style={{ width: `${progress}%` }} /></div> : null}
        {editing?.id === campaign.id ? <form className="grid gap-2 md:grid-cols-2" onSubmit={event => { event.preventDefault(); command(campaign.id, campaign.state === "draft" ? "draft" : "active", { title: editing.title, startsOn: editing.startsOn, endsOn: editing.endsOn, targetActions: editing.target }); setEditing(null); }}>
          <label className="grid gap-1">{text.name}<input value={editing.title} required maxLength={120} onChange={event => setEditing({ ...editing, title: event.target.value })} /></label>
          {campaign.state === "draft" ? <>
            <label className="grid gap-1">{text.start}<input type="date" required value={editing.startsOn} onChange={event => setEditing({ ...editing, startsOn: event.target.value })} /></label>
            <label className="grid gap-1">{text.end}<input type="date" required value={editing.endsOn} onChange={event => setEditing({ ...editing, endsOn: event.target.value })} /></label>
            <label className="grid gap-1">{text.target}<input type="number" min={1} max={10000} value={editing.target} onChange={event => setEditing({ ...editing, target: event.target.value })} /></label>
          </> : null}
          <button disabled={busy || (campaign.state === "draft" && (!editing.startsOn || !editing.endsOn || editing.startsOn > editing.endsOn))}>{text.save}</button><button type="button" disabled={busy} onClick={() => setEditing(null)}>{text.cancel}</button>
        </form> : null}
        <section aria-label={`${text.calendar}: ${campaign.title}`}><h4 className="font-semibold">{text.calendar}</h4>
          {linked?.actions.length ? <ul className="list-disc pl-5">{linked.actions.map(action => <li key={action.id}><time dateTime={action.action_date}>{action.action_date}</time>{" · "}{action.title}{canManage && (campaign.state === "draft" || campaign.state === "active") ? <button type="button" disabled={busy} onClick={() => onMutate(workspace.id, { operation: "campaign_action", campaignId: campaign.id, actionId: action.id, remove: true })}>{text.remove}</button> : null}</li>)}</ul> : calendarLoading ? null : <p>{text.noActions}</p>}
          {linked?.actions_has_more ? <p>{text.partial}</p> : null}
        </section>
      </article>;
    })}
    {canManage ? <form className="grid gap-3 md:grid-cols-3" onSubmit={event => { event.preventDefault(); onMutate(workspace.id, { operation: "campaign_action", campaignId: selectedCampaign, actionId: selectedAction, remove: false }); }}>
      <label className="grid gap-1">{text.title}<select required value={selectedCampaign} onChange={event => setSelectedCampaign(event.target.value)}><option value="">{text.all}</option>{workspace.campaigns.filter(campaign => campaign.state === "draft" || campaign.state === "active").map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}</select></label>
      <label className="grid gap-1">{text.action}<select required value={selectedAction} onChange={event => setSelectedAction(event.target.value)}><option value="">{text.all}</option>{workspace.actions.map(action => <option key={action.id} value={action.id}>{action.title}</option>)}</select></label>
      <button className="self-end" disabled={busy || !selectedCampaign || !selectedAction}>{text.add}</button>
    </form> : null}
  </CmmCard>;
}
