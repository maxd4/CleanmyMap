"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { CmmButton } from "@/components/ui/cmm-button";
import type { SpogomiTeamSelectionConfig } from "@/lib/spogomi/team-selection-service";

type Division = { id: string; label: string };
type OwnApplication = { id: string; team_name: string; status: string; submitted_at: string };
function errorText(value: unknown): string { return value && typeof value === "object" && typeof (value as { error?: unknown }).error === "string" ? (value as { error: string }).error : "La candidature n’a pas pu être envoyée."; }
const statusLabel: Record<string, string> = { submitted: "À examiner", selected: "Sélectionnée", waitlisted: "Liste d’attente", rejected: "Refusée", withdrawn: "Retirée", converted: "Intégrée au roster" };

export function SpogomiTeamApplicationCard({ eventId, divisions, config, isAuthenticated, signInHref, applicationOpen }: { eventId: string; divisions: Division[]; config: SpogomiTeamSelectionConfig; isAuthenticated: boolean; signInHref: string; applicationOpen: boolean }) {
  const [teamName, setTeamName] = useState("");
  const [divisionId, setDivisionId] = useState(divisions[0]?.id ?? "");
  const [names, setNames] = useState(["", "", ""]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comment, setComment] = useState("");
  const [membersConsent, setMembersConsent] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [ownApplications, setOwnApplications] = useState<OwnApplication[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const alreadyConverted = ownApplications.some((item) => item.status === "converted");
  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    void fetch(`/api/spogomi/events/${encodeURIComponent(eventId)}/team-applications`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorText(body));
      if (active) setOwnApplications(Array.isArray(body?.applications) ? body.applications : []);
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Statut indisponible."); });
    return () => { active = false; };
  }, [eventId, isAuthenticated]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!photo) { setError("Ajoutez la photo privée du défi collectif."); return; }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("divisionId", divisionId);
      form.set("teamName", teamName);
      form.set("members", JSON.stringify(names.map((name) => ({ memberId: crypto.randomUUID(), name: name.trim() }))));
      form.set("answers", JSON.stringify(answers));
      form.set("challengeComment", comment);
      form.set("membersConsent", membersConsent ? "yes" : "no");
      form.set("photo", photo);
      const response = await fetch(`/api/spogomi/events/${encodeURIComponent(eventId)}/team-applications`, { method: "POST", body: form });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorText(body));
      const refreshed = await fetch(`/api/spogomi/events/${encodeURIComponent(eventId)}/team-applications`, { cache: "no-store" });
      const current = await refreshed.json().catch(() => null);
      setOwnApplications(Array.isArray(current?.applications) ? current.applications : []);
      setTeamName(""); setNames(["", "", ""]); setAnswers({}); setComment(""); setMembersConsent(false); setPhoto(null);
      const input = document.getElementById(`spogomi-team-application-photo-${eventId}`) as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (reason) { setError(reason instanceof Error ? reason.message : "La candidature n’a pas pu être envoyée."); }
    finally { setBusy(false); }
  }
  async function withdraw(applicationId: string) {
    setError(null); setBusy(true);
    try {
      const response = await fetch(`/api/spogomi/events/${encodeURIComponent(eventId)}/team-applications`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationId }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorText(body));
      setOwnApplications((current) => current.map((item) => item.id === applicationId ? { ...item, status: "withdrawn" } : item));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "La candidature n’a pas pu être retirée."); }
    finally { setBusy(false); }
  }
  return <section id="team-application" className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5" aria-labelledby="spogomi-team-application-title">
    <div><h2 id="spogomi-team-application-title" className="text-xl font-black text-emerald-950">Candidature collective World Cup</h2><p className="mt-1 text-sm text-slate-700">Ce parcours demande une équipe de trois, un questionnaire de candidature et un défi déclaré de 30 minutes. La photo est privée et consultée par les organisateurs. Une candidature ne crée pas d’inscription sportive avant la sélection.</p></div>
    {isAuthenticated ? <>
      {ownApplications.length > 0 ? <div className="space-y-2" aria-label="Vos candidatures">{ownApplications.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-sm"><p><strong>{item.team_name}</strong> · {statusLabel[item.status] ?? item.status}</p>{["submitted", "waitlisted"].includes(item.status) ? <CmmButton type="button" size="sm" tone="secondary" disabled={busy} onClick={() => void withdraw(item.id)}>Retirer</CmmButton> : null}</div>)}</div> : null}
      {alreadyConverted ? <p className="rounded-lg border border-emerald-300 bg-white p-3 text-sm font-semibold text-emerald-950">Votre candidature a été convertie en équipe officielle. Une nouvelle candidature collective n’est pas possible pour cette édition.</p> : null}
      {!applicationOpen ? <p className="rounded-lg border border-amber-300 bg-white p-3 text-sm font-semibold text-amber-950">La période de candidature collective est fermée. Le dépôt est possible uniquement lorsque l’édition publiée a ouvert ses inscriptions.</p> : null}
      {!alreadyConverted && applicationOpen ? <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm font-bold">Nom proposé pour l’équipe<input required maxLength={80} value={teamName} onChange={(event) => setTeamName(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" /></label>
        {divisions.length > 1 ? <label className="block text-sm font-bold">Division World Cup<select value={divisionId} onChange={(event) => setDivisionId(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">{divisions.map((division) => <option key={division.id} value={division.id}>{division.label}</option>)}</select></label> : null}
        <fieldset className="space-y-2"><legend className="text-sm font-black">Trois membres distincts</legend>{names.map((name, index) => <label key={index} className="block text-sm font-semibold">Membre {index + 1}<input required maxLength={160} value={name} onChange={(event) => setNames((current) => current.map((value, i) => i === index ? event.target.value : value))} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" /></label>)}<p className="text-xs text-slate-600">Les trois personnes peuvent fournir leurs comptes CleanMyMap après la sélection.</p></fieldset>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={membersConsent} onChange={(event) => setMembersConsent(event.target.checked)} className="mt-1" /><span>Je confirme avoir l’accord des trois membres pour transmettre leurs noms, réponses et photo de défi aux organisateurs afin d’examiner cette candidature.</span></label>
        {config.questions.map((question) => <label key={question.id} className="block text-sm font-bold">{question.prompt}<span className="ml-2 text-xs font-medium text-slate-600">{question.critical ? "Question critique" : question.required ? "Obligatoire" : "Facultative"}</span><textarea required={question.required} maxLength={4000} value={answers[question.id] ?? ""} onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3" /></label>)}
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-white p-4"><h3 className="font-black">Défi collectif — 30 minutes déclarées</h3><label className="block text-sm font-bold">Court commentaire<textarea required maxLength={500} value={comment} onChange={(event) => setComment(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-3" /></label><label className="block text-sm font-bold">Photo privée du défi<input id={`spogomi-team-application-photo-${eventId}`} required type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" /></label></div>
        {error ? <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p> : null}
        <CmmButton type="submit" disabled={busy}>{busy ? "Envoi…" : "Déposer la candidature"}</CmmButton>
      </form> : null}
    </> : <p className="text-sm text-slate-700">Connectez-vous pour déposer une candidature collective. <Link className="font-bold text-emerald-800 underline" href={signInHref}>Se connecter</Link></p>}
  </section>;
}
