"use client";

import { useCallback, useEffect, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import type { SpogomiTeamSelectionConfig, SpogomiTeamSelectionQuestion } from "@/lib/spogomi/team-selection-service";

type ApplicationDecision = { decision: string; team_challenge_decision: string; team_challenge_reason: string | null; reason: string; actor_clerk_id: string; decided_at: string };
type Application = { id: string; divisionId: string; teamName: string; referrerClerkId: string; members: { memberId: string; name: string }[]; answers: Record<string, string>; questionnaireVersion: string; questionnaireSnapshot: SpogomiTeamSelectionQuestion[]; challengeDurationMinutes: number; challengeComment: string; challengePhotoUrl: string | null; challengePhotoDeleted: boolean; status: string; revision: number; selectedTeamId: string | null; rosterMembers: { member_ordinal: number; declared_member_id: string; declared_name: string; participant_id: string | null; team_id: string }[]; submittedAt: string; decisions: ApplicationDecision[] };
type ChallengeDecision = "pending" | "approved" | "rejected";
function errorText(value: unknown): string { return value && typeof value === "object" && typeof (value as { error?: unknown }).error === "string" ? (value as { error: string }).error : "Le parcours collectif est indisponible."; }
const emptyConfig: SpogomiTeamSelectionConfig = { enabled: false, maximumSelectedTeams: 35, questions: [], revision: 0 };

export function SpogomiTeamApplicationsPanel({ eventId, compositionRevision }: { eventId: string; compositionRevision: number }) {
  const [config, setConfig] = useState(emptyConfig);
  const [apps, setApps] = useState<Application[]>([]);
  const [convertedCompositionRevision, setConvertedCompositionRevision] = useState<number | null>(null);
  const [maximum, setMaximum] = useState("");
  const [questions, setQuestions] = useState<SpogomiTeamSelectionQuestion[]>([]);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [challengeDecision, setChallengeDecision] = useState<Record<string, ChallengeDecision>>({});
  const [challengeReason, setChallengeReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endpoint = `/api/spogomi/events/${encodeURIComponent(eventId)}/team-applications/review`;
  const currentCompositionRevision = convertedCompositionRevision ?? compositionRevision;
  const load = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(errorText(body));
    const loaded = body?.config as SpogomiTeamSelectionConfig | undefined;
    const loadedApps = (Array.isArray(body?.applications) ? body.applications : []) as Application[];
    setConfig(loaded ?? emptyConfig);
    setMaximum(loaded?.maximumSelectedTeams === null || loaded?.maximumSelectedTeams === undefined ? "" : String(loaded.maximumSelectedTeams));
    setQuestions(Array.isArray(loaded?.questions) ? loaded.questions : []);
    setApps(loadedApps);
    setChallengeDecision((current) => Object.fromEntries(loadedApps.map((item) => [item.id, current[item.id] ?? item.decisions.at(-1)?.team_challenge_decision ?? "pending"])));
    setChallengeReason((current) => Object.fromEntries(loadedApps.map((item) => [item.id, current[item.id] ?? item.decisions.at(-1)?.team_challenge_reason ?? ""])));
  }, [endpoint]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => { void load().catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chargement impossible."); }); }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [load]);
  async function mutate(payload: Record<string, unknown>) {
    setBusy(true); setError(null);
    try { const response = await fetch(endpoint, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }); const body = await response.json().catch(() => null); if (!response.ok) throw new Error(errorText(body)); if (body?.conversion && Number.isInteger(body.conversion.compositionRevision)) setConvertedCompositionRevision(body.conversion.compositionRevision); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Modification impossible."); }
    finally { setBusy(false); }
  }
  function addQuestion() { setQuestions((current) => [...current, { id: crypto.randomUUID(), prompt: "", required: true, critical: false, kind: "text" }]); }

  return <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5" aria-labelledby="spogomi-team-applications-title">
    <div><h2 id="spogomi-team-applications-title" className="text-lg font-black">Candidatures collectives World Cup</h2><p className="mt-1 text-sm text-slate-600">Le mode reste désactivé tant que vous ne l’activez pas. La sélection est humaine; aucune note ou priorité automatique n’est calculée. Les identités CleanMyMap des trois compétiteurs se vérifient après conversion via le parcours de liaison existant.</p></div>
    <div className="grid gap-3 md:grid-cols-[auto_12rem]"><label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={config.enabled} onChange={(event) => setConfig((current) => ({ ...current, enabled: event.target.checked }))} />Activer pour cette édition</label><label className="text-sm font-bold">Maximum d’équipes sélectionnées<input type="number" min="1" value={maximum} onChange={(event) => setMaximum(event.target.value)} placeholder="Sans plafond" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" /></label></div>
    <div className="space-y-3"><h3 className="font-bold">Questionnaire de candidature</h3>{questions.map((question, index) => <fieldset key={question.id} className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-[1fr_auto_auto_auto]"><label className="text-sm font-semibold">Question<textarea value={question.prompt} maxLength={500} onChange={(event) => setQuestions((current) => current.map((item, i) => i === index ? { ...item, prompt: event.target.value } : item))} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-2" /></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={question.required} onChange={(event) => setQuestions((current) => current.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))} />Obligatoire</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={question.critical} onChange={(event) => setQuestions((current) => current.map((item, i) => i === index ? { ...item, critical: event.target.checked } : item))} />Critique</label><CmmButton type="button" size="sm" tone="secondary" onClick={() => setQuestions((current) => current.filter((_, i) => i !== index))}>Retirer</CmmButton></fieldset>)}<CmmButton type="button" size="sm" tone="secondary" onClick={addQuestion}>Ajouter une question</CmmButton></div>
    <CmmButton type="button" disabled={busy || questions.length === 0 || questions.some((question) => !question.prompt.trim())} onClick={() => void mutate({ operation: "configure", enabled: config.enabled, maximumSelectedTeams: maximum.trim() ? Number(maximum) : null, questions, expectedRevision: config.revision })}>Enregistrer la configuration</CmmButton>
    {error ? <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p> : null}
    <div className="space-y-4"><h3 className="font-black">File de candidatures ({apps.length})</h3>{apps.length === 0 ? <p className="text-sm text-slate-600">Aucun dossier soumis.</p> : apps.map((application) => <article key={application.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h4 className="font-black">{application.teamName}</h4><span className="text-sm font-bold">{application.status}</span></div>
      <p className="text-xs text-slate-600">Référent {application.referrerClerkId} · soumis le {new Date(application.submittedAt).toLocaleString("fr-FR")}</p>
      <ul className="list-inside list-disc text-sm">{application.members.map((member) => <li key={member.memberId}>{member.name}</li>)}</ul>
      <section aria-label="Questionnaire reçu"><p className="text-xs font-semibold text-slate-600">Version du questionnaire : {application.questionnaireVersion}</p>{application.questionnaireSnapshot.length ? <dl className="mt-2 space-y-2">{application.questionnaireSnapshot.map((question) => <div key={question.id}><dt className="text-sm font-bold">{question.prompt}{question.critical ? " · critique" : question.required ? " · obligatoire" : " · facultative"}</dt><dd className="whitespace-pre-wrap text-sm text-slate-700">{application.answers[question.id] || "Sans réponse"}</dd></div>)}</dl> : <p className="mt-2 text-sm text-amber-800">Le contenu historique du questionnaire n’est pas disponible pour ce dossier antérieur au snapshot versionné.</p>}</section>
      <div className="rounded-lg bg-slate-50 p-3 text-sm"><strong>Défi {application.challengeDurationMinutes} minutes déclarées</strong><p className="mt-1">{application.challengeComment}</p>{application.challengePhotoUrl ? <a href={application.challengePhotoUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-bold text-emerald-800 underline" aria-describedby="cmm-new-tab-hint">Consulter la photo privée (lien temporaire)</a> : <p className="mt-2 text-rose-700">{application.challengePhotoDeleted ? "Photo privée supprimée conformément à la durée de conservation." : "Photo privée indisponible."}</p>}</div>
      {application.decisions.map((decision, index) => <p key={`${decision.decided_at}-${index}`} className="text-xs text-slate-600">Dossier {decision.decision} · défi {decision.team_challenge_decision}{decision.team_challenge_reason ? ` (${decision.team_challenge_reason})` : ""} · {decision.reason} · {decision.actor_clerk_id} · {decision.decided_at}</p>)}
      {["submitted", "waitlisted", "selected"].includes(application.status) ? <div className="space-y-2">
        <label className="block text-sm font-bold">Décision explicite sur le défi Team<select value={challengeDecision[application.id] ?? "pending"} onChange={(event) => setChallengeDecision((current) => ({ ...current, [application.id]: event.target.value as ChallengeDecision }))} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3"><option value="pending">Pas encore décidé</option><option value="approved">Défi validé</option><option value="rejected">Défi refusé</option></select></label>
        {challengeDecision[application.id] !== "pending" ? <label className="block text-sm font-bold">Motif pour le défi Team<textarea value={challengeReason[application.id] ?? ""} onChange={(event) => setChallengeReason((current) => ({ ...current, [application.id]: event.target.value }))} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-2" /></label> : null}
        <label className="block text-sm font-bold">Motif de décision<textarea value={reason[application.id] ?? ""} onChange={(event) => setReason((current) => ({ ...current, [application.id]: event.target.value }))} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-2" /></label>
        <div className="flex flex-wrap gap-2">{(["selected", "waitlisted", "rejected"] as const).map((decision) => <CmmButton key={decision} type="button" size="sm" tone={decision === "rejected" ? "secondary" : "primary"} disabled={busy || !reason[application.id]?.trim() || (decision === "selected" && (challengeDecision[application.id] !== "approved" || !challengeReason[application.id]?.trim()))} onClick={() => void mutate({ operation: "decision", applicationId: application.id, decision, reason: reason[application.id], expectedRevision: application.revision, teamChallengeDecision: challengeDecision[application.id] ?? "pending", teamChallengeReason: (challengeDecision[application.id] ?? "pending") === "pending" ? null : challengeReason[application.id] ?? "" })}>{decision === "selected" ? "Sélectionner" : decision === "waitlisted" ? "Liste d’attente" : "Refuser"}</CmmButton>)}</div>
      </div> : null}
      {application.status === "selected" && !application.selectedTeamId ? <CmmButton type="button" disabled={busy} onClick={() => void mutate({ operation: "convert", applicationId: application.id, expectedCompositionRevision: currentCompositionRevision })}>Créer l’équipe dans le roster officiel</CmmButton> : null}
      {application.selectedTeamId ? <p className="text-sm font-bold text-emerald-800">Roster créé · équipe {application.selectedTeamId}. Les membres pourront relier leur compte dans le parcours d’identité existant.</p> : null}
      {application.rosterMembers.length ? <ul className="rounded-lg bg-emerald-50 p-3 text-sm" aria-label="Correspondance des membres convertis">{application.rosterMembers.map((member) => <li key={member.member_ordinal}>{member.declared_name} → place {member.participant_id ?? "supprimée"} · équipe {member.team_id}</li>)}</ul> : null}
    </article>)}</div>
  </section>;
}
