"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, RefreshCw, Shield, X } from "lucide-react";
import type { ActionAccessMode } from "@/lib/actions/types";
import { CmmButton } from "@/components/ui/cmm-button";
import { QRCodeDialog } from "@/components/ui/qrcode-dialog";
import { FieldShell, SectionLabel } from "./ui";

type InviteLinkState = {
  active: boolean;
  url?: string;
  createdAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
};

type AccessProps = { accessMode: ActionAccessMode; actionId?: string | null; onChange: (mode: ActionAccessMode) => void; locale?: "fr" | "en"; showModeControl?: boolean; organizationScoped?: boolean; onInvitationUrlChange?: (url: string) => void };
export function PrivateActionAccessSection(props: AccessProps) {
  return <PrivateActionAccessSectionState key={`${props.actionId ?? ""}:${props.accessMode}`} {...props} />;
}
function PrivateActionAccessSectionState({
  accessMode,
  actionId,
  onChange,
  locale = "fr",
  showModeControl = true,
  organizationScoped = false,
  onInvitationUrlChange,
}: {
  accessMode: ActionAccessMode;
  actionId?: string | null;
  onChange: (mode: ActionAccessMode) => void;
  locale?: "fr" | "en";
  showModeControl?: boolean;
  organizationScoped?: boolean;
  onInvitationUrlChange?: (url: string) => void;
}) {
  const en = locale === "en";
  const [link, setLink] = useState<InviteLinkState | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const readController = useRef<AbortController | null>(null);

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
    <section aria-labelledby="before-access-mode-title" className="border-t border-emerald-100/80 pt-5">
      <SectionLabel icon={Shield} title={en ? "Visibility and access" : "Visibilité et accès"} />
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {showModeControl ? <FieldShell label={en ? "Access mode" : "Mode d’accès"}>
          <label className="flex cursor-pointer gap-3 rounded-2xl border border-emerald-200/70 bg-white/80 p-3 text-sm text-emerald-950">
            <input type="radio" name="before-access-mode" aria-label={en ? "Public" : "Publique"} checked={accessMode === "public"} onChange={() => onChange("public")} />
            <span><strong className="block">{en ? "Public" : "Publique"}</strong><span className="text-xs text-emerald-950">{en ? "The current public flow remains available." : "Le parcours public actuel reste disponible."}</span></span>
          </label>
          <label className="mt-2 flex cursor-pointer gap-3 rounded-2xl border border-emerald-200/70 bg-white/80 p-3 text-sm text-emerald-950">
            <input type="radio" name="before-access-mode" aria-label={en ? "Private, by invitation" : "Privée, sur invitation"} checked={accessMode === "invite_link"} onChange={() => onChange("invite_link")} />
            <span><strong className="block">{en ? "Private, by invitation" : "Privée, sur invitation"}</strong><span className="text-xs text-emerald-950">{en ? "Hidden from public cards, search, reports and exports." : "Invisible dans les cartes, recherches, rapports et exports publics."}</span></span>
          </label>
          {organizationScoped ? <label className="mt-2 flex cursor-pointer gap-3 rounded-2xl border border-emerald-200/70 bg-white/80 p-3 text-sm text-emerald-950">
            <input type="radio" name="before-access-mode" aria-label={en ? "Internal, organization members only" : "Interne, membres de l’organisation"} checked={accessMode === "internal"} onChange={() => onChange("internal")} />
            <span><strong className="block">{en ? "Internal, organization members only" : "Interne, réservée aux membres"}</strong><span className="text-xs text-emerald-950">{en ? "Only active members in this organization scope can view and register." : "Seuls les membres actifs de cette organisation peuvent voir la collecte et s’inscrire."}</span></span>
          </label> : null}
        </FieldShell> : null}
        {accessMode === "invite_link" ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950">
            <div className="flex items-start gap-2"><Link2 size={17} className="mt-0.5 shrink-0" /><p>{en ? "Registration or join request; attendance is not confirmed. Anyone with the link can forward it. This link does not verify company membership." : "Inscription ou demande d’ajout ; présence non confirmée. Toute personne possédant le lien peut le transmettre. Ce lien ne vérifie pas l’appartenance à une entreprise."}</p></div>
            {!actionId ? <p className="mt-3 text-xs text-amber-900/75">{en ? "Save to generate the link." : "Enregistrez pour générer le lien."}</p> : (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <CmmButton type="button" tone="primary" variant="pill" size="sm" onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ generateLink(); }} disabled={busy}>
                    {busy ? <RefreshCw size={14} className="animate-spin" /> : <RefreshCw size={14} />}{link?.active ? en ? "Renew link" : "Renouveler le lien" : en ? "Generate link" : "Générer le lien"}
                  </CmmButton>
                  {link?.active && link.url ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ copyLink(); }}><>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? en ? "Copied" : "Copié" : en ? "Copy" : "Copier"}</></CmmButton> : null}
                  {link?.active && link.url ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" disabled={busy} onClick={() => setQrOpen(true)}>QR code</CmmButton> : null}
                  {link?.active ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ revokeLink(); }} disabled={busy}><X size={14} />{en ? "Revoke" : "Révoquer"}</CmmButton> : null}
                </div>
                {link?.active && link.url ? <QRCodeDialog isOpen={qrOpen} onClose={() => setQrOpen(false)} value={link.url} title={en ? "Collection invitation" : "Invitation à la collecte"} description={en ? "This private link can be forwarded. Share it only with invitees." : "Ce lien privé est transmissible. Ne le diffusez qu’aux personnes invitées."} /> : null}
                {link?.active && link.url ? <p className="break-all rounded-xl bg-white/70 px-3 py-2 text-xs text-amber-950">{link.url}</p> : null}
                {link?.active && link.expiresAt ? <p className="text-xs text-amber-900/75">{en ? "Valid until" : "Valable jusqu’au"} {new Date(link.expiresAt).toLocaleDateString(en ? "en-GB" : "fr-FR")}.</p> : null}
              </div>
            )}
            {error ? <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{error}</p> : null}
          </div>
        ) : null}
        {accessMode === "internal" ? <p className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4 text-sm text-blue-950">{en ? "The collection is limited to active members of this organization. Membership is checked whenever the collection is read or joined." : "La collecte est réservée aux membres actifs de cette organisation. L’adhésion est vérifiée à chaque consultation et inscription."}</p> : null}
      </div>
    </section>
  );
}
