"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, RefreshCw, X } from "lucide-react";
import type { ActionAccessMode } from "@/lib/actions/types";
import { createPrivateAccessCode } from "@/lib/actions/private-access-code-client";
import { CmmButton } from "@/components/ui/cmm-button";
import { QRCodeDialog } from "@/components/ui/qrcode-dialog";

type InviteLinkState = {
  active: boolean;
  url?: string;
  createdAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
};

type AccessProps = { accessMode: ActionAccessMode; actionId?: string | null; onChange: (mode: ActionAccessMode) => void; locale?: "fr" | "en"; showModeControl?: boolean; showLegend?: boolean; showInvitationManagement?: boolean; organizationScoped?: boolean; onInvitationUrlChange?: (url: string) => void };
export function PrivateActionAccessSection(props: AccessProps) {
  return <PrivateActionAccessSectionState {...props} />;
}
function PrivateActionAccessSectionState({
  accessMode,
  actionId,
  onChange,
  locale = "fr",
  showModeControl = true,
  showLegend = true,
  showInvitationManagement = true,
  organizationScoped = false,
  onInvitationUrlChange,
}: {
  accessMode: ActionAccessMode;
  actionId?: string | null;
  onChange: (mode: ActionAccessMode) => void;
  locale?: "fr" | "en";
  showModeControl?: boolean;
  showLegend?: boolean;
  showInvitationManagement?: boolean;
  organizationScoped?: boolean;
  onInvitationUrlChange?: (url: string) => void;
}) {
  const en = locale === "en";
  const [link, setLink] = useState<InviteLinkState | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accessCode, setAccessCode] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [codeSavePending, setCodeSavePending] = useState<string | null>(null);
  const codeBusy = Boolean(actionId && accessMode === "invite_link" && accessCode && codeSavePending === accessCode);
  const [codeSaved, setCodeSaved] = useState<boolean | null>(null);
  const requestId = useRef(0);
  const readController = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!actionId || accessMode !== "invite_link" || accessCode) return;
    let active = true;
    void fetch(`/api/actions/${encodeURIComponent(actionId)}/private-code`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error("private_code_status_unavailable");
        if (active) setCodeSaved(Boolean(body.active));
      })
      .catch(() => { if (active) setCodeSaved(false); });
    return () => { active = false; };
  }, [accessCode, accessMode, actionId]);

  useEffect(() => {
    if (!actionId || accessMode !== "invite_link" || !accessCode) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return null;
      setCodeSavePending(accessCode);
      return fetch(`/api/actions/${encodeURIComponent(actionId)}/private-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: accessCode }),
      });
    }).then(async (response) => {
      if (!response) return;
      if (!response.ok) throw new Error(en ? "Unable to save the private access code." : "Impossible d’enregistrer le code d’accès privé.");
      if (active) setCodeSaved(true);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : (en ? "An error occurred." : "Une erreur est survenue."));
    }).finally(() => { if (active) setCodeSavePending((pending) => pending === accessCode ? null : pending); });
    return () => { active = false; };
  }, [accessCode, accessMode, actionId, en]);

  useEffect(() => {
    const request = ++requestId.current;
    if (!actionId || accessMode !== "invite_link") {
      onInvitationUrlChange?.("");
      return;
    }
    const controller = new AbortController();
    readController.current = controller;
    let active = true;
    void fetch(`/api/actions/${encodeURIComponent(actionId)}/invite-link`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as InviteLinkState | null;
        if (!response.ok) throw new Error(en ? "Unable to read invitation link status." : "Impossible de lire l’état du lien d’invitation.");
        if (!body || typeof body.active !== "boolean" || (body.active && typeof body.url !== "string")) throw new Error(en ? "Invitation status is invalid." : "L’état du lien d’invitation est invalide.");
        if (active && request === requestId.current) {
          setLink(body);
          onInvitationUrlChange?.(body.active ? body.url ?? "" : "");
        }
      })
      .catch((cause) => { if (active && !controller.signal.aborted && request === requestId.current) { setLink(null); onInvitationUrlChange?.(""); setError(cause instanceof Error ? cause.message : (en ? "An error occurred." : "Une erreur est survenue.")); } });
    return () => { active = false; requestId.current += 1; controller.abort(); if (readController.current === controller) readController.current = null; };
  }, [accessMode, actionId, onInvitationUrlChange, en]);

  function beginMutation() {
    requestId.current += 1;
    readController.current?.abort();
    readController.current = null;
    return requestId.current;
  }

  async function generateLink() {
    if (!actionId || accessMode !== "invite_link") return;
    const request = beginMutation();
    setQrOpen(false);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/invite-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const body = await response.json().catch(() => null) as InviteLinkState | null;
      if (!response.ok || body?.active !== true || typeof body.url !== "string") throw new Error(en ? "Unable to generate invitation link." : "Impossible de générer le lien d’invitation.");
      if (request === requestId.current) { setLink(body); onInvitationUrlChange?.(body.url); }
    } catch (cause) {
      if (request === requestId.current) setError(cause instanceof Error ? cause.message : (en ? "An error occurred." : "Une erreur est survenue."));
    } finally {
      if (request === requestId.current) setBusy(false);
    }
  }

  async function revokeLink() {
    if (!actionId || accessMode !== "invite_link") return;
    const request = beginMutation();
    setQrOpen(false);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/invite-link`, { method: "DELETE" });
      if (!response.ok) throw new Error(en ? "Unable to revoke invitation link." : "Impossible de révoquer le lien d’invitation.");
      if (request === requestId.current) { setLink({ active: false, revokedAt: new Date().toISOString() }); onInvitationUrlChange?.(""); }
    } catch (cause) {
      if (request === requestId.current) setError(cause instanceof Error ? cause.message : (en ? "An error occurred." : "Une erreur est survenue."));
    } finally {
      if (request === requestId.current) setBusy(false);
    }
  }

  async function copyLink() {
    if (!link?.url) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError(en ? "Clipboard access is unavailable." : "Le presse-papiers est indisponible.");
    }
  }

  return (
    <section aria-labelledby="before-access-mode-title" className="space-y-2">
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend id="before-access-mode-title" className={showLegend ? "text-sm font-bold text-emerald-950 sm:col-span-2" : "sr-only"}>
          {en ? "Visibility" : "Visibilité"}
        </legend>
        {showModeControl ? (
          <AccessModeControls
            accessMode={accessMode}
            locale={locale}
            actionId={actionId}
            codeBusy={codeBusy}
            codeCopied={codeCopied}
            codeSaved={codeSaved}
            accessCode={accessCode}
            organizationScoped={organizationScoped}
            onChange={onChange}
            onGenerateCode={() => { setCodeSaved(false); setAccessCode(createPrivateAccessCode()); }}
            onCopyCode={async () => {
              if (!accessCode) return;
              try {
                await navigator.clipboard.writeText(accessCode);
                setCodeCopied(true);
              } catch {
                setError(en ? "Clipboard unavailable." : "Presse-papiers indisponible.");
              }
            }}
          />
        ) : null}
        {showInvitationManagement && accessMode === "invite_link" ? (
          <InvitationManagement
            actionId={actionId}
            locale={locale}
            busy={busy}
            copied={copied}
            error={error}
            link={link}
            qrOpen={qrOpen}
            onGenerate={() => { void generateLink(); }}
            onCopy={() => { void copyLink(); }}
            onRevoke={() => { void revokeLink(); }}
            onQrOpenChange={setQrOpen}
          />
        ) : null}
        {accessMode === "internal" ? <InternalAccessMessage locale={locale} /> : null}
      </fieldset>
    </section>
  );
}

