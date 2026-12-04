"use client";

import { useEffect, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";

type PrivateActionPreview = { id: string; title: string; date: string; meetingTime: string | null; location: string; organizer: string | null };

export function PrivateActionCodeJoinDialog({ fr, onClose }: { fr: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [action, setAction] = useState<PrivateActionPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [shareDemographicCategory, setShareDemographicCategory] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [shareConsentLoading, setShareConsentLoading] = useState(false);

  useEffect(() => {
    if (!action) return;
    let active = true;
    void fetch(`/api/actions/${encodeURIComponent(action.id)}/demographic-share-consent`, { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const payload = await response.json() as { enabled?: boolean };
      if (active) setShareDemographicCategory(payload.enabled === true);
    }).finally(() => { if (active) setShareConsentLoading(false); });
    return () => { active = false; };
  }, [action]);

  async function submitCode() {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/actions/private-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const body = await response.json();
      if (!response.ok || !body?.action) throw new Error(body?.error ?? (fr ? "Code invalide ou action indisponible." : "Invalid code or unavailable action."));
      setShareConsentLoading(true);
      setAction(body.action as PrivateActionPreview);
    } catch (error) { setMessage(error instanceof Error ? error.message : (fr ? "Une erreur est survenue." : "An error occurred.")); }
    finally { setBusy(false); }
  }

  async function register() {
    if (!action) return;
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/actions/private-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, actionId: action.id, intent: "register" }) });
      const body = await response.json();
      if (response.status === 401) { setNeedsSignIn(true); throw new Error(fr ? "Connectez-vous pour confirmer votre inscription, puis saisissez à nouveau le code." : "Sign in to confirm your registration, then enter the code again."); }
      if (!response.ok) throw new Error(body?.error ?? (fr ? "Inscription impossible." : "Unable to register."));
      setMessage(fr ? "Inscription confirmée. Votre présence effective sera enregistrée lors du pointage." : "Registration confirmed. Your attendance will be recorded at check-in.");
    } catch (error) { setMessage(error instanceof Error ? error.message : (fr ? "Une erreur est survenue." : "An error occurred.")); }
    finally { setBusy(false); }
  }

  async function changeDemographicSharing(enabled: boolean) {
    if (!action) return;
    setBusy(true); setShareMessage(null);
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(action.id)}/demographic-share-consent`, { method: enabled ? "POST" : "DELETE" });
      if (response.status === 401) { setNeedsSignIn(true); throw new Error(fr ? "Connectez-vous pour modifier cette autorisation." : "Sign in to change this permission."); }
      if (!response.ok) throw new Error(fr ? "Autorisation indisponible." : "Permission unavailable.");
      setShareDemographicCategory(enabled);
      setShareMessage(enabled ? (fr ? "Partage autorisé pour cette action. Révocation possible à tout moment." : "Sharing enabled for this action. You can revoke it at any time.") : (fr ? "Partage retiré pour cette action." : "Sharing revoked for this action."));
    } catch (error) { setShareMessage(error instanceof Error ? error.message : (fr ? "Autorisation indisponible." : "Permission unavailable.")); }
    finally { setBusy(false); }
  }

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="private-code-join-title" className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-4"><h2 id="private-code-join-title" className="text-lg font-black text-slate-950">{fr ? "Rejoindre une action privée" : "Join a private action"}</h2><button type="button" className="rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100" onClick={onClose} aria-label={fr ? "Fermer" : "Close"}>×</button></div>
      {!action ? <><label className="cmm-field"><span className="cmm-field-label">{fr ? "Code d’accès" : "Access code"}</span><input autoComplete="off" maxLength={8} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} className="cmm-field-control font-mono uppercase tracking-widest" placeholder="ABCD2345" /></label><CmmButton type="button" tone="primary" variant="pill" size="md" disabled={busy || code.length !== 8} onClick={() => { void submitCode(); }}>{fr ? "Rechercher l’action" : "Find action"}</CmmButton></> : <div className="space-y-3 rounded-xl border border-slate-200 p-4"><h3 className="font-bold text-slate-950">{action.title}</h3><p className="text-sm text-slate-700">{action.date}{action.meetingTime ? ` · ${action.meetingTime}` : ""}<br />{action.location}{action.organizer ? ` · ${action.organizer}` : ""}</p><label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-800"><input type="checkbox" aria-label={fr ? "Autoriser le partage de la catégorie démographique pour cette action" : "Allow sharing the demographic category for this action"} checked={shareDemographicCategory} disabled={busy || shareConsentLoading} onChange={(event) => { void changeDemographicSharing(event.target.checked); }} className="mt-0.5" /><span>{fr ? "J’autorise le partage de ma catégorie démographique personnelle avec les responsables de cette action. Ce choix est facultatif, indépendant de mon inscription et révocable." : "I allow this action’s organizers to use my personal demographic category. This is optional, separate from registration, and can be revoked."}</span></label>{shareMessage ? <p role="status" className="text-xs text-slate-700">{shareMessage}</p> : null}<CmmButton type="button" tone="primary" variant="pill" size="md" disabled={busy || Boolean(message?.includes("confirmée") || message?.includes("confirmed"))} onClick={() => { void register(); }}>{fr ? "Confirmer mon inscription" : "Confirm my registration"}</CmmButton></div>}
      {message ? <p role="status" className="text-sm font-medium text-slate-700">{message}{needsSignIn ? <> <a className="font-bold text-emerald-800 underline" href={`/sign-in?redirect_url=${encodeURIComponent("/sections/rejoindre-une-action")}`}>{fr ? "Se connecter" : "Sign in"}</a></> : null}</p> : null}
    </section>
  </div>;
}
