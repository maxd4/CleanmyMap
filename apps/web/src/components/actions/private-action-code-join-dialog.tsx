"use client";

import { useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";

type PrivateActionPreview = { id: string; title: string; date: string; meetingTime: string | null; location: string; organizer: string | null };

export function PrivateActionCodeJoinDialog({ fr, onClose }: { fr: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [action, setAction] = useState<PrivateActionPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);

  async function submitCode() {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/actions/private-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const body = await response.json();
      if (!response.ok || !body?.action) throw new Error(body?.error ?? (fr ? "Code invalide ou action indisponible." : "Invalid code or unavailable action."));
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

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="private-code-join-title" className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-4"><h2 id="private-code-join-title" className="text-lg font-black text-slate-950">{fr ? "Rejoindre une action privée" : "Join a private action"}</h2><button type="button" className="rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100" onClick={onClose} aria-label={fr ? "Fermer" : "Close"}>×</button></div>
      {!action ? <><label className="cmm-field"><span className="cmm-field-label">{fr ? "Code d’accès" : "Access code"}</span><input autoComplete="off" maxLength={8} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} className="cmm-field-control font-mono uppercase tracking-widest" placeholder="ABCD2345" /></label><CmmButton type="button" tone="primary" variant="pill" size="md" disabled={busy || code.length !== 8} onClick={() => { void submitCode(); }}>{fr ? "Rechercher l’action" : "Find action"}</CmmButton></> : <div className="space-y-3 rounded-xl border border-slate-200 p-4"><h3 className="font-bold text-slate-950">{action.title}</h3><p className="text-sm text-slate-700">{action.date}{action.meetingTime ? ` · ${action.meetingTime}` : ""}<br />{action.location}{action.organizer ? ` · ${action.organizer}` : ""}</p><CmmButton type="button" tone="primary" variant="pill" size="md" disabled={busy || Boolean(message?.includes("confirmée") || message?.includes("confirmed"))} onClick={() => { void register(); }}>{fr ? "Confirmer mon inscription" : "Confirm my registration"}</CmmButton></div>}
      {message ? <p role="status" className="text-sm font-medium text-slate-700">{message}{needsSignIn ? <> <a className="font-bold text-emerald-800 underline" href={`/sign-in?redirect_url=${encodeURIComponent("/sections/rejoindre-une-action")}`}>{fr ? "Se connecter" : "Sign in"}</a></> : null}</p> : null}
    </section>
  </div>;
}