type AccessModeControlsProps = {
  accessMode: ActionAccessMode;
  locale: "fr" | "en";
  actionId?: string | null;
  codeBusy: boolean;
  codeCopied: boolean;
  codeSaved: boolean | null;
  accessCode: string | null;
  organizationScoped: boolean;
  onChange: (mode: ActionAccessMode) => void;
  onGenerateCode: () => void;
  onCopyCode: () => Promise<void>;
};

function AccessModeControls(props: AccessModeControlsProps) {
  const en = props.locale === "en";
  return (
    <>
      <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm text-emerald-950 ${props.accessMode === "public" ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white"}`}>
        <input type="radio" name="before-access-mode" aria-label={en ? "Public" : "Publique"} checked={props.accessMode === "public"} onChange={() => props.onChange("public")} />
        <strong>{en ? "Public" : "Publique"}</strong>
      </label>
      <div className={`flex min-h-11 flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm text-emerald-950 ${props.accessMode === "invite_link" ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white"}`}>
        <label className="flex min-h-8 cursor-pointer items-center gap-2">
          <input type="radio" name="before-access-mode" aria-label={en ? "Private, by invitation" : "Privée, sur invitation"} checked={props.accessMode === "invite_link"} onChange={() => { if (!props.accessCode) props.onGenerateCode(); props.onChange("invite_link"); }} />
          <strong>{en ? "Private, by invitation" : "Privée, sur invitation"}</strong>
        </label>
        {props.accessMode === "invite_link" ? <InviteCodeControls {...props} /> : null}
      </div>
      {props.organizationScoped ? <InternalAccessOption {...props} /> : null}
    </>
  );
}

function InviteCodeControls(props: AccessModeControlsProps) {
  const en = props.locale === "en";
  return (
    <>
      {props.accessCode ? (
        <code className="rounded-md border border-emerald-200 bg-white px-2 py-1 font-mono font-bold tracking-widest" aria-label={en ? "Private access code" : "Code d’accès privé"}>{props.accessCode}</code>
      ) : (
        <span className="text-xs text-slate-600">{props.codeSaved ? (en ? "Code active" : "Code actif · régénérer pour le partager") : (en ? "Generate an access code" : "Générez un code d’accès")}</span>
      )}
      {props.accessCode ? (
        <CmmButton type="button" tone="secondary" variant="pill" size="sm" disabled={props.codeBusy || !props.actionId || props.codeSaved !== true} onClick={() => { void props.onCopyCode(); }}>
          {props.codeCopied ? <Check size={14} /> : <Copy size={14} />}{props.codeCopied ? en ? "Copied" : "Copié" : en ? "Copy" : "Copier"}
        </CmmButton>
      ) : null}
      <CmmButton type="button" tone="secondary" variant="pill" size="sm" disabled={props.codeBusy} onClick={props.onGenerateCode}>
        <RefreshCw size={14} />{en ? "Regenerate" : "Régénérer"}
      </CmmButton>
    </>
  );
}

function InternalAccessOption(props: AccessModeControlsProps) {
  const en = props.locale === "en";
  return (
    <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm text-emerald-950 sm:col-span-2 ${props.accessMode === "internal" ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white"}`}>
      <input type="radio" name="before-access-mode" aria-label={en ? "Internal, organization members only" : "Interne, membres de l’organisation"} checked={props.accessMode === "internal"} onChange={() => props.onChange("internal")} />
      <span><strong className="block">{en ? "Internal, organization members only" : "Interne, réservée aux membres"}</strong><span className="text-xs text-emerald-950">{en ? "Active members of this organization can view or join the collection." : "Les membres actifs de cette organisation peuvent consulter et rejoindre la collecte."}</span></span>
    </label>
  );
}

type InvitationManagementProps = {
  actionId?: string | null;
  locale: "fr" | "en";
  busy: boolean;
  copied: boolean;
  error: string | null;
  link: InviteLinkState | null;
  qrOpen: boolean;
  onGenerate: () => void;
  onCopy: () => void;
  onRevoke: () => void;
  onQrOpenChange: (open: boolean) => void;
};

function InvitationManagement(props: InvitationManagementProps) {
  const en = props.locale === "en";
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 sm:col-span-2">
      <div className="flex items-start gap-2"><Link2 size={15} className="mt-0.5 shrink-0" /><p>{en ? "Manage the existing invitation link." : "Gérez le lien d’invitation existant."}</p></div>
      {!props.actionId ? <p className="mt-1 text-xs text-amber-900/75">{en ? "Save to generate the link." : "Enregistrez pour générer le lien."}</p> : <InvitationLinkControls {...props} />}
      {props.error ? <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{props.error}</p> : null}
    </div>
  );
}

function InvitationLinkControls(props: InvitationManagementProps) {
  const en = props.locale === "en";
  const activeUrl = props.link?.active && props.link.url ? props.link.url : null;
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        <CmmButton type="button" tone="primary" variant="pill" size="sm" onClick={props.onGenerate} disabled={props.busy}>
          {props.busy ? <RefreshCw size={14} className="animate-spin" /> : <RefreshCw size={14} />}{props.link?.active ? en ? "Renew link" : "Renouveler le lien" : en ? "Generate link" : "Générer le lien"}
        </CmmButton>
        {activeUrl ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" onClick={props.onCopy}>{props.copied ? <Check size={14} /> : <Copy size={14} />}{props.copied ? en ? "Copied" : "Copié" : en ? "Copy" : "Copier"}</CmmButton> : null}
        {activeUrl ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" disabled={props.busy} onClick={() => props.onQrOpenChange(true)}>QR code</CmmButton> : null}
        {props.link?.active ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" onClick={props.onRevoke} disabled={props.busy}><X size={14} />{en ? "Revoke" : "Révoquer"}</CmmButton> : null}
      </div>
      {activeUrl ? <InvitationLinkDetails {...props} url={activeUrl} /> : null}
    </div>
  );
}

function InvitationLinkDetails(props: InvitationManagementProps & { url: string }) {
  const en = props.locale === "en";
  return (
    <>
      <QRCodeDialog isOpen={props.qrOpen} onClose={() => props.onQrOpenChange(false)} value={props.url} title={en ? "Collection invitation" : "Invitation à la collecte"} description={en ? "This private link can be forwarded. Share it only with invitees." : "Ce lien privé est transmissible. Ne le diffusez qu’aux personnes invitées."} />
      <p className="break-all rounded-xl bg-white/70 px-3 py-2 text-xs text-amber-950">{props.url}</p>
      {props.link?.expiresAt ? <p className="text-xs text-amber-900/75">{en ? "Valid until" : "Valable jusqu’au"} {new Date(props.link.expiresAt).toLocaleDateString(en ? "en-GB" : "fr-FR")}.</p> : null}
    </>
  );
}

function InternalAccessMessage({ locale }: { locale: "fr" | "en" }) {
  return <p className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4 text-sm text-blue-950">{locale === "en" ? "Only active members of this organization can view or join the collection." : "Seuls les membres actifs de cette organisation peuvent consulter et rejoindre la collecte."}</p>;
}
